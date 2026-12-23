# Battery trading: how the design evolved

Only the current sketch is kept as files; the earlier ones are in git, sketch 1 at commit `6dfc8da` and sketch 2 at `f22a712`.

## Sketches 1 and 2: home batteries

An aggregator sold the power of two home batteries to the grid operator for one evening, while the homes cooked with the same energy:

```
Aggregator -> OfferPower(Evening) -> GridOperator
GridOperator -> OfferAccepted(Evening) -> Aggregator
Aggregator -> KeepForGrid(BenBattery, BenShare.energy) -> HomeManager
```

It ran as intended: the home that was not told cooked with the sold energy, and the grid got half.

**Wrong:** there was no market in it. No prices, no exchange, no reserve sold the day before, no penalty; `OfferPower` is a process nobody uses. The model was built around one finding (a stale meter reading), and the second sketch only told the same thing in a nicer form.

**Designer:** "is it even about bess and energy trading?? wtf is that".

**Fix:** start from a real kind of business, and read the rules its participants sign.

## Sketch 3: the right business, without its working parts

A battery alone, then (the designer's call) a battery and a solar park behind one connection, on the rules below. It already had the two failures of sketch 4: room in the cable sold twice, and a part that breaks. But it ran on blocks of several hours:

```
Optimiser -> run(30 + FirstCall.power, 1d + 21h) -> BigBattery
GridOperator -> ReserveReport(Evening, 20, 180) -> Optimiser
```

**Designer:** "are you checking the delivery of power? how are you sending commands. how are you iterating over multiple mtus. you don't need full 80MW. [...] are you using some sort of solar park production forecast?" and "how are you trading anything without knowing the soc state".

**Wrong:**
- The 20 MWh that were missing were typed into the scenario. Nobody measured anything.
- The commands were typed too, at times and powers the LLM had worked out by hand. There was no plan, and nobody on site.
- Trading, reserve and the bill all go by the quarter of an hour (the market time unit, MTU). The model had none.
- The forecast was a comment.
- The optimiser sold energy without reading how much was in the battery. The LLM had removed that read because the run called it unused, instead of asking why it was.

## Sketch 4: quarter by quarter (2026-12-14, for review)

Delivery periods of 15 minutes from 17:00 to 19:00, and numbers one can add up in the head: a cable of 5 MW, 4 MW of solar, a battery of 3 MW and 6 MWh.

- **Forecast:** one the day before, a better one on the day.
- **Charge:** the site reports it. The optimiser works out what is left after each quarter, if the sun is as forecast and all reserve is called, and counts on the noon sun still to be stored.
- **Schedule and command:** the optimiser sends a schedule, and a new one after each call. The site controller commands the battery at the start of each period and whenever the sun changes: what should go out, at most what the cable allows, less what the sun gives.
- **Delivery:** the meter counts each quarter's energy. The grid balancer compares it with what was sold and called, and the bill follows from that.

From the sources:
- Reserve for the next day is offered until 9:00 and ordered by 10:00, before the day-ahead auction closes (12:00 Central European time, 13:00 in Estonia).
- Whoever is ordered has to be able to deliver in every quarter, whatever was called before. Each quarter is called by itself.
- Reserve that is not there is not paid, and costs twice the reserve price, but at least the day-ahead price. It does not matter whether it was called (Elering's terms of 2025, 4.9 to 4.12, and of 2026, 5.14 to 5.18).
- Called energy is counted as ordered, whatever the meter says, so what does not come is also missing from the balance.
- Who cannot deliver for a technical reason tells the grid balancer at once.
- Trading on the exchange goes on until an hour before delivery.
- The connection contract sets the most a park may send.

### Corrected: no park owner, and a balancer instead of an operator

**Designer:** "that company owns and or makes the setup and does nothing else", and of `GridOperator`: "its just confusing what part of grid and wat and why there prices mixed in".

**Wrong:** the LLM had a `ParkOwner` whose only act was to pass on an alarm 40 minutes late. No source says alarms go that way; the module was there to produce a failure. `GridOperator` did not say whether it ran the wires or kept the balance, and it also worked out the bill.

**Fix:** the owner is gone, and the site tells the optimiser itself. `GridBalancer` orders reserve, calls it and checks what arrives; `BillingOffice` puts prices on it.

### Corrected: the panels speak, and the bill follows the terms

**Designer:** "I dont see any link with the sloar panel", and "just fix the issues you already know about".

**Wrong:** the site controller knew the sun without anybody telling it, so the diagram showed panels that nobody is connected to. The bill paid for reserve after the part broke, and the LLM had listed that as a guess although Elering's terms answer it.

**Fix:** the panels report what they give, the controller keeps that and commands the battery by it; a missed report is a cloud nobody makes up for (in the tests). Reserve that is taken back is not paid and costs the penalty.

### Corrected: no time entity, and the words of the trade

**Designer:** "why "quarter" is written? time doesn't seem like someone can just write all of the sudden", then: "wtf is quarter, why you have so much logic based on a time entity. [...] use proper domain words or something".

**Wrong:** `Quarter` was a slot of time that held everybody's numbers: what the optimiser sold, what the site planned, what the balancer called and the meter counted. The connection looked up which quarter was running, and which had just ended. The LLM's first answer only split up who writes which field of it.

**Fix:** each thing has its own name and one owner, and time is only a field of it.
- `Position` (optimiser): what is sold and reserved for one delivery period, and what there is to give it with.
- `Schedule` (optimiser): what should go out. A call of reserve makes a new one, so the site hears one kind of message instead of two.
- `Activation` (balancer): one call of reserve. There is none until the balancer calls.
- `MeterLog` and `Delivery` (balancer): what the meter counted, and what should have come.

A command to the battery now holds until the next one, so nobody works out when a period ends.

### Corrected: a trader and a dispatcher, not one optimiser

**Designer:** "dont you think optimizer does too much?"

**Wrong:** `Optimiser` knew all of the domain and was at one end of almost every message. It sold hours and a day ahead by prices, and ran the park by the minute. The LLM had named it after a kind of software and not after a job, so everything fitted in it. Nothing in the model said how much could still be sold, so the run could not say why the extra sun looked free.

**Fix:** two modules, and one thing between them.
- `Trader` decides what to sell and where. It knows nothing of the battery, the cable or the sun.
- `Dispatcher` decides what the park sends out and when the battery charges, answers the balancer's calls, and takes reserve back.
- `Availability` (dispatcher): what can still be sold in each period, and how much energy is left for the evening. What the trader offers is checked against it.
- The trader says what it sold (`EnergyIsSold`) and what to keep (`KeepReserve`).

`called` left `Position`, since calls are the dispatcher's business; the charge expected after each period is now with the `KnownBattery`.

Decided by Claude, for review: the forecast goes to the dispatcher and not, as first proposed, to the trader. What is available depends on the sun, so the dispatcher needs it, and then the trader does not.

Not done: separate traders for the auction, the day itself and reserve. They would sell the same power, and could sell it twice.

The price of the split: what is available can be old. In a test a part breaks while the trader is selling, and it sells power that is no longer there.

### Corrected: the bill's prices came from nowhere

**Designer:** "trader does read availability [...] If the runtime magically does something, then its shit runtime design."

**Wrong:** Pulse did not notice what a module uses when a story gives it a new thing (`Sale ExtraSun { power: WithMoreSun.power; }`). The trader's read of `Availability` was called unused, and the LLM explained that away and offered to delete the declaration. With the check in place the run found a real leak: the billing office used the auction's prices, and nobody had told it.

**Fix:** such values are checked like any formula. The exchange publishes the prices (`PricesPublished`), and the billing office knows `Trading`.

### Tried: working out the offers, then checking them instead

**Designer:** "there should be a clamping formula for picking the energy anyway", then, on the result: "you have to use specific offer value, otherwise how would you check anything", and "the grid balancer should not call more than we offered and on the contrary, it can call what we offered regardless of if we can deliver".

**Wrong:** the LLM first let the model work out every offer with formulas. They gave the same numbers as before, but an offer that follows from a limit can never break it, so nothing was checked any more.

**Fix:** the scenario says what is offered, and the limits are constraints.
- `Availability` is the clamp: sun and battery, at most what the cable carries, less what is sold and reserved. The dispatcher used to forget the cable; that is fixed.
- `OfferedSaleIsAvailable`, `OfferedReserveIsAvailable`: no offer above that, in power or in energy. A bad offer is found when it is made, not when it is sold or metered.
- `CalledIsOffered`: the balancer calls at most what it ordered. It may call all of that, also when the park cannot deliver; then the park breaks `PromisedIsDelivered`.

With the cable counted, the extra sun of the old scenario had no room at all. So that there is something to sell, the LLM raised the sun after 18:00 from 1 to 2 MW, in the better forecast and in the panels. Selling past the cable, until then the main finding, is now only in the tests.

How to split the power between reserve, auction and the day itself is the trader's choice, and the scenario makes it. No rule says whether it was a good one.

What the evening shows:
- **15:00: there is more sun than forecast.** Until 18:00 the cable has no room for it; after that the trader sells 1 MW more.
- **18:10: a part of the battery breaks.** The site tells the dispatcher, who warns the balancer at once and then tells the trader. It is too late to buy anything back, but the balancer calls somebody else, so no energy is missing. The reserve it can no longer give still costs a penalty.
- **17:03: a cloud.** The battery makes up for it within the quarter, and nobody notices.
- The extra sale earns 142.50 euros. The broken part costs 127.50 as penalty and 18.75 of reserve pay.

The numbers have units since 2026-12-16 (the designer: "everything is a number, you can't define MWh"). Until then "energy in MWh, power in MW" was a comment, and the formulas had `* 3600` and `/ 4` in them. No number of the run changed.

**Wrong:** the bill multiplied missing MWh by the reserve price, and compared that price with the day-ahead price as if both were for energy. One is for a MW kept ready for an hour, the other for a MWh. The numbers came out right only because the hour is the same in both.

**Fix:** (2026-12-17) the language keeps the two prices apart, since mixing them has been a real bug in real systems. Missing reserve is counted in MW for a time, and the penalty compares what a MW costs for an hour.

**Wrong:** the grid balancer owned everything about a reserve, also how much is offered and when. That showed when the story had to say who makes it.

**Fix:** (2026-12-17) the trader writes the offer (start, end, power); the balancer writes the price, whether it is ordered, and what is lost.

The balancer's check and the bill worked things out from a position and a reserve of which they only had the id (2026-12-17). They now have the position and the reserve themselves.

The tests also let the trader offer the extra sun in every period, past the cable: the offer is found at 15:00, and two calls later half a MWh is missing (155 euros of imbalance). They play it without the controller during the cloud, with nobody saying that a part broke, and with too little noon sun: the next charge reading then shows which evening quarters are sold without energy.

Decided by Claude, for review:
- The site controller never lets more out than the cable allows, so it is the reserve that falls short.
- The bill is a module of its own. Elering does both jobs, but balancing needs no prices beyond that of the reserve.
- The trader is also the one responsible for being in balance, so the bill goes there.
- All reserve called in every quarter is what the charge must be enough for.

Assumptions not found in the sources, to check:
- All prices and the sun. The sizes are made up as well.
- Reserve that could not have been given, but that nobody asked for or took back (in the test that sells past the cable, 17:00 to 17:30), costs nothing: the balancer does not know.
- That the times (offers by 9:00, orders by 10:00) are still as in the 2024 proposal for the market rules.

Left out: what called energy earns, too much delivered, the sun sold outside these two hours, how forecasts are made, the two faster kinds of reserve, reserve that takes power in, the European platform that picks whom to call, passing reserve on to somebody else (allowed until an hour before), losses and wear.

Sources: [a park like this one](https://www.indexbox.io/blog/evecon-and-mirova-complete-55-mw250-mwh-battery-storage-at-estonian-solar-park/), [reserve market rules, 2024 proposal](https://elering.ee/sites/default/files/2024-08/Baltic%20proposal%20for%20the%20Baltic%20balancing%20capacity%20market%20rules%20in%20accordance%20with%20EBGL%20Articles%2033%281%29%20and%2038%281%29%20clean.docx), [Elering's terms for this reserve (mFRR) and the product description](https://www.elering.ee/en/balancing-service), [the terms as revised in 2026 (Estonian)](https://elering.ee/node/3998), [exchange products and closing times](https://www.nordpoolgroup.com/49f00c/globalassets/download-center/rules-and-regulations/product-specifications-nordic-and-baltic-september-2025.pdf), [Elering's connection contract form (Estonian)](https://eleringweb.cdn.prismic.io/eleringweb/Hqkq_xVr6tqZWGuL_Lisa2_Liitumislepingut%C3%BC%C3%BCpvorm2025.06.01.pdf), [solar and battery behind one connection](https://modoenergy.com/research/en/co-location-battery-energy-storage-solar-ac-dc-coupling).

## Sketch 5: everybody keeps what they were told (2026-12-20, for review)

**Wrong:** sketch 4 was written as if everybody shared one database. The dispatcher, the balancer and the billing office read the trader's positions and sales without being told of them. It only showed when Pulse got its rules of copies and ids: whoever makes a thing owns it, and others are sent a copy.

```
Trader -> EnergyIsSold(AuctionSale.power) -> Dispatcher
called: MW = sum(a in Activation where a.start == position.start: a.power);    // the balancer, in the trader's position
change Evening by GridBalancer from ReserveOrdered { price; }                  // the trader's offer
```

**Fix:**
- **The trader sends the balancer its balance plan** (`SubmitPlan`), for the next day by 15:30 and again after trading on the day itself ([Elering's terms of 2024](https://eleringweb.cdn.prismic.io/eleringweb/38_VHSYDJrCmEV-n_EleringASelektrienergiabilansilepingut%C3%83%C5%92%C3%83%C5%92ptingimused_10.2024cln_EN_ED_C-002-.docx), 7.2 and 7.3). The dispatcher gets the same plan.
- **An offer and an order are two things.** `ReserveOffer` is the trader's; `ReserveOrder` is the balancer's, with the price. Reserve that can no longer be given is an `Outage`, which the dispatcher makes, since it is the first to know.
- **Each keeps its own record of the evening**: the dispatcher a `ParkPlan` (sun, what is sold, ordered and called), the balancer a `DeliveryLog` (the balance plan, outages, readings). The trader's `Position` is now only the trader's.
- **The battery speaks for itself.** The site controller passed its charge on without using it.
- **The bill is made from a report** of the balancer and the auction's published prices.

No number of the evening changed.

Decided by Claude, for review:
- The site controller keeps the last schedule it was sent, so without a new one it goes on with the old.
- Left out: the exchange reports the trades to the balancer too, and where they differ from the balance plan, the exchange's count (7.2 and 7.3). So a forgotten plan would be noticed in reality, and not in this model.
- The trader hears of the outage only through what is still available, not as an outage.

## Sketch 6: knowledge apart (2026-12-20, for review)

**Wrong:** knowledge blocks now say which others they know, and this model used nine without saying so. Calculated fields had reached for whatever they needed, wherever it was:

```
entity Schedule { state power: list of MW = last(map(p in ParkPlan: p.output)); }    // the site's schedule, out of the dispatcher's plan
entity BalancePlan { state power: list of MW = map(p in Position: p.sold); }         // what the balancer is told, out of the trader's book
```

The dispatcher's plan, with its reserve orders, stood in `Park`, so the computer on site knew about reserve. The trader, who should see the park only as what is available, knew a block that was worked out from the battery. Every run was clean.

**Fix:** not a `knows` for each of the nine, but other borders.
- `Park` is what stands there and what it is told. It knows nothing of selling, reserve or plans.
- `Planning` is the dispatcher's own: `ParkPlan` holds what it was told, and works out what is available, what goes out and what is left in the battery. `KnownBattery` is gone; it was a part of that.
- `Capacity` is what the trader hears of the park: `Availability`, as plain numbers.
- `Schedule`, `Availability`, `BalancePlan` and `DeliveryReport` no longer fill themselves in. The story says what whoever makes them puts in.
- The meter stands in the park, and the balancer knows only its readings (`Metering`).
- `DeliveryReports` is apart from the balancer's own log, so the billing office and the trader no longer know that log.

What is left rests on the others by its nature, and says so: the check of a delivery on balance plans and reserve, the bill on the report and the reserve.

No number of the evening changed.

`KeepReserve` gives the dispatcher the whole order, with the price. The designer: the price is part of the order and the trade.

**Corrected: a false alarm.** `PowerIsPromisedOnce` was broken for the three seconds between the part breaking and the dispatcher saying so. Nobody can be faster than the world, so a minute is allowed now, and the evening runs clean. If nobody says that the part broke, the constraint still finds it (in the tests).

**Quarters, not sums of 15 minutes** (2026-12-21). The model typed the start of each of its 8 delivery periods, twice, and every list was read with `start + i * 15min`. The language now has intervals: `Quarter` is a type, `Position[q]` and `Delivery[q]` are known by their quarter, and an offer and a charging have a period. `Activation` keeps names: whether the balancer may call twice in the same quarter is an open question. No number of the evening changed.

## Sketch 7: a battery that is told a setpoint (2026-12-22, for review)

**Wrong:** the site computer started an action of the battery by hand, `SiteController -> run(2) -> BigBattery`, as if it called a function. `run` moved the charge toward empty or full over the time that was left, and a new command had to `abort` the last one. A real battery is told a setpoint and holds it until it is told another. The panels were told how strongly the sun shone (`Panels -> shine(4)`), and the meter counted by subtracting the battery's charge from what the panels made, so it measured nothing itself.

**Fix:**
- The battery is told `Setpoint`, and a part breaks by `Wear -> PartBreaks(2) -> BigBattery`. Its power goes toward the setpoint as fast as it can (`ramp`), and no further than it can give.
- How it changes is said by its modes, `Running`, `Empty` and `Full`, and the transitions between them. A transition is a row of the trace, at the moment it comes true.
- The sun is a world, `Weather`, which a story changes; the panels give what it gives, at most their peak. It sets at 22:00.
- The meter counts what goes through the cable, and says its count every quarter of an hour. The balancer takes the readings of the evening and works out each quarter as the difference of two counts.

The battery is full 0.4 seconds later than before (its power takes 5/6 of a second to come up). No number of the evening changed.

**The LLM's wrong versions on the way:**
- A loop that sampled the battery every 10 seconds: the run took 40 seconds, and how late the battery followed its setpoint depended on the period.
- A rate on the charge (`changing by -power`), a `when charge reaches 0 MWh` line, and a `given` field in the battery for the meter to read. The designer: the transitions were not written down, and what the meter counts is the meter's.
- The designer's own sketch had a `limit` and a `LimitReached` state, and the LLM left them out. They are in the language now; this battery runs to empty and full, and does not use them yet.
- `Running -> LimitReached when charge <= limit.min or …` without the direction of the power: at the limit, a setpoint that charges took the battery out, and it went straight back in. The run showed it.

## On states (2026-12-23, for review)

The battery's modes are states: `Running` until it is empty or full, then `Empty` or `Full`, which a setpoint the other way takes back to `Running`. A setpoint and a broken part are taken in every state (`on` on the device). The meter counts in a state that never ends (`until false`). The run is the same, and the battery being Full at 1d + 13:00 + 1s is now reported as a change nobody hears of, since no story waits for it.
