# 05 The real world and the system

**Goal.** Model how the real world behaves, and how it meets the system being designed. A device is in a state, which says what it does there and which messages it takes there. The story says what it waits for (`Arm1 does Picking`) and what the device says, which is the state it is in (`Arm1 -> Holding -> Warehouse`). What nobody in the design decides (the sun, wear) acts on its own.

**Why.** Devices were written four ways that did not fit together: actions started by `on`, modes and transitions for how values change, `emit` for what a device says, and flags (`failed`, `orders`) for the state machine nobody wrote. Each message was written twice, in the `emit` and in the story. A battery that went from Discharging to Empty was hard to see, and a story that did not expect it heard nothing.

**Status.** 🔨 since 2026-12-22. Rewritten 2026-12-23, when states replaced the earlier tasks (modes and transitions, `emit` designed again, devices as modes instead of flags). Their text is in git, before this rewrite. The decisions are in `docs/design.md`. The plan as first agreed is in [the archive](../archive/sprint-05-devices-and-instances.md) (old ids S5.x).

## Tasks

### 👀 5.1 A device's states
`in Picking(at: Spot) { … }` holds the steps a device does in a state, and `on Place(at) => Placing(at);` what it does with a message there. A step that names a state goes into it. `until charge <= lowest { charge -= power * dt; }` goes on until the condition holds; an `action` is a named block of steps that states call. A story waits with `Arm1 does Picking`. A device says the state it is in, and the run checks that. A device that goes into a state by itself, with no story waiting for it, is reported.
- Why: see the initiative. Tried on an arm (`src/models/arm-cell`) and a battery (`src/models/site-battery`).
- Open:
  - the floor drawing of such an arm.
  - answered in 5.2: a message that is none of a device's states is a reading, said when the story says it; `Olaf does takeAway(R2S1)` stays, an action done unasked; the first state's steps run at the start.

<details><summary>Steps</summary>

- ✅ collected every place a device emits, and what the story line adds there: only the furniture line emits, and its values are written twice
- ✅ tried cutting all emits from the furniture line: each device line came a second after the command, and every scenario broke
- ✅ thought about links as in an event library: the designer said a scenario is not a run time
- ✅ research: how PackML describes failure states, and how others write scenarios of devices ([report](../../research/Device%20failures%20in%20scenario%20models.md))
- ❌ the device's transitions, with the story saying which is reported (`WarehouseRobot1 Placing -> Homing: TransferDone(R1S2) -> Warehouse`; the designer, 2026-12-22): replaced by states
- 👀 the arm: Home, Picking, Holding, Placing, Aborted, GoingHome; a part too heavy aborts it in Picking; no flags (the designer, 2026-12-23)
- 👀 the battery: Standby, Discharging, Charging, Empty, Full; an `on` that changes a value in its state, and the step that lasts `until`
- 👀 a state the device goes into by itself, with no story waiting for it, is a status change that does not fit (the designer: the problem was always to see Discharging become Empty)
- 👀 the battery with a ramp and the frequency: `until c { … }` (math per dt, then an `if`), `action` as a named block called by states (`run(setpoint)`, its value a formula), `on … => { … }`, an `on` of the device that holds in every state (general limits), naming the state it is in keeps it; a third scenario where a plant trips
- ✅ following the frequency is the battery's own; the controller only sets its limits and asks it to balance (the designer, 2026-12-23)

</details>

### 👀 5.2 Every model on states, and the old forms out
The energy model, the reserve model and the furniture line move to states, and then `mode`, `transition`, `emit`, `abort`, `when … do` and the old actions are removed. Each old form was checked first: what it said can be said with states (the list is in `docs/design.md`, "The old forms went").
- Why: two ways of writing a device are one too many, and the old ones are where the flags and the double messages came from.
- Answered: a device's readings (`ChargeReading`) are messages that are none of its states, said when the story says it.
- Later (the designer, 2026-12-23: it can wait): the battery's power is cut at once at a charge limit; real ones reduce it before the limit, or at the ramp.
- Open (the designer questions it, no clear answer): whether a controller limits the site battery's power below its rating, and why; `PowerLimits` was removed until a scenario needs it.
- For review: `TransferDone`, `Arrived` and `StoppedAt` as state names; the gantry's `Idle`; Olaf's `PartLifted` after the swap; the state field named `mode`; the battery's states that say what they go toward (`approach`), `loop`, and `Setpoint` and `Balance` taken in every state.

<details><summary>Steps</summary>

- 👀 the reserve battery: Running, Stopping, Empty; the same numbers
- 👀 the energy model's battery and meter; its readings are said by the story
- 👀 the furniture line: belts, arms, the CNC, the gantry, the chariot and Olaf; no flags; its sensors wait for 5.4
- 👀 the old forms out, with an error that says what to write instead
- 👀 the site battery: each state says what it goes toward and where it ends (`until drained { approach(setpoint); } Empty;`); one `dt` of the inverter is an action (`approach`), called in an `until`; `drained` and `filled` name the charge limits, and block one direction of the power (`canGive`, `canTake`); Balancing holds at a limit; `rating` is its power limit, `chargeLimits` inside the `capacity`; a told power limit was removed, its existence questioned (the designer), and the frequency's band comes with `Balance` (the designer)

</details>

### 🔨 5.3 The world
`world Weather { state sun: MW = 0; }` stands for what happens outside the design and is decided by nobody in it. Devices read its state, and it tells a device something (`Wear -> PartBreaks(1) -> Bess`). It has no knowledge and is left out of the knowledge report. A party that acts on what it was told, like the grid balancer, is a module.
- Why: the sun, the frequency and wear had nobody to come from. A module standing for the world would count as knowing everything, and a message without a sender says nothing.
- Open: the sun is changed by a story step by step, while it is a curve over the day; the player does not show a world as a sender.

<details><summary>Steps</summary>

- 👀 `world`, and `change Weather { sun: 5; }` without `by` (S5.6)
- ⬜ the world as a sender in the player (S5.8)
- ⬜ a world that changes over time by itself

</details>

### ⬜ 5.4 Sensors and failures on the furniture line
A sensor sits at a position and sees what physically happens there. It is not a node, and the system maps sensors to nodes. A device fails in only two ways (the designer; the language for it is 5.9): it detects it by itself (a collision sensor feels a part already on the slot, a drive's fault signal), or a person stops it. The cause of a burnt motor is told by the world (`Wear -> MotorBurns() -> WarehouseRobot1`).
- Why: the line's sensors are rules of nodes today, and its failures are flags set by actions. A constraint judges the run and never changes what happens, so a failure cannot start from a broken constraint.
- Open: what a sensor says when it sees a part, which is not its state (5.1); an abort while placing, with the part in the gripper; who resets a device, and who hears of it.

<details><summary>Steps</summary>

- ⬜ write the gaps down with the designer
- ⬜ one sensor and one failure on the line, on states

</details>

### ➡️ 5.5 A guideline: how to design devices and the real world
Moved to [initiative 07](07-organising-a-model.md) (7.3), widened to the whole model.

### 👀 5.6 States in the README, the help and the skill
The language reference in the skill, the help's language page and the README, with states instead of modes, transitions, actions and `emit`.
- Why: a modeller using the skill writes the old forms, which will be errors after 5.2.

<details><summary>Steps</summary>

- 👀 the skill's language reference on devices
- 👀 the help's language and runtime pages, and the README; the parcel locker example on states

</details>

### 🔨 5.7 Physical things and the records of them
An `object` is a physical thing: it lies at a point or on a carrier, devices and people move it, and it is the world's. A node is the system's name for an area of the floor, and the layout says which (`size`); an object's node is worked out from where it lies. An `entity` is a record, made and owned by a party. What an object carries of its record is an id, which a device can read (a QR code); which object carries which id is said by whoever labels it. A device finds an object by where it lies and is told what it needs of it; a module keeps its own record, changed by what it hears, and its fields that copy the object are `replica of` it.
```
object RealPart { code: id Part; weight: kg; }

in Picking(at: Spot, weight: kg) {
  if weight > maxLoad then { reason = tooHeavy; Aborted; }
  move gripper to point(at) over stroke;
  let part = RealPart at gripper;
  …
}

Olaf does put(O7, Conv1)
Camera1 -> PartArrived(part: P7) -> Warehouse
```
- Why: the designer (2026-12-23): the arm has no idea it holds a `Part`, and knows nothing of its size or weight. `entity Part located { weight }` was two things in one: the object in the world, and the warehouse's record of it, so a module could mix its record with the real size.
- Decided (the designer, 2026-12-23; `docs/design.md`, "Physical objects and the records of them"): the `object` keyword, instead of `located`; the object named `RealPart`, the record `Part`; a camera reads only the id; a step names what it moves. Picked by the LLM, for review: a wrong weight on record is a physical constraint the run reports (the arm lifts what it holds); phantom stock is found from the `replica of`, and reported as a record of something that is not there.
- Open: how `replica of` finds the object by its code (`one(o in RealPart where o.code == self)` is long); a scale, which would be another device with a reading; overlapping node areas (the first in the map counts; a problem to report?); the floor drawing of an object at a cell's scale (a part hides the slot).

<details><summary>Steps</summary>

- ✅ sketch it on the arm cell with the designer (2026-12-23, with 7.1): object and record, the QR camera, phantom stock
- ✅ the language and the run, on the arm cell (2026-12-23, for review): `object`, a place that is a point or a carrier, `RealPart at …`, node areas (`size`) in the layout, the planner (a person), the camera and Olaf; the state table says which node an object's point is in, the floor draws node areas
- 👀 any object (the designer: a conveyor "doesn't care, it moves objects over in one direction"): a union names the kinds a device takes, `object Package = Part | Shield | Stack;`, like a Rust enum, and `Package at entry` is whichever lies there; entities too (built 2026-12-23, for review; `docs/design.md`, "One name for several kinds")
- 👀 the furniture line moved to objects, elements and faults (2026-12-23, for review; its `history.md`)
- 👀 only the world and devices touch an object (the designer, 2026-12-23): a record, a message or a module that names one, even by id, is an error; found when modules named the furniture line's stacks
- 👀 an element holds only what it `carries` (a vacuum gripper takes a part, never a stack), and of several in one place the top one is taken (the designer, 2026-12-23)
- ⬜ scenarios show what is real and what is a record (the designer, 2026-12-23): reading a scenario, it is not visible whether `Stack01` or `Left01` is a thing on the floor or a record
- ⬜ watch for duplication between objects and their records, and for much access by place (the designer, 2026-12-23, "be cautious about that"): the furniture line looks objects up by label twice (`o.code == part`), in the warehouse's replica and in `StartsComplete`
- ⬜ the CNC line reads the article through the label (`part.code.article`): a device reading a record
- ⬜ how entities and objects are described (the designer, 2026-12-23: "not sure I like" it)
- ⬜ the furniture line, whose devices move located things too; its chariot is a deck that drives (the designer: "a conveyor with a moving base"), two elements
- ⬜ phantom stock (the designer, 2026-12-23: "we had phantom stock errors"): a scenario where an object leaves a slot unseen, and the warehouse's record still says it is there; what the run reports (drift of a record whose object is gone, the arm sent to an empty slot)
- ⬜ the furniture line's records of shields and stacks, a modelling problem, not the language's (the designer, 2026-12-23: "this can wait"): the system orders by place (`Carry(shieldPickup1, zone1)`) and keeps a stack only as its Shipment, so nothing in it can learn that the floor differs: with no shield at the pickup the gantry carries nothing, says `Carried`, and Shipping still sends `ShieldInPlace` (only `ShieldUnderParts` sees it); a wrong stack pulled onto the chariot has no label to read. Wanted: a count of shields as Shipping's state, shields of several sizes, and perhaps a label on the stack that the dock reads (a load unit; the trade's word to be checked)
- ✅ nodes are logistical (the designer, 2026-12-23: "in our system we have nodes that represent certain positions, but they are logistical"): an object lies at a point or on a carrier; a node is the system's name for an area, and the layout says which (the designer: the relation is in the layout); built with the arm cell
- ⬜ a wrong weight on record: the arm lifts more than it can (`ArmLiftsWhatItCan`), with the record's `replica of` the part
- 💤 records drawn on the floor (a part's record where the warehouse believes it is, beside the real part): later, the designer (2026-12-23)

</details>

### 👀 5.8 A device's elements
An element is a point of a device, relative to its base, which the layout gives; it moves, and objects are attached to it. An object's place is a point, or an element, and then it is exactly where the element is. Attach and detach are rules of the run: an element takes an object only where it is, and puts it down where it is, into the node it is told; the run says when either does not hold.
```
device RobotArm {
  reach: cm;
  element gripper;
  in Picking(spot: Spot, weight: kg) {
    move gripper to point(spot) over stroke;
    let part = RealPart at spot;
    attach part to gripper;
    …
  }
  in Placing(spot: Spot) { …; detach (RealPart at gripper) into spot; … }
}
```
- Why: the designer (2026-12-23): the part was put on the arm (`part.location = self`), with the gripper only a point; "saying part is in arm isn't right to me … arm has a base and a gripper".
- Decided (the designer, 2026-12-23; `docs/design.md`, "A device's elements"): `element`, relative to the base; attach and detach as rules of the run, not a constraint each model writes; `detach … into spot`. For review: the rules are exact (a millionth of a floor unit), and their distances have no unit.
- Open: an element on another element; whether `carries` stays.

<details><summary>Steps</summary>

- ✅ a device's elements (the designer, 2026-12-23: "the gripper needs a term of what it is … a device with two elements so that we can refer to one or the other"; built on the arm cell, for review): `element gripper;`, a point relative to the device's `base`, moved by `move`, `attach part to gripper;` and `detach part;`, the arm's `reach` back as `WithinReach`
- ✅ attach and detach rules (the designer, 2026-12-23: "a constraint of attachment? … rather global … attach and detach rules, yes?"; for review): an object is at a point or exactly at an element; `attach` takes it only where the element is, `detach part into spot` puts it down where the element is, and the run says when either does not hold; the trace says what was taken and where it was put down
- ⬜ an element on another element (the designer: "elements can also have their bases relative to parent?"): nesting, `element carriage { element hook; }`, when the furniture line's gantry needs it (its `lift` is a number today)
- 👀 put down on something that moves (a pallet, the chariot's deck): what an element lets go of where a carrier lies, an object that carries it or an element with `carries`, lies on it and moves with it (built 2026-12-23, for review)
- ⬜ whether `carries` stays (the designer is not sure it is right as a language form): an element holds any object; a stack, an object that others lie on, is what is left of it
- 💤 a device mounted on another's element (a gripper on an arm's flange, with its own states and a sensor that says whether it holds something; a conveyor on a chariot): a separate case, for later (the designer, 2026-12-23)

</details>

### 👀 5.9 Faults: what can go wrong with a device
A device declares what can go wrong with it and what physically happens, the scenario says when, in any state, and an `on` for it is the sensor that triggers; without one the device never finds out.
```
fault pipeCracks { suction = false; let part = RealPart at gripper; if part != none then { detach part; } }
on pipeCracks() => if vacuumSwitch then { reason = suctionLost; Aborted; }

Arm1 does pipeCracks       // in the scenario: the world does it, like a person's unasked action
```
- Why: the designer (2026-12-23): "how can a device become aborted? right now there is only detections of this in picking. but for example, holding might fail as well … a gripper failure? but there can also be an arm failure … I don't see yet from device definition or language for that matter how would that happen". Today a failure is `action fail() { Failed; }`, which reads like something the device decides, and says nothing of what it holds.
- Decided (the designer, 2026-12-23): the scenario says it with `does`, not as a message (`Wear -> pipeCracks -> Arm1` has no sender that exists).
- Picked by the LLM, for review: `fault` as the word; a fault goes into no state, and a device does not do its own (both errors); no `drop`, since `detach` without `into` says it; the detection first in the states (`until vacuumLost {}`), found out only at the slot; the designer: "I thought that fault is a mode just like others and it can transition into it from holding?? like on pipeCracks => Aborted". Decided (the designer, 2026-12-23): two things, "one is physical thing happening and what that entails. and another - the sensor triggered": the `fault`, and an `on` for it (`docs/design.md`, "A device's faults").
- Open: a motor that fails mid-move; a pipe repaired; how it meets 5.4 (the designer: a device fails in only two ways, detected by itself or stopped by a person, and the cause is told by the world).

<details><summary>Steps</summary>

- ✅ a person stops it (the designer, 2026-12-23: "a person also could abort the device before it hits an obstacle … there is a button on the device somewhere. or internet button"): `on Stop() => Aborted;` outside the states holds in every state; going into a state already stops a move under way, where it has got to; on the arm cell, Olaf stops the arm while it carries the part; built (2026-12-23, for review): `arm-is-stopped.pulse`, no change to the language
- ✅ after a stop (the designer, 2026-12-23; built, for review): Aborted is a waiting state, and what a person can do with a stopped arm is what it takes there. `PartIsTakenOut`: Olaf takes the part out by hand and presses "remove part" for the warehouse. `PartIsReleased`: Olaf has the arm put it on a conveyor section (`Release(at)`), and takes it from there to the stash; it is never returned, since nobody can say how it lies. Then a reset. Home is Idle
- ❌ a device that says something no story line has (the camera sees the released part and goes into PartArrived): not a problem; the designer, 2026-12-23: "by default it doesnt … we still have defined comms in stories"
- 💤 an error signal from the PLC that stops the whole process until the error is fixed (the designer, 2026-12-23: "in real system we do get a signal from plc about an error and we stop the whole process"): later; the language can say it (a story line from the device, and the modules stop)
- 💤 calibration after a stop (the designer: "not sure we care about this yet")
- 👀 cause, effect and detection apart (the designer: "world triggers obstacle for movement? wear breaks the pipes?"; built 2026-12-23, for review): the cause is the world's, in the scenario (`Arm1 does pipeCracks`); the effect is the device's `fault`, which only changes values and lets the part fall; the detection is the sensor that triggers, `on pipeCracks()`, which stops a move at once
- 👀 on the arm cell (built 2026-12-23, for review): `the-pipe-cracks.pulse`, the pipe cracks while the arm carries the part. `ArmFindsOut`: the switch stops it where it is, over the part, and Olaf takes the part out. `NobodyFindsOut`, an arm without the switch: it opens an empty gripper over the slot (the Detach rule says so), and the warehouse writes the part onto R2S4 while it lies on the floor: phantom stock, whose drift waits for the record's `replica of` (5.7)
- ⬜ the furniture line's `action fail() { Failed; }` as a fault, with an `on` for it, when the line moves to objects (5.7)
- ⬜ a motor that fails mid-move: the move stops where it has got to whether the drive's fault signal is heard or not, which today only going into a state does

</details>
