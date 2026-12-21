# Which mistakes could Pulse find by itself?

106 design mistakes from the four `history.md` files and the README examples, sorted by the cheapest way to notice them. Left out: changes to the language, the notation, and how scenarios are cut.

The sorting is a judgement made afterwards, by an LLM that knew the answers. Except where a history says that a run found it, no check was run on the old models. "Pulse reports it today" is flattering: several of those checks were built because of the mistake in the row.

- **Pulse reports it today**: with the checks of today, and a scenario that plays the situation.
- **Compare**: two sides of the model do not agree. Not checked yet.
- **Change something**: skip, delay, repeat, remove or merge, and see whether anything notices. Not built.
- **Only a person or a real system**: nothing in the model could show it.

## Counts

| | All | found by the designer | by a run | by reading sources | history does not say |
|---|---|---|---|---|---|
| Pulse reports it today | 35 | 6 | 22 | 0 | 7 |
| Compare, not built yet | 20 | 13 | 1 | 0 | 6 |
| Change something | 19 | 9 | 2 | 2 | 6 |
| Only a person or a real system | 32 | 27 | 1 | 2 | 2 |
| **All** | 106 | 55 | 26 | 4 | 21 |

## Pulse reports it today

| Check | Mistake | Model | Found by |
|---|---|---|---|
| rule | A robot got a second order while busy | furniture | run |
| rule | A reserved part is taken away, and Machining is not told | furniture | run |
| rule | The last lamp sold twice, from an old copy | shop | run |
| rule | Two modules priced the same order differently | shop | run |
| rule | Refund on the first scan, and then the parcel is lost | shop | run |
| rule | Store credit and a refund for the same thing | shop | run |
| rule | The warehouse was not told of a cancellation | shop | run |
| rule | A refused payment left the sofa reserved | shop | run |
| rule | Shipped after eight days, and never paid | shop | run |
| told or not | Doctor, specialist and pharmacy used what nobody had told them | health | run |
| told or not | The controller knew the sun without being told | energy | designer |
| told or not | The billing office used prices nobody had told it | energy | run |
| told or not | Everybody read the trader's data as in one database | energy | run |
| told or not | One name, `side`, for the wish and the result | furniture | run |
| told or not | Palletization saw the shield by itself | furniture | not said |
| told or not | Customers ordered without having been shown anything | shop | not said |
| told or not | Nobody told the customer that the order was accepted | shop | run |
| told or not | Checkout wrote about customers what no message had told it | shop | not said |
| knows | The information system knew the family doctor's records | health | run |
| knows | Everybody who knew drugs knew which are dangerous together | health | run |
| knows | Nine knowledge blocks used others without saying so | energy | run |
| knows | Two blocks each needed the other | furniture | run |
| knows | The payment provider was told about orders | shop | designer |
| knows | The payment itself still named its order | shop | designer |
| knows | The warehouse's knowledge spoke of prices and addresses | shop | designer |
| who made it | Records were there before anybody made them | health | not said |
| who made it | The balancer owned the trader's offer | energy | run |
| who made it | Another company wrote into our order | shop | not said |
| who made it | Products and carts existed before anybody made them | shop | not said |
| who made it | The warehouse made something for an order it had not heard of | shop | designer |
| use after change | The page said 95, and the customer paid 80 | shop | designer |
| use after change | The total could change after the customer had agreed | shop | run |
| stuck | A robot fails in the middle of a move, and all wait | furniture | run |
| units | Price for power kept ready was mixed with price for energy | energy | not said |
| world and belief | Two swapped parts: the warehouse believes the old places | furniture | run |

## Compare, not built yet

| Check | Mistake | Model | Found by |
|---|---|---|---|
| world and belief | One `Parcel` was both the box in his hands and the service's record | README | not said |
| world and belief | `reactsTo`: a truth that no system holds | health | designer |
| world and belief | What Ben says about himself was recorded as a fact | health | designer |
| world and belief | A diagnosis was certain before the specialist was asked | health | designer |
| world and belief | Money went back for a parcel nobody had opened | shop | designer |
| one module knows most | `Optimiser` knew everything | energy | designer |
| one module knows most | `Palletization` had to know all seven topics | furniture | run |
| one module knows most | `Checkout` did everything until the last refund | shop | not said |
| who can keep the rule | Energy was sold without knowing the charge of the battery | energy | designer |
| who can keep the rule | Palletization chose the zone without knowing where the parts are | furniture | not said |
| who can keep the rule | A return was taken without knowing that the order had arrived | shop | designer |
| same thing twice | `PhoneBooking` and `OnlineBooking` were one thing | README | not said |
| same thing twice | Three modules knew how cards work | shop | designer |
| value from nowhere | The missing energy and the commands were typed in; nobody measured | energy | designer |
| value from nowhere | How long items are held stood only in one story, as a wait | shop | designer |
| nobody made it | The parcel was in the box from the start | README | designer |
| one thing, several writers | `Quarter` held everybody's numbers | energy | designer |
| said and never used | The description was sent, and then lost | shop | not said |
| two jobs in one module | `OrderDesk` had two groups of messages that share nothing | shop | designer |
| who is told of a change | Customers heard nothing about their money | shop | not said |

## Change something

| Check | Mistake | Model | Found by |
|---|---|---|---|
| remove | The specialist wrote a `Diagnosis` that nobody read | health | designer |
| remove | `ParkOwner` only passed on an alarm | energy | designer |
| remove | Fraud screening that accepted everything | shop | not said |
| remove | `Website` decided nothing | shop | not said |
| remove | A question was asked whose answer was already known | shop | designer |
| remove | A module that translated 13 messages into 13 others | shop | designer |
| delay | An invoice after a price change did not add up | shop | not said |
| delay | Adding to the cart changed an order already placed | shop | not said |
| delay | What happens when the price goes up was left to luck | shop | designer |
| delay | Ben could pay after his order was refused | shop | source |
| merge | Two messages for one fact | health | designer |
| merge | Four things that only linked others | shop | designer |
| more than one | `NotOversold` counted orders, not items | shop | not said |
| more than one | Changing one item rewrote the whole cart | shop | designer |
| repeat | One referral was used for two visits | health | source |
| repeat | The warehouse forgets that a part failed | furniture | run |
| break it on purpose | Offers were worked out from the limit, so no rule could break | energy | designer |
| other answer | The bank could not say no | shop | not said |
| other order | Milling waited for the shield | furniture | run |

## Only a person or a real system

| Check | Mistake | Model | Found by |
|---|---|---|---|
| real process | The doctor writes to the employer, the insurance and the pharmacy | health | designer |
| real process | Insurance that pays every day, a patient who applies for it | health | designer |
| real process | Prescriptions kept by the insurance fund | health | designer |
| real process | A referral went to one specialist, so finding one was skipped | health | designer |
| real process | "Nobody can compare the two lists": the wage form does | health | source |
| real process | The employer is told of an extension after all | health | source |
| real process | No market in a model of energy trading | energy | designer |
| real process | The bill paid for reserve after the part broke | energy | designer |
| real process | A person who lifts parts was not seen as part of the plant | furniture | designer |
| real process | Nobody noticed what the operator did | furniture | designer |
| real process | The stacking order came from the catalog | furniture | designer |
| real process | A missing line in the map was taken for a fact of the plant | furniture | designer |
| real process | Side and zone were chosen by different modules | furniture | designer |
| real process | The shield was prepared as early as possible | furniture | designer |
| real process | Parts crossed over before milling | furniture | designer |
| real process | The line had to be told to take a part in | furniture | designer |
| real process | A wrong part was milled and stacked anyway | furniture | designer |
| real process | One failed job stopped the cargo, then the plant | furniture | designer |
| real process | One order was one product and one parcel | shop | not said |
| real process | A broken lamp went back on sale | shop | not said |
| missing thing | A parcel locker without a parcel | README | designer |
| missing thing | No quarter of an hour, by which everything is traded | energy | designer |
| missing thing | The forecast was only a comment | energy | designer |
| rule without the domain | A table was booked for ever, without times | README | designer |
| rule without the domain | A rule broke for the three seconds before anybody could know | energy | run |
| rule without the domain | An invented deadline for packing | shop | designer |
| not how people act | Ann forgot the one parcel she came for | README | designer |
| not how people act | Cara ordered two hours later without looking | shop | designer |
| vague name | `MakeOrder`: a request, or an order to prepare? | README | designer |
| vague name | `GridOperator`: which part of the grid, and why prices? | energy | designer |
| missing step | One box, and no word on how Ann finds the door | README | designer |
| not how it works | A painkiller chosen because it goes around the system | health | designer |
