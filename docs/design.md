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
- [`furniture-line.layout.pulse`](../src/models/furniture/furniture-line.layout.pulse): equipment instances with points, paths, reach and durations, grouped into areas, and the logical map.
- [`furniture-line.scenario.pulse`](../src/models/furniture/furniture-line.scenario.pulse): initial state, world inputs, example decisions, horizon, and variations (`extends` / `without`).

Commands: `pnpm scenario src/models/furniture/furniture-line.scenario.pulse [Name | --all] [--brief]` prints the trace, violations and knowledge usage; `pnpm parse <scenario file>` prints static findings; `pnpm format` formats every `.pulse` file (a test fails on unformatted files); `pnpm dev` opens the player.

## Language

### World
- **entity**: a domain thing with identity and state, physical or not (`Part`, `Cargo`, `FurnitureSet`). Traits say what it can do:
  - `located`: it has a `location` and moves continuously (`Part`, `Shield`, `Stack`).
  - `carries …`: other entities can be located on it and move with it (a `Stack` carries its shield and parts). **A carrier is not a node.** A `Location` is a node or a carrier. A device can carry too: `device Arm carries Entity at tool` (a picked part is located on the arm, at its tool).
  Who owns an entity's facts is said by knowledge items, per field, not by the keyword: the world owns where a stack is and what is on it, Palletization owns the cargo it plans for it.
- **node**: a kind of point in the logical map where things can be (`ShelfSlot`, `PalletizationZone`, `RailStop`, `ShieldZone` where empty shields are piled); `holds many` marks a node that takes several things. The system declares node kinds only; the nodes themselves are in the layout's map. Devices bring their own nodes (`node entry at first(path);`, `node deck at pos;`), whose points follow the device.
- **device**: equipment with fields, state, timed **actions** and **physics** (`when` lines). Action steps:
  - `move field to point over d` and `move thing to location [along path] over d` are **simulated transitions** (durations come from the layout: `cycle / 3` per arm stroke, `pathLength(path) / speed` on a belt, `distance / speed` on the rail): the value interpolates linearly; a moving thing is in a transit owned by the device.
  - `x.location = p`, `field = v` are instant transitions; `wait d`; `forall … : step`.
- Devices **do what they are told**: actions have no guards. A robot told to reach too far reaches too far; the constraint reports it.
- Positions are derived: `point(m)` is the point of `m.location`. We do not track a part in the air; we record device state transitions and interpolate between them.

### Logical map
The layout's `map` is the logical view of the floor: every node instance with its point, the groups, and which device can move things between which nodes. Equipment (devices with geometry and timing) is declared outside it; a node declared outside the map, or a non-node inside it, is a static finding.
```
map {
  ShelfSlot R1S1 at (1673, 446);                         // a node
  node rack1: R1S1, R1S2;                                // one node for several nodes
  rackFeed12.end -> rack1, rack2 by WarehouseRobot1;     // each from to each to
  rack1, rack2 -> upperFeed.entry, central.entry by WarehouseRobot1;
  chariot.deck -> zone1, zone2, zone3, zone4 by chariot;
}
```
Edges may also name device nodes (belt ends, the chariot deck, which moves). A `node` group can stand for several nodes: a rack is one node, while the slot stays a part's location. Node grain and location grain are separate choices; the map is as coarse as the architecture needs. Edges are **declared**, never derived: the map is a design statement, and geometry checks it. The runtime records a **hop** each time a located thing arrives at a node from another node, with the device that moved it; a device carrying a thing (an arm mid-transfer) and transits are passed through, a node inside a group is at the group; a thing on a carrier is at the carrier's node (it does not hop when the carrier moves). Device actions can follow the map: a belt's `release` moves a thing to `nextNode(end, self)`, the one node its edge from the end leads to (none or several is a model error). A node's `outline` in the layout is drawing only. The model judges hops and edges with ordinary constraints over `hops(Kind)`, `edges(Kind)` and `edge(from, to, device)`:
- `MovesAlongEdges`: every hop follows an edge of the device that made it.
- `EdgesWithinReach`: every robot edge is within the robot's reach, for every node a group stands for (`members(node)`) (checked from the first instant, so a bad map shows before anything moves).

### Knowledge and modules
- `knowledge Name { owner: Module | world; facts: Kind.field [within area], Kind, …; }` names a piece of knowledge. The world owns physical facts; modules own what they decide and remember. Facts can be restricted to an **area** of the layout (`Entity.location within storage`). A field fact on a supertype makes known only the kinds that have the field: `Entity.location` makes parts, shields and cargos known, not furniture sets.
- `module Name { decides: …; owns: …; needs: …; receives: …; sends: …; commands: Kind.action [within area], …; }`. `decides` names the questions the module answers (`startCargo`, `chooseLine`); the comment above the module says them in words. Scenarios play decisions; nothing implements them.
- Needed world knowledge is sensed instantly (staleness is a later opt-in). Knowledge owned by another module reaches a module only by message. A module that needs no positions sees the world only through **signals** (below).
- Knowing the map is not knowing what is on it: a fact on a node kind (`knowledge StorageMap { owner: world; facts: Node within storage; }`) lets a module name the nodes of an area. A module knows the kinds of the devices it may command.

### Signals
```
signal Arrived { device: Conveyor; node: Node; }
device Conveyor { … when $m.location == entry => { move $m to end along path over …; emit Arrived(device: self, node: end); } }
module Warehouse { needs: PartSpecs, StorageMap; receives: …, Arrived within storage, …; }
```
A **signal** is a message the world sends, as a controller does: a device or node `emit`s it from an action or a `when` line, and every module that receives it gets it (`within area`: only from devices and nodes in that area, the module's wiring). Signals say what a sensor or device can tell: something arrived at the belt end, a robot put down from `from` to `to`. They carry no identity, except where identity really comes with the thing: the MLL hands each part's data over with the part (`PartIn`), on the `Source` node. Modules cannot send signals; module steps cannot emit them.

A module that sees only signals keeps its own copy of the world from them and decides on the copy. `on Signal(…) when condition` matches a signal against the module's own state; free variables in the condition range over located entities, as in `when` steps. Warehouse's tracking rule is three steps: a part is where the MLL handed it over; whatever it believed at the start of a move is at its end once the device says so.

### Lifecycles
```
lifecycle Cargo.status {
  Created -> Active by Palletization.composeCargo;              // a decision
  Active -> Ready when length(assigned) == length(set.specs);   // a consequence of a fact
  Ready -> Palletizing by Palletization.startCargo guard <condition>;
  Outputting -> Done on StackShipped;                           // a consequence of a message
}
```
A lifecycle declares the states of one state field and its allowed transitions; the field is added to the kind, starting in the first state. A transition is either a **decision** (`by Module.decision`) or a **consequence** (`on Message`, `when condition`); a `guard` is what must hold when a decision is made. Inside conditions, names resolve to the entity's own fields, and `self` is the entity.

### Copies and drift
A module's own record of a world fact is a field that `mirrors` it: `state at: map Part to Location = {} mirrors key.location;` (for a map, each entry copies the expression with `key` bound to the entry's key). The module keeps the copy by its own decisions and from signals; the run compares it with the world after every event. A **drift** lasts from the first event where an entry disagrees until it agrees again (or the module stops claiming it, by writing none). A copy cannot see inside a move: while a device moves a thing (a transit, or the thing carried by an arm), believing where the move started, where it goes, or the device itself agrees; anything else is drift (Teleport's part riding a belt the copy never heard of). A disagreement that opens and closes at the same instant (a copy updated by the signal of that very change) is not a drift unless a decision read it in between. A step that plays a decision and reads a drifting copy (the entry it read, for a map) is a **decision made on drift**, with what the module believed and where the thing really was; bookkeeping steps that read an entry to update it are not decisions. Decisions on drift are not violations; they are where wrong copies start to matter.

Robots pick at locations, not parts: `transfer(from, to)` picks whatever is on top at `from` (`top(from)`), or nothing, and puts down what it carries (`carried(self)`). Identity is the business of whoever commands them.

### Scenario steps
`Module[.decision][label]: at t | on Message(field: pattern…) [when condition] | when condition [after d] => body;`. `.decision` names the declared decision the step plays; bookkeeping steps (recording an allocation) play none. `world: …` steps are **disturbances**: things no module does (an operator, a fault), not checked against any knowledge. A decision sends messages, commands devices, writes the module's own state, or creates an entity: `create Cargo CabinetCargo { target: $c; zone: zone1; … }`. A created entity does not exist before (its name is none until then); its given fields are writes by the deciding module, checked like any other, and the module must own knowledge of its kind. `$x` binds a message field or, in `when`, ranges over all located entities. A `when` step fires each time its condition becomes true for a binding.

### Expressions
Typed references (`cargo.stack.location`), `forall/exists x in S [where c]: …`, `=>`, `is Type`, `in`, `count(x in S where c)`, `map(x in S: e)`, `let x = e in …`, `a is prefix of b`, `~=` (tolerance 0.001), and time: `φ at t`, `first time φ`, `became(φ)`, `continuous(e)`, `entryOrder(place, Kind)`, `actions(Kind.action)`, `running(a)`, `start(a)`.

## Semantics
- Virtual time; events ordered by (time, scheduling order). Each event is one transition instant: an arrival, a decision, a message delivery, an action step, a physics reaction. The state after every event is kept, so constraints can look back.
- **Constraints are checked after every event and never enforced.** A top-level `forall` reports one violation per failing item; a violation opens when the item fails and closes at the first event where it holds again.
- `continuous(e)` compares `e` just before and just after the event at the same instant: a location change between two locations that do not coincide is a jump. Motion between events is linear, so checking at transition instants is exact for continuity. **Bounds on moving values (reach) are checked at transition instants only**: a tool path that leaves the reach circle mid-move is reported when the move ends, and the violation closes at the next event, which is when the check next runs.
- **Knowledge checks run when a step fires**: every fact its trigger and decision read must be covered by the module's owned or needed items (including the area restriction); every instance it names must be of a kind the module knows, and every node it names must lie in an area it knows; sends, commands and writes must be declared (`sends`, `commands … within`, owned knowledge). A failure is a **knowledge violation**; the decision still executes.
- **Lifecycle checks run on every write to a lifecycle field**, before the write: the transition must be declared; a `by` transition must be written by a step playing that decision, an `on` transition by a step triggered by that message, and a `when` condition must hold; the guard must hold. Conditions and guards are evaluated by the runtime, not read by the module, so they do not count as module knowledge. A failure is a **lifecycle violation**; the write still happens. The run also counts how often each declared decision was played.
- **Static checks**: knowledge owners and facts exist; **each fact has one owner** (two items with different owners naming the same field of the same kind, in overlapping areas, are reported as `owned-twice`); writes are checked per field (Palletization may write `Cargo.status`, not `Cargo.location`); lifecycle `by` decisions are declared by their module and `on` messages exist; scenario steps play only declared decisions; a message field whose type the receiver has no knowledge about is a **leak**; a field the sender has no knowledge about is an **unknowable send**.
- **Usage**: the run records which facts each module actually used per knowledge item. Declared but unused knowledge (over-knowledge) and knowledge shared by several modules are reported. This is the knowledge split derived from the task, next to the declared one.
- Deterministic: (model, scenario) gives the same trace. Arrivals are shuffled by their own seed (mulberry32, Fisher–Yates).

## What the furniture line shows
- **Geometry** is traced from the plant layout drawing at 1 px = 1 cm; plant codes are in layout comments (K2 rack feed, R1_x warehouse robots in rack rings N1_x, K5/K6 infeeds, F2/F1 CNC lines, K4/K3 stacked central belts, R2_x pallet robots, P zones, V1 chariot, H1_x shield gantries over S stacks). Not modeled yet: Z1_1, B1_1, K1, G1, G2, V2, I1, Q1/Q2, K7, M1, N2 and the A/B/C marks.
- **Timing** (layout file): a robot transfer is a 20 s cycle (known). Belts 0.2 m/s, CNC lines 8 cm/s with 30 s setup, chariot 0.3 m/s, deck 8 s, gantry 0.4 m/s with a 3 s lift are assumptions until measured. One part arrives every 30 s; decisions take 1–2 s. A cabinet set takes about 7.5 minutes.
- **CNC lines are through-feed**: a robot sets the part on the infeed (K5/K6); Machining loads a program and releases the part into the CNC line, which mills it while carrying it to the pickup end.
- **Gantries ride rails**: the carriage moves along the rail and the lift goes down and up; `GantryOnRail` checks that it never leaves the rail.
- **CabinetShift**: the cabinet set is stored, milled on the upper line, packed in order and shipped. Two design findings, kept visible:
  - `OneActionPerDevice` for WarehouseRobot1 at 106.7 s: Warehouse commands it to deliver Left01 while it is still returning from storing it. Warehouse has no knowledge of robot state, so its decisions cannot wait for a free robot. Should Warehouse need an arm-state knowledge item?
  - `ArmReach` 259 > 180 for WarehouseRobot2 delivering Top01 to the upper infeed: Machining chooses lines without knowing where a part is stored, and only robot 2 serves rack 3.
- **TopToLowerLane**: Top01 on the lower line. Robot 2 reaches the lower infeed, but the lower pallet robot cannot reach zone 1 (209 > 180): the reach problem moves to the pallet side.
- **PalletizationWatchesStorage**: Palletization starts by looking at shelf slots: a knowledge violation (it reads storage positions and names slots).
- **Cargo lifecycle** in CabinetShift: Created → Active → Ready → Palletizing → Outputting → Done, every transition clean. `startCargo` is the only real decision after composition; Ready, Outputting and Done are consequences.
- **StartBeforeFullSet**: Active → Palletizing is not a transition (a lifecycle violation; this replaced the `FullSetBeforePalletizing` constraint, now the start guard). **PartsBeforeShield**: `ShieldUnderParts`. **WrongPackingOrder**: `StackMatchesCargo`, and the Outputting condition fails. **Teleport**: Left01 jumps from its slot onto the belt; Palletization starts the cargo on allocation messages while Left01 is already off its shelf (the start guard catches it), and Warehouse delivers from its stock, which still says R2S1: a decision on drift. The robot reaches into the empty slot and carries nothing, and the cargo stays in Palletizing.
- **Warehouse sees only signals**: it needs the storage map and part specs, no positions. Its stock follows every part from the MLL through the feeds into a slot by signal, and its store and allocate decisions trigger on the stock; the clean run has no drift. Unwire the rack feed sensor (`Arrived within storage`) and the stock stays at the feed entry while the part waits at the end: nothing is stored, and nothing reports the stall yet.
- **Drift** (disturbances, Warehouse's `Stock`): **PartRemovedFromSlot**: an operator takes Left01 out of its slot; Warehouse's stock still says R2S1, it delivers on that, the robot carries nothing, and the cargo never completes. **PartsSwapped**: Left01 and Right01 are swapped by hand; the robot delivers Right01 where Left01 was expected, the stack starts with `CAB600R` (`StackMatchesCargo`), and Right01's stock entry stays wrong to the end. The operator's moves are also moves with no edge, by no device.
- Usage in CabinetShift: Warehouse declares `PartSpecs` and `Allocation` but never uses them: its example decisions pair requests with parts by literal id without looking at a part spec. Either the scenario should match specs, or the boundary is wider than the task needs.

## Decisions
- **Modules are defined from the outside.** Decisions live in scenarios as examples, permanently. Rejected: module rules (`when … do`, `choose … by`), which would turn the sketch into an implementation.
- **Knowledge items are the primary design artifact**, owned once, needed explicitly, restricted by area. Rejected: per-module `senses:` lists (transport, not design); knowledge blocks that list messages (they restated the send/receive lists); free reads measured afterwards (boundaries invisible in the model).
- **Timed state transitions with simulated motion** instead of transfer witnesses. The old `TransferWitness`, its four modes, and history-only fields (`arrivedAt`, `storedAtStart`, `packingHistory`, `carry`) are gone: history is queryable, and continuity replaces transfer validation.
- **Physics is in the model**, as short device actions; the runtime is generic and has no furniture code.
- **`Arm` for robots, `Gantry` for the shield gantries, `CncLine` for through-feed machines.** The chariot's deck transfers are a separate action checked by `DeckReach` over recorded actions.
- **Geometry and timing live once**, in the layout file, and the player draws from it: belts with rollers, CNC portals, rack arcs, rails, robots as two fixed-length links (they bend, never stretch), gantries as bridges on their rails. Knowledge areas are an optional overlay. The system view is a **sequence diagram** (module lifelines; messages as arrows, commands and own-state writes on the deciding module, alerts in red; newest at the bottom), drawn in screen pixels. Rejected: modules as boxes on a circle with channels, which hid the messages and shrank the text.
- **Violations are alerts, not panels.** The player shows them as timeline markers, toasts over the floor while they last, and red rings on the equipment; the full lists live in tabs with the trace, knowledge and static findings.
- **The spec is a part's identity** (2026-12-04): `PartSpec` is the panel *and* its milling layout, named by its article number (`key article: Article;`: a `key` field identifies a record type's values, and reports show such records by it); parts with the same spec are interchangeable, and a part milled to another layout is another part. A furniture set is its specs in packing order. Rejected: a `Component` type (role id + raw spec + layout), which split one identity in two and gave parts a role (`left`) the domain does not have. Assignment is keyed by Palletization's own requests; the set order and milling checks compare specs (`map(p in packed: p.spec) is prefix of set.specs`, `p.milled == p.spec.layout`).
- **One `entity` keyword with traits** (2026-12-04). Rejected: `material` as a separate kind (too specific to factories, and ownership is already said by knowledge items); a carrier as a place (`Pallet holds …` made a pallet a place, which it is not: things are located *on* it). A pallet carrier is not modeled; the stack is the physical thing.
- **Signals are world messages, wired by area** (2026-12-04): a device or node emits; modules receive by declaring the signal (`within area` for their wiring). Identity enters only where a signal carries an entity, and that is a declared design statement (`PartIn` at the MLL). Rejected: a separate subscription keyword (`receives` already says what crosses the boundary); signals addressed to a module by the device (the world does not know the architecture); removing the world's position items when no module needs them (the world still owns the facts: `StoragePosition` stays, unused). Copies agree with a thing in a move at either end of it, because a sensorless belt is one place for a module; counting the whole ride as drift buried the real drifts.
- **Copies are declared, drift is measured** (2026-12-04): a module's copy of a world fact is a `mirrors` field; the run reports drift intervals and decisions made on drift. Warehouse keeps its stock on confirmation (when it sees a part in a slot) and clears an entry when it delivers, so a clean run has no drift; disturbances create it. Robots pick at locations, so a wrong copy sends a robot to the wrong place instead of the runtime moving the right part. Rejected: exempting things in motion from comparison (it hid Teleport's decision on drift).
- **Places and the map merged into nodes** (2026-12-04): `place` became `node`; node instances are declared only in the layout's map, which is the logical view of the floor; arms and gantries carry what they hold (`carries Entity at tool`) instead of having a `grip` place, which was never a node of the floor. Rejected: nodes owned by devices only (most nodes, slots, palletization zones, shield zones, are not part of a device); belt end nodes declared in the map with their own points (their points come from the belt's path, so they stay device nodes and the map refers to them).
- **The logical map is declared in the layout, and geometry checks it** (2026-12-04). Rejected: edges derived from reach (the map could then never disagree with the layout, and it is the plant's real topology, not a consequence of geometry); edges as standalone objects with devices assigned later. Devices do not own nodes; they serve edges. A rack is one node, not one node per slot (the slot choice is Warehouse's detail); the slot is still the location, and a slot's rack is said once, in the map (the `rack` field on `ShelfSlot` was removed). For the same reason the `Rack` device (an outline only the player read) and `Conveyor.next` (the hand-over the map now declares) were removed: geometry for drawing lives in the layout, and each fact is stated once. The runtime only records hops; the furniture model's constraints decide what a valid move is. With the map, the reach finding in CabinetShift is also a logical one: robot 2 has no edge to the upper infeed.
- **Lifecycles are checked, never performed.** Scenario steps write the status; the runtime only judges each write. Rejected: the runtime applying consequence transitions itself (that is module logic). Status flags (`started`, `complete`) were replaced by the lifecycle, and `FullSetBeforePalletizing` became the start guard.
- **Decisions are responsibilities, state changes are one possible effect.** A decision may only send or command (Machining choosing a lane writes nothing); a state change may be a consequence nobody decided (Active → Ready).
- **A cargo is a planned target set; the stack is a physical thing** (2026-12-04). A cargo (its target specs in stacking order, the sets it was composed from, its zone, stack and shield, its status) is created by Palletization's `composeCargo` decision and exists before anything is stacked. The `Stack` is in the world and is what it is, whatever was planned for it; `StackMatchesCargo` and the Outputting condition compare the two. Shipping knows stacks, not cargos (its messages carry the stack). Rejected: the cargo as the physical stack (a planning module would then create a physical thing and write its location), and the cargo declared in the initial state (its composition is a design decision). Found by the static checks on the way: without the sets it was composed from, Palletization had no knowledge of furniture sets but still asked the catalog for one.
- **No CargoService** (2026-12-04): as a separate module it would decide 2 of the cargo's transitions and relay the rest by message. The cargo and its lifecycle stay with Palletization.
- **Formatting is a tool, not a convention**: `pnpm format`, enforced by a test. The formatter shares the lexer and lays out expressions without a grammar (quantifier headers, `let … in`, `=>` / `or` / `and`, brackets).
- **Rewrite from scratch (2026-12-03).** The previous furniture pipeline, palletizer example, `core/sim.ts`, coherence analysis and player were removed; their uncommitted state is in git stash `pre-rewrite snapshot`. The palletizer deadlock example is to be ported to `.pulse`.

## Hidden assumptions (to challenge)
1. **One run is representative.** It is not; variations and seed sweeps are needed.
2. **Usage is what the scenario exercised.** Knowledge a scenario never needs looks unused.
3. **Sensing is instant and exact.** Machining, Palletization and Shipping still see positions instantly and with identity; only Warehouse is on signals. Signals are delivered at the instant of the event and never lost; the MLL's part data is always right.
4. **FIFO tie-break** for simultaneous events can hide races.
5. **Bounds are checked at transition instants** (see Semantics).
6. **Constraints over history stay open.** A constraint quantifying over past hops or actions (`MovesAlongEdges`, `DeckReach`) keeps a violation open until the end of the run: the bad move remains in the history. The start time is the meaningful part.
7. **Free variables in `when` range over located entities only.**
8. **Unknown names are symbols.** A typo in a symbol is not reported.
9. **Areas are flat lists**; a thing on a carrier (a part on a stack) is in whatever area the carrier is in.

## Holes in the furniture model
A cargo with parts of several sets (the sketch composes one set per cargo), how the empty stack base gets into a palletization zone (it is there from the start), zone preparation as a cargo state, shield handling after staging, chariot priorities when several zones call, rack slot counts and part fit, concurrent reservations, `release` onto a section that is not free, what the two central belts K4 and K3 carry and K3's direction (no scenario uses them yet), the second chariot V2, the split of work between the two warehouse robots, and measured belt, CNC and chariot timings.

## Open questions
- **Map, next step**: node capacities (today separate constraints per kind of node). Not yet justified by any run: routes as decisions (no scenario has moves competing for edges) and map knowledge per module (areas already cover position knowledge; only a decision that depends on topology would need it).
- Next: **stuck** detection (PartRemovedFromSlot's cargo, and a part waiting at a feed end nobody was told about, wait forever unreported); lost, late and out-of-order signals and messages as disturbances (a sensor that misses, a robot that reports done before it put down); moving the other modules onto signals where the design needs it.
- `Conveyor.release(m)` still names the thing it releases; a belt cannot know it. It should release whatever is at its end, like robots pick at locations (Teleport depends on it).
- Decision-level knowledge: should a decision declare the knowledge it uses, narrower than its module's?
- Is area the right grain for position knowledge, or should it follow what the scenarios actually use (see Usage)?
- Opt-in read delay and staleness.
- Seed sweeps and a summary across variations.
- Second example: the palletizer deadlock; later a balancing market with several participants.
