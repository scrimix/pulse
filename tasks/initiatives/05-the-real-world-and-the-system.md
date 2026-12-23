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
A sensor sits at a position and sees what physically happens there. It is not a node, and the system maps sensors to nodes. A device fails in only two ways (the designer): it detects it by itself (a collision sensor feels a part already on the slot, a drive's fault signal), or a person stops it. The cause of a burnt motor is told by the world (`Wear -> MotorBurns() -> WarehouseRobot1`).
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

### ⬜ 5.7 Physical things and the records of them
A located thing is physical, and where it is is a fact of the world. A device moves it without knowing what it is: the arm puts whatever is in its gripper on the spot it was told. A module does not see the world; it keeps its own record of the thing, changed by what it hears (`Arm1 -> Placed(S1) -> Warehouse`) or by the target it sent itself, and the run measures where the record and the world disagree (`replica of`). What a device needs to know of a thing is sent in the message, as the spot is (`Pick(at: S1, weight: 18 kg)`); the arm knows its own `maxLoad`.
```
in Picking(at: Spot, weight: kg) {
  move gripper to point(at) over stroke;
  if weight > maxLoad then { … Aborted; }
  take from at;
}
```
- Why: the designer (2026-12-23): the arm has no idea it holds a `Part`, and knows nothing of its size or weight. Its steps look the part up as a `Part` today (`one(p in Part where p.location == at)`, `part.weight`), so with a device's `knows` (7.1, [initiative 07](07-organising-a-model.md)) it would have to know the warehouse's entities. And `entity Part located { weight }` is two things in one: the object in the world, and the warehouse's record of it.
- Open: how a step says "take what is there" and "put it down" (`take from at` is a placeholder); whether the record becomes the module's own entity (7.1) and the object stays in the world; a too heavy part whose weight on record is wrong (the arm lifts more than it was told: a physical constraint?); whether a device ever senses something of a thing by itself (a scale), or that is always another device.

<details><summary>Steps</summary>

- ⬜ sketch it on the arm cell with the designer
- ⬜ the language and the run
- ⬜ the furniture line, whose devices move located things too

</details>
