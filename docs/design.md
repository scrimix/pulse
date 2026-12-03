# Pulse design notes

## What Pulse is
A system design language used as a **process**: sketch a system the way you would on a whiteboard, make the uncertain parts executable, run it, and let the results tell you where the design is wrong. Constraints break, decisions turn out to rest on knowledge a module should not have, and work stalls. Revise the sketch and run it again.

The system is **defined from the outside, not implemented**. A module is a black box: what it decides (in words), the knowledge it owns and needs, the messages crossing its boundary, and the devices it may command. Scenarios play example decisions on each module's behalf. A run checks every decision twice: is the physical result valid (constraints), and could the module have made it with what it knows (knowledge). Writing the decision algorithms (slot picking, scheduling) is a non-goal: if the system has to be implemented, the sketch has no point.

The goal is a **correct and coherent** design: constraints hold under realistic scenarios, each piece of knowledge has one owner, and knowledge is shared between modules asymmetrically and narrowly.

## Core complexity
Architectural problems come from **interactions**. A design is wrong when locally reasonable decisions, made on partial knowledge over time and contending for shared resources, add up to a global state that breaks a constraint. In the furniture line, Machining picks a CNC lane without knowing where the warehouse stores the part; the robot that serves that rack cannot reach the lane. Neither decision is wrong on its own.

## Files
A model is three files:
- [`furniture-line.pulse`](../src/models/furniture/furniture-line.pulse): kinds, devices, knowledge, modules, messages, constraints. No coordinates.
- [`furniture-line.layout.pulse`](../src/models/furniture/furniture-line.layout.pulse): equipment instances with points, paths, reach and durations, grouped into areas.
- [`furniture-line.scenario.pulse`](../src/models/furniture/furniture-line.scenario.pulse): initial state, world inputs, example decisions, horizon, and variations (`extends` / `without`).

Commands: `pnpm scenario src/models/furniture/furniture-line.scenario.pulse [Name | --all] [--brief]` prints the trace, violations and knowledge usage; `pnpm parse <scenario file>` prints static findings; `pnpm format` formats every `.pulse` file (a test fails on unformatted files); `pnpm dev` opens the player.

## Language

### World
- **material**: things that move (`Part`, `Shield`, `Pallet`). Every material has a `place`. A material declared `holds …` is also a place: its contents move with it.
- **place**: where material can be (`ShelfSlot`, `PalletBed`, `RailStop`). Devices also declare sub-places (`place grip at tool;`, `place entry at first(path);`); a sub-place's point can move with the device.
- **device**: equipment with fields, state, timed **actions** and **physics** (`when` lines). Action steps:
  - `move field to point over d` and `move material to place [along path] over d` are **simulated transitions** (durations come from the layout: `cycle / 3` per arm stroke, `pathLength(path) / speed` on a belt, `distance / speed` on the rail): the value interpolates linearly; a moving material is in a transit place owned by the device.
  - `x.place = p`, `field = v` are instant transitions; `wait d`; `forall … : step`.
- Devices **do what they are told**: actions have no guards. A robot told to reach too far reaches too far; the constraint reports it.
- Positions are derived: `point(m)` is the point of `m.place`. We do not track a part in the air; we record device state transitions and interpolate between them.

### Knowledge and modules
- `knowledge Name { owner: Module | world; facts: Kind.field [within area], Kind, …; }` names a piece of knowledge. The world owns physical facts; modules own what they decide and remember. Facts can be restricted to an **area** of the layout (`Material.place within storage`).
- `module Name { owns: …; needs: …; receives: …; sends: …; commands: Kind.action [within area], …; }`. The comment above a module states what it decides.
- Needed world knowledge is sensed instantly (staleness is a later opt-in). Knowledge owned by another module reaches a module only by message.

### Scenario steps
`Module[label]: at t | on Message(field: pattern…) | when condition [after d] => decision;`. A decision sends messages, commands devices, or writes the module's own state. `$x` binds a message field or, in `when`, ranges over all material. A `when` step fires each time its condition becomes true for a binding.

### Expressions
Typed references (`plan.pallet.complete`), `forall/exists x in S [where c]: …`, `=>`, `is Type`, `in`, `count(x in S where c)`, `map(x in S: e)`, `let x = e in …`, `a is prefix of b`, `~=` (tolerance 0.001), and time: `φ at t`, `first time φ`, `became(φ)`, `continuous(e)`, `entryOrder(place, Kind)`, `actions(Kind.action)`, `running(a)`, `start(a)`.

## Semantics
- Virtual time; events ordered by (time, scheduling order). Each event is one transition instant: an arrival, a decision, a message delivery, an action step, a physics reaction. The state after every event is kept, so constraints can look back.
- **Constraints are checked after every event and never enforced.** A top-level `forall` reports one violation per failing item; a violation opens when the item fails and closes at the first event where it holds again.
- `continuous(e)` compares `e` just before and just after the event at the same instant: a place change between two places that do not coincide is a jump. Motion between events is linear, so checking at transition instants is exact for continuity. **Bounds on moving values (reach) are checked at transition instants only**: a tool path that leaves the reach circle mid-move is reported when the move ends, and the violation closes at the next event, which is when the check next runs.
- **Knowledge checks run when a step fires**: every fact its trigger and decision read must be covered by the module's owned or needed items (including the area restriction); every instance it names must be of a kind the module knows, and every place it names must lie in an area it knows; sends, commands and writes must be declared (`sends`, `commands … within`, owned knowledge). A failure is a **knowledge violation**; the decision still executes.
- **Static checks**: knowledge owners and facts exist; a message field whose type the receiver has no knowledge about is a **leak**; a field the sender has no knowledge about is an **unknowable send**.
- **Usage**: the run records which facts each module actually used per knowledge item. Declared but unused knowledge (over-knowledge) and knowledge shared by several modules are reported. This is the knowledge split derived from the task, next to the declared one.
- Deterministic: (model, scenario) gives the same trace. Arrivals are shuffled by their own seed (mulberry32, Fisher–Yates).

## What the furniture line shows
- **Geometry** is traced from the plant layout drawing at 1 px = 1 cm; plant codes are in layout comments (K2 rack feed, R1_x warehouse robots in rack rings N1_x, K5/K6 infeeds, F2/F1 CNC lines, K4/K3 stacked central belts, R2_x pallet robots, P zones, V1 chariot, H1_x shield gantries over S stacks). Not modeled yet: Z1_1, B1_1, K1, G1, G2, V2, I1, Q1/Q2, K7, M1, N2 and the A/B/C marks.
- **Timing** (layout file): a robot transfer is a 20 s cycle (known). Belts 0.2 m/s, CNC lines 8 cm/s with 30 s setup, chariot 0.3 m/s, deck 8 s, gantry 0.4 m/s with a 3 s lift are assumptions until measured. One blank arrives every 30 s; decisions take 1–2 s. A cabinet set takes about 7.5 minutes.
- **CNC lines are through-feed**: a robot sets the part on the infeed (K5/K6); Machining loads a program and releases the part into the CNC line, which mills it while carrying it to the pickup end.
- **Gantries ride rails**: the carriage moves along the rail and the lift goes down and up; `GantryOnRail` checks that it never leaves the rail.
- **CabinetShift**: the cabinet set is stored, milled on the upper line, packed in order and shipped. Two design findings, kept visible:
  - `OneActionPerDevice` for WarehouseRobot1 at 106.7 s: Warehouse commands it to deliver Left01 while it is still returning from storing it. Warehouse has no knowledge of robot state, so its decisions cannot wait for a free robot. Should Warehouse need an arm-state knowledge item?
  - `ArmReach` 259 > 180 for WarehouseRobot2 delivering Top01 to the upper infeed: Machining chooses lines without knowing where a part is stored, and only robot 2 serves rack 3.
- **TopToLowerLane**: Top01 on the lower line. Robot 2 reaches the lower infeed, but the lower pallet robot cannot reach zone 1 (209 > 180): the reach problem moves to the pallet side.
- **PalletizationWatchesStorage**: Palletization starts by looking at shelf slots: a knowledge violation (it reads storage positions and names slots).
- **StartBeforeFullSet**, **PartsBeforeShield**, **WrongPackingOrder**, **Teleport**: each breaks one obligation, quality or physical constraint. In Teleport a robot then grips where a moving part was, a second jump that follows from the first bad decision.
- Usage in CabinetShift: Warehouse declares `Blanks` and `Allocation` but never uses them: its example decisions pair requests with parts by literal id without looking at a blank. Either the scenario should match blanks, or the boundary is wider than the task needs.

## Decisions
- **Modules are defined from the outside.** Decisions live in scenarios as examples, permanently. Rejected: module rules (`when … do`, `choose … by`), which would turn the sketch into an implementation.
- **Knowledge items are the primary design artifact**, owned once, needed explicitly, restricted by area. Rejected: per-module `senses:` lists (transport, not design); knowledge blocks that list messages (they restated the send/receive lists); free reads measured afterwards (boundaries invisible in the model).
- **Timed state transitions with simulated motion** instead of transfer witnesses. The old `TransferWitness`, its four modes, and history-only fields (`arrivedAt`, `storedAtStart`, `packingHistory`, `carry`) are gone: history is queryable, and continuity replaces transfer validation.
- **Physics is in the model**, as short device actions; the runtime is generic and has no furniture code.
- **`Arm` for robots, `Gantry` for the shield gantries, `CncLine` for through-feed machines.** The chariot's deck transfers are a separate action checked by `DeckReach` over recorded actions.
- **Geometry and timing live once**, in the layout file, and the player draws from it: belts with rollers, CNC portals, rack arcs, rails, robots as two fixed-length links (they bend, never stretch), gantries as bridges on their rails. Knowledge areas are an optional overlay. The system view is a **sequence diagram** (module lifelines; messages as arrows, commands and own-state writes on the deciding module, alerts in red; newest at the bottom), drawn in screen pixels. Rejected: modules as boxes on a circle with channels, which hid the messages and shrank the text.
- **Violations are alerts, not panels.** The player shows them as timeline markers, toasts over the floor while they last, and red rings on the equipment; the full lists live in tabs with the trace, knowledge and static findings.
- **Formatting is a tool, not a convention**: `pnpm format`, enforced by a test. The formatter shares the lexer and lays out expressions without a grammar (quantifier headers, `let … in`, `=>` / `or` / `and`, brackets).
- **Rewrite from scratch (2026-12-03).** The previous furniture pipeline, palletizer example, `core/sim.ts`, coherence analysis and player were removed; their uncommitted state is in git stash `pre-rewrite snapshot`. The palletizer deadlock example is to be ported to `.pulse`.

## Hidden assumptions (to challenge)
1. **One run is representative.** It is not; variations and seed sweeps are needed.
2. **Usage is what the scenario exercised.** Knowledge a scenario never needs looks unused.
3. **Sensing is instant and exact.** Staleness, often what breaks real systems, needs an opt-in delay.
4. **FIFO tie-break** for simultaneous events can hide races.
5. **Bounds are checked at transition instants** (see Semantics).
6. **Free variables in `when` range over material only.**
7. **Unknown names are symbols.** A typo in a symbol is not reported.
8. **Areas are flat lists**; a place inside a material (a pallet) is in whatever area that material is in.

## Holes in the furniture model
Shield handling after staging, chariot priorities when several zones call, rack slot counts and part fit, concurrent reservations, `release` onto a section that is not free, what the two central belts K4 and K3 carry and K3's direction (no scenario uses them yet), the second chariot V2, the split of work between the two warehouse robots, and measured belt, CNC and chariot timings.

## Open questions
- Is area the right grain for position knowledge, or should it follow what the scenarios actually use (see Usage)?
- Opt-in read delay and staleness.
- Seed sweeps and a summary across variations.
- Second example: the palletizer deadlock; later a balancing market with several participants.
