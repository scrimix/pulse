# 05 The real world and the system

**Goal.** Model how the real world behaves, and how it meets the system being designed. Devices are given: the system sends them messages, they say what they measured, and their modes say how they change between messages. What nobody in the design decides (the sun, the grid's frequency, wear) acts on its own.

**Why.** Modelling a battery at a site that the grid balancer calls for reserve: the command named its battery by hand and looked like a function call; the battery ran a loop every second and still could not hold a setpoint without an `until` that the real command does not carry; the sun had nobody to come from.

**Status.** 🔨 since 2026-12-22. The plan as first agreed is in [the archive](../archive/sprint-05-devices-and-instances.md) (old ids S5.x). Decisions are in `docs/design.md`.

## Tasks

### 👀 5.1 How devices behave: messages, modes and transitions
A device is told messages and answers with an action (`on Setpoint(power) => hold(power)`). Its modes say how its values change over time (`mode Running every dt { charge -= power * dt; }`), and its transitions when it moves to another mode (`transition Running -> Empty when charge <= 0 MWh`); the run finds that moment and shows it as one row. The energy battery, meter and panels work this way.
- Why: a command was written like a function call; the battery was a loop that ran every second, so the trace had a row for each second, and its state between messages was only as exact as that second.
- Decided: a controller is like a PLC: given, it is a device; built by the designers, it is a module, and stories play it. Either way it tells a device something in a story line (a given one `emit`s it).

<details><summary>Steps</summary>

- ✅ commands as messages, `on` (S5.2); `let` and `if` steps, no behaviour in modules (S5.3); a device says only what a story waits for (S5.5); `run from` (S5.4)
- ✅ modes and transitions (S5.19); the energy model on them (S5.9)
- ✅ no `every` on devices, an error with a hint; the meter's readings are only the story's (the run is the same, the reading comes first at its moment)
- ✅ what a device's action reads is checked like anybody's, also after a `wait`; where a thing is, is physical, and a device or a person sees it; nothing else of a record (a PLC is told a part's size in a message)
- ❌ fold a loop's rounds in the trace (S5.8): modes fixed the flooding
- ✅ who besides a story tells a device something: nobody; a controller is a device when given, a module when built (the designer, 2026-12-22)
- 👀 `Olaf does takeAway(R2S1)`: a person or a machine does one of its actions unasked (people do things without saying anything; a gripper fails); the arrow form read like a message (the designer)
- ⬜ the skill's language reference on devices as they are now: `on`, modes and transitions, the world, `does`; it still shows devices before them, so a modeller using the skill writes forms that are errors now
- ⬜ the energy model's readings as they work: the devices say them, and a monitor collects them, asks for them and adds them up; until then the modes and transitions (the run in steps) are not settled

</details>

### 🔨 5.2 The world
`world Weather { state sun: MW = 0; }` stands for what happens outside the design and is decided by nobody in it. Devices read its state, and it tells a device something (`Wear -> PartBreaks(1) -> Bess`). It has no knowledge and is left out of the knowledge report; a party that acts on what it was told, like the grid balancer, is a module.
- Why: the sun, the frequency and wear had nobody to come from; the ways left were a module standing for the world, which would count as knowing everything, or a message without a sender.
- Open: the sun is changed by a story step by step, while it is a curve over the day, and a world cannot have modes; the player does not show a world as a sender.

<details><summary>Steps</summary>

- 👀 `world`, and `change Weather { sun: 5; }` without `by` (S5.6)
- ⬜ the world as a sender in the player (S5.8)
- ⬜ a world that changes over time by itself

</details>

### ⬜ 5.3 Sensors, machines and robots on the furniture line
Written down, not modelled yet (the designer: hard to model, not full attention yet).
- Why: the line's robots and belts are commanded by calls with fixed cycle times, and its sensors are rules of nodes. A sensor sits at a position and sees physical activity; it is not a node, and the system maps sensors to nodes. Its condition is about any part (`$p`), not its own state. A machine's events (a cycle done, an alarm) come from its own modes, unlike a sensor's. Robots have Home, Picking, Placing and error states: what makes one fail, what resets it, what happens to what it held. `move … over 20s` against a speed.

<details><summary>Steps</summary>

- ⬜ write the gaps down with the designer
- ⬜ commands to robots and belts as messages; `when … do` in devices and nodes (S5.10)

</details>

### ⬜ 5.4 A guideline: how to design devices and the real world
What a modeller needs to know to describe devices and the world well, in the skill's guidelines (`references/design.md`) and the help's design guidelines.
- Why: the skill says only "classify by function", "what can it really do and notice, and how long does it take?" and "a record of the physical world is always a copy". The sessions on the battery taught more, and none of it is written down for a modeller: what is given and what is designed; continuous change as a mode and a change of mode as a named transition with a `when`; a state like Empty as a mode, not a comment; a device that goes toward its setpoint at the rate it can; the run moving by messages and transitions, not by ticks; a party that acts on what it was told is a module, not the world; a sensor is physical, not a node.
- Open: it needs a look and a thought with the designer before it is written; some of it waits for 5.3.

<details><summary>Steps</summary>

- ⬜ gather the lessons from the energy model's `history.md`, `docs/design.md` and the sessions, with the mistakes that taught them
- ⬜ go through them with the designer: which are general, which only the battery's
- ⬜ write them in the skill and the help (wording agreed first), short, in the designer's points

</details>

### 💤 5.5 What a device says: `emit` designed again
A device's message is written twice: in its action (`emit PartLifted(from: from);`) and in the story (`Olaf -> PartLifted(R2S1) -> Warehouse`), with its values in both.
- Why: the designer (2026-12-22): it is duplicated and easy to forget, and the emit is not timing: the message is right there in the action. The decision behind it (2026-12-14: messages only in story lines, an `emit` says only when a line happens) is wrong. Forgetting one side is not caught well: an emit with no line is reported only when it runs; a line with no emit is reported only if the device emits something else (`Arm never says Ready`), and a device that emits nothing (all of the energy model's) is just told by the story, without waiting.
- Open: everything; to be designed with the designer before anything is built. Waits for nothing.

<details><summary>Steps</summary>

- ✅ collect every place a device emits, in the models and tests, and what the story line adds there
  - Only the furniture line emits: 17 emits, about 140 story lines. The energy model has no emit: its 11 device lines (`BigBattery -> ChargeReading`, `Panels -> SunReading`, `CableMeter -> MeterReading`) come when the story says. The tests have 4.
  - Who is told is only in the line: the same `Arrived` from a conveyor goes to Warehouse (`rackFeed12`) or to Machining (`upperFeed`); `DeviceFailed` and `PlantRestarted` go to four modules.
  - The values are written twice and matched by value: `emit TransferDone(from: from, to: to)` and `WarehouseRobot1 -> TransferDone(StoredPart[Left01].slot, upperFeed.entry) -> Warehouse`, where the command said `believedAt`.
  - Emits come from three places: an action after it moved something (`TransferDone`, `Carried`, `StoppedAt`), a `when` on a node or a device (`PartIn` at the Source, `Arrived` at a belt's end, `TakenIn`), and an action done unasked (`Olaf does swap` emits four messages, written again as four lines).
  - One action, several messages, in different stories: the CNC's `when` emits `TakenIn` (story FeedLeft) and `Milled` or `JobFailed` (story MillLeft), and a rule picks which by the part.
- ✅ tried: all emits cut from a copy of the furniture line. Each device line is then told a second after the line before it: `WarehouseRobot1 -> TransferDone(…)` comes 1s after the `Transfer`, while the arm takes 13s. The warehouse marks the part Stored while it is still at the infeed (drift), sends the robot its next order while it is busy (`OneOrderAtATime` broken in five devices), and two parts end up on one belt. Clean runs before, all four scenarios broken after.
- ✅ thought about: links as in a Qt-like event library (`link(event, queue, method)`, the sender only emits). The designer: links describe relations between objects at run time, and a scenario is not a run time.
- ✅ research: how PackML describes failure states, and how others write scenarios of devices and what they say to each other, failures included ([report](../../research/Device%20failures%20in%20scenario%20models.md))
- ❓ the design, with the designer. A candidate (the designer, 2026-12-22): the device describes its modes and transitions with their timing, and the story says which transition is reported, with what, to whom: `WarehouseRobot1 Placing -> Homing: TransferDone(R1S2) -> Warehouse`. The message is written once, and the transition is the when; a line without a transition (`BigBattery -> ChargeReading`) is sent when the story gets there. Open: the values (the device keeps `from` and `to` as state, not as an action's arguments), which time the transition is meant when it happens again, a transition nobody reports.
- Postponed (the designer, 2026-12-22): the energy model needs none of it; it waits on 6.2.

</details>

### 💤 5.6 Devices as modes and transitions, not actions with flags
The furniture line's devices keep their state machines in actions and flags: the arm has `state failed: Bool` set by `fail()` and cleared by `repair()`, the CNC `loaded` set at the end of `load()` after `wait setup`, the chariot `stop = none` while it drives, and every device counts `orders` to say it is busy. Modes and transitions name these (`mode Failed; transition Working -> Failed when …`), and the battery already uses them.
- Why: the designer (2026-12-22): the models use actions where transitions belong.
- Open: whether a timed action (`move … over`, `wait`) stays, or its phases become modes; what starts a transition a person or wear causes (`WarehouseRobot1 does fail()`); whether a device says something on a transition, which touches 5.5; scenes are a third way to write a set of steps, next to actions and modes. Waits for nothing.
- The robots have these modes: home, picking, moving, placing, going home, and failure states, perhaps one on the PLC's side (the designer). Any mode can go into a failure, which is a special kind; PackML has several kinds (held, suspended, stopped, aborted).
- Postponed with 5.5 (the designer, 2026-12-22).
- Failures (the designer, 2026-12-22): a robot fails also outside the transitions it expects, like a part put on a slot that is not empty because of a communication bug. A gripper that feels a part slip is an expected transition; the failure is still needed for what nobody's sensor expects. A device goes into a failure only in one of two ways (the designer): it detects it by itself, or a person stops it. The arm that puts a part on an occupied slot crashes because its collision sensor feels the part already there, which is where a thing is, which a device sees; a burnt motor is the drive's own fault signal, its cause told by the world (`Wear -> MotorBurns() -> WarehouseRobot1`). So a failure is a transition on what the device senses or is told, and a constraint stays a judge. Rejected: a story that starts when a constraint breaks (the designer: a constraint is about the run, not part of the scenario, and never changes what happens).

<details><summary>Steps</summary>

- ✅ research: how PackML describes failure states, and how others write scenarios of devices and what they say to each other, failures included ([report](../../research/Device%20failures%20in%20scenario%20models.md))
- ❓ the design, with the designer

</details>
