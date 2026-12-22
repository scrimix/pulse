# Sprint 5: Devices that run, commands as messages, a module per key

**Goal.** A device is what is given and what the system talks to: it is sent messages, runs its own cycle and says what it measured. The world outside the design is an actor of its own. A module can stand for one participant of many (a monitor per site), and data is found by what identifies it. Found by modelling a battery at a site that is called for reserve: the command named its battery by hand, looked like a function call, one monitor stood for every site, and the battery could not hold a setpoint without an `until` the real command does not carry.

**Status.** doing, agreed with the designer 2026-12-22.

## What was agreed

**Commands and behaviour**
1. **A command to a device is a message.** A device answers it with `on Message(fields) => action(values)`, the fields bound by position. One message starts one action; one action can have several triggers. A message a device has no `on` for is a problem ("NorthBattery is told Setpoint and does nothing with it"). `Sender -> action(…) -> Device` goes away.
2. **Messages are sent only in story lines.** Actions and loops change only their own device's state. A device's `emit` says only *when* a line that a story has happens (the story waits for it, as today); a device that says something no story has written is a problem.
3. **Only devices have behaviour**: `on`, `every`, and the steps `let x = e;` and `if c then { … } else { … }`. In a module they are an error. `if … then … else` and `let … in` as expressions stay everywhere. A device is physics or firmware, controller included: what is given and what we talk to. Modules are what we design, and stories play their decisions.
4. **`every` on a device** is a loop that runs regardless, from the start of the run to its horizon, with the device's own cycle. Its reads go through the knowledge checks. *Revised the same day:* it is for a cycle that says something (a meter's reading); how a device's state changes is said by its modes (16), and a loop that only changes state is reported.
5. **`run from 14:30 until 15:15;`** at the top of a scenario. Loops start at `from`.
6. `move … over` and `abort` stay, for things that move on a floor.

**The world**
7. **`world Grid`** is an actor for what happens outside the design and is decided by nobody in it (the frequency, the sun, wear). Its declaration is in the system; what it does is in the scenario. It acts in two ways: its own state, which devices read in their loops or derived fields, and a message to one device (`Wear -> PartBreaks(1MW) -> NorthBattery`). It has no knowledge and is left out of the knowledge measurement. A party that acts on what the system told it (a grid balancer) is a module.

**A module per key**
8. **`module Monitor[site: id Site]`**: one instance per `Site` of the scenario, named `Monitor[North]` or through data, `Monitor[call.site]`. A module with no key is one instance. An instance knows the thing its key names, and so its wiring (`North.battery`).
9. **What an instance owns.** A record with exactly one key field of the module's key type belongs to that instance (`Telemetry[North, 14:40]`). Another instance that reads or writes it is reported, and so is a message to one instance that carries another's thing ("Monitor[South] is sent Activate(Evening), which is North's"). `knows`, `writes`, `receives` and `sends` are per kind; the knowledge report lists an instance only where it stepped outside its own part.
10. **A sender or receiver can be a path**: `site.battery -> …`, `-> Evening.site.battery`, `-> Monitor[Evening.site]`, read like any value.

**Finding data by its key**
11. **A lookup names things by what identifies them**: the whole key (one record, or none), the leading fields (`Telemetry[North]`), any field by name (`Telemetry[minute: 14:40]`), or a range (`Telemetry[North, 14:36..15:00]`). Ranges are half-open, with open ends (`14:36..`, `..15:00`). A range over a split (`1min`) reports a missing key. Anything else goes through a kind with `where`, and the run counts it as reading all of them. No joins, groups or sorting. Each lookup should read aloud as a phrase of the trade.
12. **Lists slice the same way**, by position: `power[0..15]`, `lastMinute[-60..]`.

**Time**
13. **Two stories at the same moment that touch one field**, one of them writing it, are a problem: their order decides the outcome, and in the real system nobody knows it either. The run still plays them in scheduling order, so it stays deterministic.
14. **A story and a loop at the same moment have a fixed order**: stories first, with the `on` actions they start, then the loops in declaration order. Loops run every tick, and reporting each would be noise. `every … until t` includes `t`.
15. **The trace folds loop steps**: steps of one loop that start nothing, break nothing and are not read by a story are one row (`06:00–17:00 CableMeter every 15min ×44`). *Revised:* what it wanted, a trace that is not flooded by a battery's cycle, comes from 16; what is left to fold are rounds that say what nobody waits for.

**How a device changes (revised the same day, the designer: "transitions and messages are the run resolution")**
16. **The run moves in steps**: a story line, a message, or a device's transition. Between them the state is worked out from the device's **modes**: `mode Running every dt { charge -= power * dt; }` says what changes over `dt`; `transition Running -> Empty when charge <= 0 MWh { power = 0 MW; }` is the only way the mode changes, at the moment it comes true, and is a row of the trace. A message in the condition (`when Setpoint and …`) makes it a transition on that message, which can also not happen. Actions change values, never the mode. A ramp is not a mode: the power goes toward the setpoint at most at its ramp (`clamp`).

**Rejected:** a separate form for actions (`-> path.action(…)`); `send` inside `on` or actions; behaviour on modules; `state charge rate -power` and "grows while" (and, built and dropped the same day, `changing by` with `when x reaches v`: no named transitions, no dt, and no ramp); an action that changes the mode; a transition without `when`; a defined order for stories at one moment; a `World` module that knows everything; a sender-less message from the world; an instance seeing only its own part of a kind (it fixed a badly written formula: the key does it); `last(list, n)` (slicing does it); a field of a list (`Telemetry[North].energy`); a step in a key range, until a model needs it.

## Tasks

| Id | Task | Status |
|---|---|---|
| S5.1 | `docs/design.md`: the decisions above with what was rejected and why, and the line for lookups | done |
| **Slice 1: devices that run** | | |
| S5.2 | Commands as messages: `on Message(fields) => action(values)` in devices; `Sender -> action(…) -> Device` removed; a message with no `on` is a problem | done |
| S5.3 | `every` on devices; `let` and `if` as steps; the step forms in a module are an error; stories before loops at one moment | done |
| S5.4 | `run from … until …` | done |
| S5.5 | `emit` only for a line some story has; a device that says an unwritten message is a problem | done |
| S5.6 | `world`: declared in the system, its state read by devices, its messages to devices; left out of the knowledge measurement. **Decision:** how a scenario changes a world's state (proposed `change Grid { frequency: 49.85Hz; }` with no `by`) | done (the proposed form, for review) |
| S5.7 | Slicing lists: `[a..b]`, open ends, negative positions | done |
| S5.19 | The run moves in steps (revised decision, for review): a device's modes (`mode Running every dt { … }`) and its transitions (`transition A -> B when …`, a message in the condition), worked out exactly between steps and marked in the trace; `x += e`; `range of MWh`; `clamp`; constraints judged where they break between steps; a loop that says nothing reported | done (for review) |
| S5.8 | Trace and player: loop steps folded; a world shown as a sender | todo |
| S5.9 | Energy model: the battery holds a setpoint, its power ramps toward it, and it is Empty or Full (modes and transitions) (no `run`, `move` or `abort`); the meter counts what goes through the cable and reports its register and the balancer takes the difference; panels read a `Weather` world; a part breaks by `Wear`. `history.md` says what changed | done |
| S5.10 | Furniture: commands to robots and belts as messages. **Decision:** whether `when … do` stays in devices and nodes (proposed: stays for now, as the sensor of a node) | todo |
| **Slice 2: a module per key** | | |
| S5.11 | `module M[key: id K]`: instances, what an instance knows, what it owns, a read, write or message across instances reported, the knowledge report per kind | todo |
| S5.12 | Paths as sender and receiver | todo |
| S5.13 | Lookups by key: leading fields, by name, ranges; a missing key in a range over a split reported | todo |
| S5.14 | New model: batteries at sites kept ready for the grid balancer, scenario `TheCallOutlastsTheCharge`; its run checked against the expected one (the battery stops at about 14:57:30 with about 0.194 MWh; about 0.706 MWh delivered against 0.8) | todo |
| **Slice 3: the same moment** | | |
| S5.15 | Two stories at one moment that touch one field, one writing it, reported | todo |
| **After** | | |
| S5.16 | Help, README, the skill and `AGENTS.md`; wording agreed with the designer before editing | todo |
| S5.17 | VS Code: highlighting, formatting and definitions for what changed, then rebuilt | todo |
| S5.18 | A second scenario of the new model: the frequency dips (FCR) while a call runs, once the first one runs | todo |

**Order:** S5.1, then slice 1 with the energy model (S5.9) as the case that drives it, then furniture (S5.10). Slice 2 with the new model (S5.14), then slice 3, then the texts and the editor. Each slice is a version step (0.5.6, 0.5.7, …) and is reviewed by the designer before the next starts.
