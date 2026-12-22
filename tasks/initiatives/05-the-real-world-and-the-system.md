# 05 The real world and the system

**Goal.** Model how the real world behaves, and how it meets the system being designed. Devices are given: the system sends them messages, they say what they measured, and their modes say how they change between messages. What nobody in the design decides (the sun, the grid's frequency, wear) acts on its own.

**Why.** Modelling a battery at a site that the grid balancer calls for reserve: the command named its battery by hand and looked like a function call; the battery ran a loop every second and still could not hold a setpoint without an `until` that the real command does not carry; the sun had nobody to come from.

**Status.** 🔨 since 2026-12-22. The plan as first agreed is in [the archive](../archive/sprint-05-devices-and-instances.md) (old ids S5.x). Decisions are in `docs/design.md`.

## Tasks

### 👀 5.1 How devices behave: messages, modes and transitions
A device is told messages and answers with an action (`on Setpoint(power) => hold(power)`). Its modes say how its values change over time (`mode Running every dt { charge -= power * dt; }`), and its transitions when it moves to another mode (`transition Running -> Empty when charge <= 0 MWh`); the run finds that moment and shows it as one row. The energy battery, meter and panels work this way.
- Why: a command was written like a function call; the battery was a loop that ran every second, so the trace had a row for each second, and its state between messages was only as exact as that second.
- Open: who besides a story can tell a device something (❓ a site controller commanding its battery, Machining hearing the feed belt's `Arrived`: is a controller a module or a device?); `every` on devices to be removed, the meter's readings told by a story instead.

<details><summary>Steps</summary>

- ✅ commands as messages, `on` (S5.2); `let` and `if` steps, no behaviour in modules (S5.3); a device says only what a story waits for (S5.5); `run from` (S5.4)
- ✅ modes and transitions (S5.19); the energy model on them (S5.9)
- ⬜ remove `every` from devices; the meter's readings go to a story
- ❌ fold a loop's rounds in the trace (S5.8): modes fixed the flooding
- ❓ who besides a story tells a device something
- 👀 to review: a person's action in a story without a message (`Olaf -> takeAway(R2S1)`) is still allowed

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
- ⬜ commands to robots and belts as messages; `when … do` in devices and nodes (S5.10); waits for 5.1's open question

</details>

### ⬜ 5.4 A guideline: how to design devices and the real world
What a modeller needs to know to describe devices and the world well, in the skill's guidelines (`references/design.md`) and the help's design guidelines.
- Why: the skill says only "classify by function", "what can it really do and notice, and how long does it take?" and "a record of the physical world is always a copy". The sessions on the battery taught more, and none of it is written down for a modeller: what is given and what is designed; continuous change as a mode and a change of mode as a named transition with a `when`; a state like Empty as a mode, not a comment; a device that goes toward its setpoint at the rate it can; the run moving by messages and transitions, not by ticks; a party that acts on what it was told is a module, not the world; a sensor is physical, not a node.
- Open: it needs a look and a thought with the designer before it is written; some of it waits for 5.1's open question (is a controller a module or a device) and for 5.3.

<details><summary>Steps</summary>

- ⬜ gather the lessons from the energy model's `history.md`, `docs/design.md` and the sessions, with the mistakes that taught them
- ⬜ go through them with the designer: which are general, which only the battery's
- ⬜ write them in the skill and the help (wording agreed first), short, in the designer's points

</details>
