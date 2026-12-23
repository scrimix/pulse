# 07 Organising a model

**Goal.** Each part of a model has one place, and a modeller knows which: knowledge, modules, devices, people, the world, entities, messages. What a party keeps to itself is declared with it; what parties share is in knowledge. A guideline says how to use all of it.

**Why.** Many constructs came in quickly (states, the world, bounds, a module for each, paths, lookups, `new or change`), each from a real case, and where things are declared did not follow. A device sits inside a knowledge block, so whoever knows the block knows the device's insides (the warehouse knows the arm's stroke and gripper). A block known by one module only cannot be told from a shared one. Nothing tells a modeller how the pieces fit.

**Status.** 🔨 since 2026-12-23. Decisions will go to `docs/design.md`.

## Tasks

### 🔨 7.1 Where things are declared
A device is a party, like a module and the world: it stands in the system, outside the knowledge blocks, and says what it `knows`, checked like a module's. A message between parties is shared, so it is declared in knowledge, also a device's. An entity declared in a module is the module's own: nobody else knows what it is. One in a knowledge block is shared by whoever knows the block.
```
knowledge Arms { knows: Floor; message Pick { at: id Spot; } … }
device RobotArm { knows: Floor, Arms; … }
module Warehouse { knows: Floor, Parts, Arms; entity Plan { … } }
```
- Why: the designer (2026-12-23): a device with states is like a module now, not knowledge. A block named apart from its module, because it describes entities, is often used by that module only, and then others have to know of it too: a large entity used by one module belongs in it.
- Decided (the designer, 2026-12-23): a device `knows`; shared messages are in knowledge. Picked by the LLM, for review: a module's own entity that another party has to know (a knowledge block or a message names it) is a problem like `indirect`, not an error (`Arms uses Plan, which is Warehouse's own`): the model can be played, and whether Plan should be shared or the message carry less is the design question.
- Not now: types a module keeps to itself (the designer, 2026-12-23: doubtful they are needed).
- A device does not know the entities it handles; how it moves them, and where the records of them are, is [5.7](05-the-real-world-and-the-system.md) (physical things and the records of them).
- Decided (the designer, 2026-12-23): a person says what they know, like any device ("person knows can stay"). Knowing is understanding, not data: a person who knows what a plan is still sees only what is told to them or is in front of them. `Storing` went (the designer: "Storing is also horrible"): it named the warehouse's activity and mixed the part's record, the floor's names and a button; now `Parts` and `Floor`, and the arm knows nothing of parts. `Part` is the system's, not the warehouse's own (the designer: "Part belongs to global system").

<details><summary>Steps</summary>

- 🔨 sketch it on the arm cell with the designer, and answer the open points (2026-12-23, with 5.7): devices built out of the knowledge blocks, for review; people say what they know (decided); open: a module's own entity
- 👀 a device's `knows`, and its check (2026-12-23, for review): checked like a module's, from what it hears and says and the types of its values; `knows` on a device still inside a block is an error; the older form is read as before until every model has moved. Not yet: devices in the player's Knowledge tab
- 👀 a module's own entity: the language and the check (2026-12-23, for review): declared in the module, a block of its own named after it; others know it by id; used whole by another, `indirect` ("uses what is Warehouse's own"); `knows: Warehouse` is an error; a message in a module is an error. No model has one yet
- 👀 every model moved over (2026-12-23, for review): arm cell, site battery, energy, reserve, furniture line; a device in a knowledge block is an error. On the furniture line, `Shipment` and `PartRequest` became Shipping's and Machining's own, since a gantry and a CNC line that knew `Dispatch` and `Milling` had to know cargo through them
- ⬜ blocks by competence, not one per entity (the designer, 2026-12-23: "At this rate you could just split every entity in its knowledge"). On the furniture line, shields and pallets are objects with records, like parts, and their moves are planned; a cargo is the group of a shield and its parts (the designer: "A cargo is the group of shields and parts"); the records and the cargo are one block, and planning their moves another that rests on it. The LLM first said shields need no record, and that a cargo is a plan apart from them

</details>

### ⬜ 7.2 One way to say each thing: find what can be folded together
Moved from [tasks](../tasks.md) (9). Count which constructs each model uses, and find the ones that say the same idea twice: an entity's `lifecycle` (`Placed -> Accepted on OrderConfirmed`) and a device's states; a node's `when` and a state; scenes and stories. Keep what real systems need; fold the duplicates.
- Why: the designer (2026-12-22) worries about Pulse's size. The additions came from real cases, but some are a second notation for one idea, and a sketch needs a language small enough to keep in one's head.

### ⬜ 7.3 A guideline: how to organise a model
What a modeller needs to know to use knowledge, modules, devices, people, the world and entities well, in the skill's guidelines (`references/design.md`) and the help's design guidelines. Moved from [initiative 05](05-the-real-world-and-the-system.md) (5.5, devices and the real world), and widened to the whole model.
- Why: the skill says only "classify by function" and "what can it really do and notice, and how long does it take?". The sessions taught more, and none of it is written down for a modeller. From the devices and the world:
  - what is given and what is designed;
  - a device's states, named by what it is doing, and the one it says;
  - a step that lasts until something holds, instead of ticks;
  - a party that acts on what it was told is a module, not the world;
  - a sensor is physical, not a node;
  - a limit that blocks one direction is a limit, not a state: a full battery still discharges at once (the designer, 2026-12-23: "it will temporarily enter full state and then it would need discharge anyway"); a state is where the device does something else, and leaving it needs something new.
- Open: it needs a look with the designer before it is written, and waits for 7.1 for where things go.

<details><summary>Steps</summary>

- ⬜ gather the lessons from the models' `history.md`, `docs/design.md` and the sessions, with the mistakes that taught them
- ⬜ go through them with the designer: which are general, which belong to one model
- ⬜ write them in the skill and the help, short, in the designer's points (wording agreed first)

</details>
