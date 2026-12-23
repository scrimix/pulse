# Furniture line: how the design evolved

## The plant

- **The plant is a mockup.**
- **Timing** (layout file) is assumed: a robot transfer is a 20 s cycle, belts 0.2 m/s, CNC lines 8 cm/s with 30 s setup, chariot 0.3 m/s, deck 8 s, gantry 0.4 m/s with a 3 s lift. One part arrives every 30 s.
- **CNC lines are through-feed**: a robot sets the part on the infeed; Machining loads a program, and the line takes the part in when it is ready and mills it while carrying it to the pickup end.

## What the designer told us about the plant

Writing the system down made these come up. Each one replaced something the LLM had assumed.

| How the plant works | What was assumed |
|---|---|
| An operator works like a robot arm that no module controls, and lifting parts by hand is expected work. | A person, outside the system, whose moves nobody notices. |
| There are four stages: parts go to the warehouse, are milled, are stacked, and a shield is prepared. | One module that coordinates them all. |
| A cargo and its part sequence are made on the fly by a 3D palletization algorithm. | The catalog lists the parts in stacking order. |
| A part is usually milled on its own side, and can then cross over the central conveyor to a zone on the other side. It is slow and avoided. | Each side is closed: wrong line, no way to the stack. |
| The zone depends on the side where the parts are, and the side depends on the zone. Picking the zone needs to know how the parts are spread over the sides. | Each module can pick its own; then: one module picks both, without being told where the parts ended up. |
| The warehouse tries to keep a cargo on one side. | The warehouse stores a part anywhere. |
| The shield is not picked until palletization starts. | The shield is prepared as soon as the cargo is planned. |
| Milling does not wait for the shield; placing a part on the zone does. | Nothing is milled until the shield is in place. |
| The CNC conveyor has its own section at the start where the next part can wait, and the CNC decides when to take it in. | Machining releases each part into the machine, one at a time. |
| The CNC skips a part if it is the wrong one, or its program is missing or broken. The part goes back to the warehouse over the central conveyor. | Every part is milled, even the wrong one. |
| A CNC error is just a failed job. Nothing stops, and the part goes back to the warehouse. | A CNC error stops the cargo, then (next version) the whole plant, until an operator clears a warning. |
| What stops the system is a failure in the world: a robot or a conveyor breaks. The whole plant stands still until an operator restarts it. | Machines never fail. |
| Operators sort out a missing or broken part themselves, later. That is outside this system. | The operator skips and deletes parts while the plant waits; somebody in the system looks after the missing part. |
| In a column layout the rest of the stack still holds when a part is skipped. In a complex layout it depends. If it does not hold, the cargo is split: what is already palletized is one cargo, and the next parts get a new one. | The rest of the sequence simply goes on. |
| The lower central conveyor is probably for parts coming in (not certain). | Its direction was a guess, and parts were handed over on it. |

## Sketch 1: modules played by rules (in git up to `7d8f131`)

Each scenario answered messages and conditions with rules (`Warehouse.store: when … => …`). What its runs found:

- **A robot got a second order while still returning from the first.** The warehouse knew nothing about its robots, so it could not wait for a free one.
- **Machining chose the upper line for a part that only robot 2 serves**, and robot 2 does not reach it (259 > 180). Machining chooses lines without knowing where a part is. On the lower line the pallet robot does not reach the stack (209 > 180): the problem moves, it does not go away. (Wrong, see sketch 3: parts can cross over the central belt.)
- **The warehouse does not see its shelves.** It keeps its own record from what belts and robots tell it. When somebody takes or swaps parts by hand, it acts on a wrong record: the robot brings nothing, or the wrong side is stacked.
- **A line that waited for a part that never came waited in silence.** Nothing in the run said so.
- The rules had turned into small programs: lookups by literal id, bookkeeping steps, guards.

## Sketch 2: told in stories (2026-12-14)

### How it was moved to the new language

This was the last model in the old form. Shop, healthcare and energy were already told in stories.

1. **What blocked it: stories could not wait for a device.** In the shop, each line simply follows the last one. Here the next step depends on a belt or a robot finishing.
2. **The language got what the model needed.** `rackFeed12 -> Arrived(rackFeed12.end) -> Warehouse` now waits until the belt says it, and a story that waits forever is reported. A story can start `after` others, because the three parts are stored while the shield is being placed.
3. **The system file was rewritten as seven `knowledge` topics**: Parts, FurnitureSets, Moving, Storage, Milling, Packing and Dispatch. Modules now only say what they know and write. What each one decides is one comment.
4. **The rules became stories.** The single scenario file became three: the cabinet that goes right, parts moved by hand, and robots asked for what they cannot do.
5. **The findings were compared with the old runs.** Both reach problems came back with the same numbers (259 and 209 against 180), and so did the wrong record and the busy robot.
6. **The old form was removed** from the language, the runtime, the player and the docs, so there is only one way to write a model.

### What the designer corrected

1. **"Operator should be a device? Why is it an entity?"** The LLM had made Olaf an entity because Olaf is a person, had let entities have actions just for that, and at first defended it. The designer: functionally it is a device, it acts as a robot arm. `Operator` became a device, and only devices have actions again.
2. **"The system doesn't control the operator, but it knows about changes like a part lifted."** The LLM had nobody notice what Olaf did, as if it were a fault, and after the first correction wrote that a module could order Olaf around. It is an expected workflow: the scenario starts the operator, no module does, and the warehouse hears `PartLifted` and `PartPut`. That it hears where, but not which part, is the LLM's assumption.

### What changed in the design

- **A robot says when it is free** (`Ready`), and the warehouse waits for it before the next order. This answers the first finding.
- **Shipping tells Palletization that the shield is in place** (`ShieldInPlace`). Before, Palletization saw the shield by itself, as if it had eyes on the floor.
- **No module sees positions any more.** Palletization, Machining and Shipping also live on what devices tell them; before, only the warehouse did.
- **Devices move whatever lies at a place.** A belt used to be told which part to release, which it cannot know.
- **The warehouse's record is one thing per part** (`StoredPart`: slot and status) instead of a table from part to place, and a part request keeps which part was reserved for it.
- `PartSpec` is now `Article`, the word for something parts are made to; a furniture set lists its articles in stacking order.
- Scenarios kept: one cabinet from arrival to shipping, parts moved by hand, robots asked for what they cannot do. Starting before all parts are there, stacking without a shield and stacking in the wrong order are now only tests: each showed that a constraint works, not something about the design.

What its runs showed:

- The whole cabinet runs clean and leaves after a little over 8 minutes. Both reach findings come out with the same numbers as before.
- When Olaf takes away a reserved part, the warehouse's record is right, but Palletization is not told and starts the cargo without it (`StartsComplete`, which now also asks that the reserved parts are really on the shelf).
- When Olaf swaps two parts, the warehouse sees both slots filled again and takes each part for the one that was there. The wrong side is milled and stacked.

## Sketch 3: a module for each stage (2026-12-14, current, for review)

What sketch 2 taught us: Palletization had to know all seven topics. It planned the cargo, reserved the parts, ordered every milling, asked for the shield and stacked.

### How we got here

1. **The LLM pointed at the seven topics and proposed a split** into a planner and a small stacking module. The planner would still have known six topics: the same problem under another name.
2. **The designer named the stages instead**: a part is moved to the warehouse, milled, stacked on the pallet, and a shield is prepared. "We almost have the appropriate modules, but Palletization does some of the things." So no new module was needed. Machining took over getting the parts and watching its own lines.
3. **The designer: "it's not so simple."** The cargo may need preparing beforehand, for the shield, and may be Shipping's responsibility, "maybe". In the version being written, Palletization still planned the cargo and asked for the shield. The cargo moved to Shipping, to try it.
4. **"What does Palletization do then?"** Sequencing and stacking: which parts, in which order, when the next one can come, and the pallet robots.
5. **Who owns what.** The LLM asked whether the cargo is Shipping's, and whether Palletization decides the order or only follows a list. The designer: a cargo is made on the fly by a 3D palletization algorithm, and so is its part sequence. The algorithm need not be modelled, but some module has to produce the result. So the LLM's version was wrong: it had given the whole cargo to Shipping and taken the sequence from the catalog. It had mixed two things. **What is stacked and in which sequence** is the `Cargo`, made by Palletization. **Getting it out** is the `Shipment`, made by Shipping.
6. **A line does not tie a part to a zone.** The LLM claimed that storage side, CNC line and zone must fit together, because each pallet robot reaches only its own zones. The designer: a part can be milled on the other line and put on the central conveyor for the other side's robot. That is slow and should be avoided, which is optimization, and that algorithm is left out too.
7. **The same holds in the warehouse.** The LLM fixed only the pallet side and asked about the other. The designer: the part can be reached there as well, over the central conveyor. Both reach failures had been there since sketch 1, and neither was real: a missing edge in the map was taken for a fact about the plant. `LowerLineIsTooFar` and `UpperLineIsTooFar` became `PartCrossesAfterMilling` and `PartCrossesBeforeMilling` (see step 12).
8. **Side and zone depend on each other.** So one module has to choose both. Palletization does, since its algorithm makes the cargo: it says the side when it asks for the parts, and the zone when stacking starts. Shipping chose the zone for one step of this sketch.
9. **The shield waits for palletization to start.** The LLM had read "the shield might need preparation beforehand" as "as early as possible".
10. **Milling does not wait for the shield; placing does.** The LLM had put one after the other, and the run showed 48 lost seconds. It asked, and the designer corrected it. The two now go on at the same time, and only the placing waits for both.
11. **Picking the zone needs to know where the parts are.** In step 8 the LLM gave Palletization the choice, but not what it needs for it. The warehouse now says on which side it stored each part (`PartReserved`), and Machining passes it on when all are in (`PartsAreIn`). With that, Machining also knows the side when it picks a line.
12. **No crossing before milling.** The LLM had read "the part can be reached, but only via the central conveyor" as warehouse robots handing parts to each other. The designer: a part is usually milled on its own side and then placed on the other side's zone. `PartCrossesBeforeMilling` and its moves in the map are gone; the other one is now `PartIsOnTheOtherSide`.
13. **One name for two facts.** The side wanted for a part and the side it ended up on were both called `side`. The run reported that the message did not match the record. The wish is now `wanted`.
14. **The CNC takes parts in by itself.** The LLM asked whether the next part can be milled while the last one is being placed. The designer: the CNC conveyor has a separate section at the start, a part can be put there, and the CNC controls when it takes it in. So Machining keeps the infeed filled and the program loaded, and `release` and the one-by-one `NextPart` are gone.
15. **A part can be skipped.** Also the designer: if the part is wrong, or the program is broken or missing, the part goes around over the central conveyor back into the warehouse. Until now the model milled the wrong side and stacked it, which the plant would not do.
16. **A skipped part stops the cargo** (corrected in step 18)**.** The LLM asked whether the CNC says why it skipped a part, and what the cargo does then, and offered three automatic answers. The designer: none of them. It is a job error, and a person decides. Palletization stops, the CNC has a warning that must be cleared by hand, and the operator skips the part in the cargo and deletes it in one operation. "The whole system is aborted or something until the operator restarts it when it's safe": how much stops is not certain. The LLM concluded that the endless loop it had found was not real.
17. **The whole plant stops** (corrected in step 18)**, and a cargo can be split.** The LLM asked how much stops, whether an operator can relabel a swapped part, and whether the rest of a stack still holds. The designer: the whole plant; no; and it depends on the layout. Columns hold. A complex layout may not, and then the stacked parts stay one cargo and the next parts get a new one. The LLM had let the cargo go on as if every stack were columns.
18. **A failed job is not a failure of the plant.** Steps 16 and 17 mixed up two kinds of trouble. In the designer's first answer the warning at the CNC, the operator who skips a part, and "the whole system is aborted" came together, and the LLM tied all of it to the CNC line. When it then asked what really stops the plant, the designer took them apart: a CNC error is just a job failure, so nothing stops and the part goes back. What aborts the system is a signal from the world, such as a robot or conveyor failure. The warning, the operator's skip and delete, and `PlantStopped` from Machining are gone. The plant stop stayed, but now a broken robot causes it.

### What changed in the design

- **Palletization makes the cargo**: which parts, in which sequence, on which side of the plant. The scenario writes the result down; the algorithm is not modelled. A furniture set only says which parts belong to it, in no order.
- **The warehouse is asked to store a cargo's parts on one side** (`RequestPart` names it). It tries; a part can still end up on the other side.
- **Palletization starts when all parts are in.** Machining says so, and on which side each one is (`PartsAreIn`). Palletization then chooses the zone, tells Shipping (`ShipCargo`) and Machining (`StartMilling`). Shipping lays the shield while the part is milled, and says when stacking can begin (`ShieldInPlace`).
- **Palletization stacks.** It asks Machining for the parts in sequence (`MillParts`) and drives the pallet robots. It also puts a skipped part on the belt back. It no longer knows shields, gantries, storage or CNC lines.
- **Machining gets the parts itself.** It reserves them at the warehouse, says when all are there, and tells Palletization where each milled part lies (`PartMilled`). Before, Palletization reserved the parts and listened to the CNC lines.
- **Feeding, milling and stacking go on side by side**, each in its own stories. The next part waits on the infeed while the last one is milled. The line takes it in when its program is loaded and the line is empty.
- **The CNC line checks the part** against what its program is for. It says `Milled` or `JobFailed`, and takes the next part in.
- **A failed job goes round by itself.** Machining tells Palletization (`PartFailed`) and the warehouse (`PartComesBack`). Palletization puts the part on the return belt, and the cargo goes on without it. That Palletization decides this alone, without an operator, is how the LLM understood "nothing stops", for review.
- **A broken machine says so to every module** (`DeviceFailed`). Nothing may start to move (`NothingStartsWhileStopped`) until an operator has repaired it and restarts the plant (`PlantRestarted`). This is a small topic of its own (`PlantStop`). No module passes the news on, so nobody hears it late. Only robots can fail in the model; belts and the rest would work the same way.
- **The language got one step for this**: `abort;` ends what a device is doing, in the middle of it.
- **A cargo has a pattern**, columns or complex. After a skip Palletization goes on, or splits: it tells Machining which parts moved to the new cargo (`CargoSplit`), tells Shipping that the first one is done (`CargoStacked`), and asks for a zone and a shield for the second (`ShipCargo`). Shipping needed nothing new for this.
- The shipment's status now follows what Shipping sees: shield laid, stacked, on the chariot. `StackShipped` is gone, because it told Palletization something it has no use for.

| Module | Topics in sketch 2 | Topics in sketch 3 |
|---|---|---|
| Palletization | 7 | 5 |
| Machining | 4 | 6 |
| Warehouse | 3 | 4 |
| SetCatalog | 2 | 2 |
| Shipping | 1 | 3 |

`PlantStop` is one topic more for everybody but the catalog, but a tiny one: two messages.

What the runs show:

- **The cabinet runs clean.** The shield is in place about 53 seconds before the first part is milled, so it holds nothing up. With parts waiting on the infeed it leaves about 47 seconds earlier than when Palletization asked for one part at a time.
- **Crossing over costs about 14 seconds** for one part with every robot free. With many parts the robots are the bottleneck, and no scenario shows that.
- **When Olaf takes a reserved part**, still nobody tells Machining, and it starts a cargo that cannot be finished.
- **When Olaf swaps two parts, both fail in the CNC line and go back as the part they are not.** Nothing is wrong with either part, and nothing stops. But the warehouse has two wrong records and offers both parts to the next cabinet, where they fail again. It goes on until somebody looks at the shelf.
- **The warehouse forgets that a part failed.** Also in `CargoIsSplit`: the right side that could not be milled is stored like any other, and can be reserved again.
- `StartsComplete` is also broken in this run: the right side was already in the CNC line, taken for the left one, when Machining asked for it.
- **A split works, and costs a zone, a shield and a chariot trip** (`CargoIsSplit`). The right side cannot be milled, so the left side leaves alone and the top goes on a second shield. No rule is broken.
- **One cabinet is then two shipments**, and no module knows that they belong together or that a side is missing. The operators do; that is not this system's concern.
- **When a robot fails with a part in its grip, the restart does not finish the move** (`RobotFails`). The warehouse still believes that the right side is in its slot, and waits for a `TransferDone` that never comes. The rest of the cabinet waits behind it. The left side, milled meanwhile, is stacked after the restart (what is already moving finishes in the model; only new moves wait).
- **A part on its way back needs the same robot that feeds the line.** The warehouse has to wait until the robot is free; the first version of the run gave it a second order.
- `RobotIsStillBusy` is now only a test: it showed that a constraint works, not something about the design.

## Under copies and ids (2026-12-18)

Moved to the rules of sprint 4: a part that is reserved or fails now changes the request and the cargo in a `change` line, things made from a message copy its fields (`{ ...PartIn; slot: R1S1; }`), and `reads:` is gone. The new rules find nothing in it: Palletization is sent the articles whole and passes those copies on to Machining.

Knowledge blocks say what they know of others since 2026-12-20 (for review). Two borders were wrong:
- `Packing` and `Dispatch` each needed the other: a stack holds a shield, and a shipment follows a cargo. The shield is now part of `Packing`, since parts are stacked on it. `Dispatch` knows `Packing`, and not the other way round.
- The two sides of the plant were defined in `Moving`, so whoever spoke of a side had to know belts and robots. They are a block of their own, `Plant`.

The rest rests on others by its nature, and says so: milling on articles and on what the warehouse reserves, storage on what the robots report.

**Too much about the machines** (2026-12-20). The LLM had added ten functions to the language for this one model, most of them for rules about the floor plan: whether moves follow the map, belts meet, the gantry stays on its rail. The designer: they should be gone or generalized, the use is shallow. The five rules and the functions are gone, also those for what a device is doing: how many orders it has is now state of the device, and a constraint allows one. The rest says the same with what every model has, and the runs did not change. None of the five rules was broken in the scenarios as they are now; only tests broke them, by moving equipment in the layout or sending a robot across the plant.

**One story for storing** (2026-12-21). `StoreRight`, `StoreTop` and `StoreLeft` were the same story with other names, and are now one `Store` for each part; the run did not change. In `part-is-on-the-other-side` they stay written out, since the left part takes another way. The warehouse's record now has the part as its key (`entity StoredPart[part: id Part]`), and is called `StoredPart[Right01]` instead of `RightStored`. `PartRequest` keeps names: a cargo could have two parts of the same article, so there is not one request per cargo and article.

## Questions for the designer

- **Does the shield depend on the cargo**, by size or weight? Shipping is only told which cargo it is. If it does, Palletization has to say what the shield must fit.
- **What happens to a half-finished move after a restart?** Does the robot go on where it stopped, does the operator take the part out and put it somewhere, or is the order given again? Whichever it is, the warehouse has to hear where the part ended up.
- **May the warehouse use a part again after its job failed?** If not, it has to remember that the part failed until an operator has looked at it.
- **What happens when a reserved part is taken?** The warehouse knows. Does it tell Machining, or reserve another part of the same article? And what does it answer when Machining asks for a part that is gone?
- **Which part was put back?** The warehouse cannot tell two parts apart by a filled slot. The CNC finds out later. Does it help the warehouse, or does the operator scan the part?
- `Warehouse` gets the whole part when it arrives, and so has to understand articles; it uses that to match parts with requests.

## Not modelled yet, or assumed

Who orders a cargo and is told that it left, a cargo with several sets, how the empty stack base gets into its zone (it is there from the start), several cargos at once, what happens to a set that cannot be finished, what becomes of a move that a failing machine left half done, what else stops by itself when one machine fails, shield handling after staging, chariot priorities when several zones call, rack slot counts and part fit, parts coming in over the western piece of the lower central belt (no scenario), whether skipped parts really ride through the CNC line, and back on the lower central belt when they are kept (assumed), skipping one of two parts of the same article (the cargo would skip both), whether the upper one stands still when a part crosses over (assumed), the split of work between the two warehouse robots, and belt, CNC and chariot timings.

## On states (2026-12-23, for review)

The language lost `emit`, `when … do`, `abort` and modes, so the machines are told in states: a belt waits until something lies on its entry, carries it and is `Arrived(end)` until it is released; an arm is `Ready`, `Transferring`, `TransferDone` or `Failed`; the CNC line, the gantry and the chariot the same way. The flags `failed` and `orders` are gone: a second order to a busy arm is now the run's report that it does nothing with it, and the constraint `OneOrderAtATime` went with the flag. `NothingStartsWhileStopped` reads the states. The operator's `restart` went: the arm's `on Repair()` is it. The runs give the same findings.

**For the designer to check:** `TransferDone`, `Arrived` and `StoppedAt` are states that read as events; the gantry's first state is `Idle`, since `Ready` is a word of another block; in the swap Olaf's `PartLifted` lines come after the swap is done.

**Changed (2026-12-23): the devices stand in the system, and say what they know** (initiative 07, 7.1). Each device says what it knows, and is checked like a module: the belts, the arm and Olaf know `Moving`, the arm and Olaf `PlantStop` too, the CNC line `Milling` and `Parts`, the gantry and the chariot `Dispatch`. Out of the blocks, the gantry and the chariot had to know cargo, stacks and zones, because `Shipment` was in `Dispatch`, and the CNC line cargo, because `PartRequest` was in `Milling`. Each was one module's record, so `Shipment` is now Shipping's own and `PartRequest` Machining's (picked by the LLM, for review), and `Dispatch` and `Milling` keep what the devices speak.

## Objects, elements and faults (2026-12-23, for review)

The line moved to the forms the arm cell tried. A part is two things now, like the arm cell's: `Part`, the record of what it is made to, and `RealPart`, the panel on the floor, whose label names its record (`code: id Part`) and which carries the layout milled into it. Shields and stacks are objects, and `Package = RealPart | Shield | Stack` is what belts and the chariot move. An arm's tool, a gantry's carriage and the chariot's deck are elements: the tool is a vacuum gripper (`carries RealPart`), the carriage holds a shield, and the deck is pushed out to a zone and back, with what is on it. What is put down where a stack lies lies on the stack. The robot's failure is a fault, a motor that fails, and its drive stops the arm (`on motorFails() => Failed`). Belts that hand over to each other are 10 cm apart, and the two central belts lie side by side, since a point on the floor is in one node only.

**Corrected by the designer:** the LLM kept the old lines that told a robot to put a part on `Stack01`, and gave Shipping's `Shipment` a `stack: id Stack`, and the checks let it pass, since a stack is a carrier and so a place. The designer: "are you accessing objects via modules?? … a system needs a message to know an object, and referencing directly is a mistake". Now a record, a message or a module that names an object is an error, and the modules name the zone: Palletization tells the robot `Transfer(upperCnc.end, zone1)`, the chariot shifts the shield onto `zone1`, and `ShieldInPlace` says only which cargo. Nothing in the system names a stack any more: that it should, by a record Shipping makes, is the open item on the board.

**For the designer to check:** the CNC line reads the article through the label (`part.code.article`), so a device reads a record; the panel could say what it is, or the CNC line could ask. Olaf takes what lies in a place (`takeAway(R2S1)`), since his message to the warehouse names the slot. After the swap, the robot takes the right panel to the CNC line as the left, and when Machining starts the right side, its panel is not on a shelf: `StartsComplete` says so, as before.
