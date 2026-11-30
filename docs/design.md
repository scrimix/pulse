# Pulse design notes

## Furniture line source

[The furniture line definition](../src/models/furniture-line.pulse) describes the route from MLL through the four racks, CNC, the four palletizing zones, and chariot output. It includes part identity and structured matching, physical state, candidate system modules, their messages, and constraints. The design notes below record assumptions and open questions.

### Parser and syntax

Run `pnpm parse src/models/furniture-line.pulse` to get the parsed source tree. The first grammar accepts a named `system` containing named declarations such as `entity Part`, `world PhysicalLine`, `module Warehouse`, `device ConveyorSection`, and `constraint NoPartOverlap`. Declarations contain entries such as `state location: PartLocation;` and `owns: Part, Package;`. Entry values can be names, dotted references, strings, or numbers. The parser reports syntax errors with a file, line, and column.

The parser builds a source tree. Rules expressed as prose remain design text. The furniture scenario runner checks scripted message interfaces and uses the TypeScript runtime to record physical effects. General reference validation and executable rules remain open.

### Scenario scripts and clock

The [scenario file](../src/models/furniture-line.scenario.pulse) references the system definition and the [JSON seed](../src/models/furniture-line.seed.json). Run `pnpm scenario src/models/furniture-line.scenario.pulse FurnitureLineShift` to see gantry loading, rail movement, the MLL robot handoff, storage, CNC, packing, and shipment on one clock.

```text
on mll -> PartArrived(part: $part) -> Warehouse
  after 30ms: Warehouse -> FeedWarehouse(part: $part, section: rackFeed) -> WarehouseRobot1;
```

`on` reacts to every matching delivery. `$pkg` binds that message's package ID and passes it to the response. The response delay is relative to the triggering delivery, which remains its cause in the trace. `at` is available for timed external inputs. `run until` caps the virtual clock. The simulator orders equal-time events by scheduling order. A seeded batch shuffles a named list of parts and supplies arrivals at the scripted interval.

Each seed device ID uses the declared interface for its device kind. A warehouse robot takes a part from MLL, holds it during transfer, and places it on `rackFeed`. The warehouse conveyor reports when the part reaches its end. Both warehouse robots can store in the shared racks. At palletization, a machined part rides `central` to its pickup point. The palletizing robot takes it from the conveyor, holds it while placing, and reports when it is on the pallet. `PhysicalLine` owns the physical state.

Four stacks supply shields. The scenario exercises one gantry, which takes a shield from a stack and places it on the chariot at `shieldPickup`. `EnableChariot` sets the rail drive running until the chariot reaches a named stop on its rail. The deck is enabled separately while the chariot is stopped at zone 1, sliding the shield into that zone. In this example the same chariot waits there for `PalletReady`. Zone 1 is a stationary pallet position next to the dock. The chariot's own deck pulls in the finished pallet while stopped, then carries it on the rail to the output stop.

The warehouse robot carries a blank from its shelf to the infeed of the selected CNC lane. The lane moves it to the work point. `Mill` changes the recorded machining result while the part stays at that point. The outfeed moves the milled part along the remaining lane path to the junction with `central`, where the next conveyor takes it at a matching entry point.

`NoMaterialTeleport` checks each recorded material location write. It checks motion endpoints within one belt, adjacency and coincident ports between belts, recorded robot or gantry carries, and the chariot deck's reach at a stopped dock. `RobotReach` checks the distance from the robot base to both the actual pickup and the intended placement. The fixtures use circular reach envelopes and schematic positions. The checks record violations against the event and preserve the attempted transfer in the trace.

`on all` waits for one delivery of each listed message, in any order, and fires once. The scenario uses three `PartAllocated` messages to begin the cabinet pallet. The seed assigns the actual part IDs to the set instance. The scenario chooses slots, allocations, milling jobs, and packing actions explicitly. The world records their effects, and constraints check that every assigned part was stored before the start, that the actual cuts and packing sequence match, and that conveyor and shelf occupancy stay valid. The controller search, reservation and scheduling algorithms remain open.

The start also waits for `ShieldArrived` at the assigned palletizing zone. `ShieldBeforeParts` checks that the shield was staged before the first assigned furniture part arrived from MLL. How the shield is handled after staging is open.

The CLI renders a violation as `PulseRuntime -> SystemError(...) -> Trace` immediately after the event that revealed it. This diagnostic appears in the trace output and does not enter the system's message queue. Regression assertions are in the Vitest suite.

`pnpm dev` opens the furniture shift replay with **System Layout** and **World Layout** side by side. System Layout displays the system modules and animates messages between them. World Layout draws the physical equipment and projects recorded package and part locations onto the floor plan. Both share one clock and a message trace below the layouts. The trace also includes device messages. Selecting a delivery shows its payload, cause, and recorded writes. Exact robot paths and factory geometry are outside this sketch's detail.

### Knowledge boundaries

A boundary names a fact or decision, its authority, the modules that need it, and how they obtain it. The physical world is authoritative for actual part and package locations and CNC results. The `RequiredSet` boundary declares protected payload types and gives `SetCatalog` and `Palletization` visibility. The checker follows fields of declared compound types and rejects a module's `receives` entry if it would expose a protected type. A scenario capture retains the declared payload type when forwarded.

`SetCatalog` shares the set identity, required blank, and milling layout with `Palletization` through `ComponentSpec`. `Palletization` decides the set instance and packing order and sends `Warehouse` a `NeedComponent` message with a request ID and `BlankKey`. Both warehouse robots report stored part IDs and slots to one `Warehouse` module. Warehouse is the proposed authority for allocations across the shared racks. It returns the request ID and the allocated part ID to `Palletization`. The scenario scripts those allocations. It leaves the live inventory interface and how concurrent requests are reserved open.

`Machining` receives a part ID and the required milling layout. `Palletization` learns that the part has physically reached central pickup from the recorded `PartAtPickup` report. The boundary checks declared message types. The runtime records actual reads, writes, and deliveries for coherence analysis.

### Furniture line design notes

The factory has four robots. The current scenario assigns two to the shared warehouse and two to palletizing, with one palletizing robot per pair of zones. The split and exact reach are sketch assumptions.

- The floor plan follows the supplied layout's cyan rack storage, MLL above it, two yellow CNC lines, and two orange palletizing areas. It shows a single straight chariot rail through the three stops exercised by this scenario. The exact rail geometry and gantry count and reach are open.
- Rack slot counts, part fit, robot reach, and how the two warehouse robots divide their work are open.
- The behavior of `Move` into a disabled receiving section is open.
- Identical blank keys might be interchangeable. The model still needs a way to associate parts with a specific set instance where that matters.
- The seed has an example cabinet set and a small arrival batch. Production arrival mixes, rates, batch patterns, and catalog data are open. Chariot priorities when several zones call for pickup are open.

## What Pulse is
A system design language used as a **process**: sketch a system the way you would on a whiteboard, then make the parts you are unsure about executable. Running the sketch gives bottom-up feedback. Constraints break, decisions turn out to rest on stale or duplicated knowledge, and work deadlocks. You revise the sketch and run it again. The sketch history (step 1, step 2, …) records what each run taught you and what changed.

The goal is a **correct and coherent** design: every constraint holds under realistic scenarios, every piece of knowledge has one owner, and modules depend on each other only through what they are told.

## Core complexity
Architectural problems come from **interactions**, not from any single module. A design is wrong when locally reasonable decisions, made on partial or shared knowledge over time and contending for shared resources, add up to a global state that breaks a constraint. In the palletizer, each robot controller is correct on its own, but the two together deadlock.

So Pulse has to do four things, in order of difficulty:
1. **Attribute.** Trace a violation back to the knowledge and decision split that caused it, not just to the event that triggered it. This is the hardest part and the most valuable one.
2. **Measure coherence.** Show who actually reads and writes which state, find duplicated knowledge and missing owners, and connect those findings to the violations they cause.
3. **Execute deterministically**, with time, durations, contention, and messages that really change what the receiver does.
4. **Stay cheap.** Mixed fidelity: a part can be a box with bullets, a stub, a rough rule or detailed logic. Modeling must stay cheaper than building. When the world is complex (markets, physics), modeling it can cost more than the system itself.

Note on scale: sometimes the world is complex (a balancing market with many participants), sometimes the system is (sequencing parts across tracks), and sometimes the state is complex while the architecture is simple. Pulse treats world and system with the same primitives. A module boundary marks what is being designed.

## Primitives (current, in TypeScript)
- **Entity**: domain thing with state; exactly one owning module.
- **Module**: architectural boundary that holds logic. A module marked `world` models the environment (physics, market, other actors). All other modules are the system being designed.
- **Logic**: `see` / `set` state, `after` / `every` timers, `send` / `on` messages. Every read and write is recorded.
- **Constraint**: a check over state. Kinds: physical, resource, obligation (deadline or progress), quality. **Checked after every event, never enforced.** If the system lets one break, that is the design's fault.
- **Assumption**: stated per model, either `assumed` or `hole` (deliberately undecided; the simulation does something minimal and says so).
- **View**: a separate projection of recorded state (spatial, architecture graph). Never part of the model.

## Runtime semantics
- Virtual time. Events are ordered by (time, scheduling order), so simultaneous events run first-scheduled-first.
- A periodic timer's ticks are caused by the event that started the timer, which keeps causal chains short.
- Each read records which event last wrote the field. That gives state-level causality on top of the scheduling-level causality.
- A run is fully reproducible from (model, seed, horizon).
- The player only replays a finished run. The runtime does not know the player exists.

## Hidden assumptions in Pulse itself (to challenge)
1. **One run is representative.** It isn't: palletizer step 2 is clean on seed 7 and overflows on seed 3. Findings need seed sweeps and stress scenarios.
2. **Coherence is what the run exercised.** Code paths a scenario never reaches are invisible to the analysis.
3. **Sensing is instant and exact.** This is the digital-twin default. It hides staleness, which is often what breaks real systems. Reads need an opt-in delay or sampling rate.
4. **FIFO tie-break.** A fixed order for simultaneous events can hide races that a real system would hit. Exploring permutations is not implemented.
5. **Constraints are checked only at event boundaries.** Continuous behavior (a robot passing through a zone, a battery's state of charge drifting) is approximated: a move occupies its origin and destination zones for its whole duration.
6. **Modules never fail.** No crash, restart, partial failure or lost message yet.
7. **Ownership is per entity.** Real ownership may be per field (a robot's command vs. its position). The palletizer works around this by letting the world execute commands.
8. **The duplicated-knowledge heuristic is crude.** "Two modules read the same world facts" can be legitimate (both need to sense), and duplicated *derived* knowledge stays invisible.
9. **Logic is ordinary TypeScript.** That is cheap to start with, but it pushes sketches toward full-fidelity code. The right sketch syntax is still open.

## Decisions
- **Build the parser upfront.** The furniture line is the first `.pulse` source model. The prototype TypeScript runtime preceded this work.
- **Constraints are reported, never repaired.** The physical world does what it is told. The palletizer's `cell` happily drives two robots into the overlap.
- **Modules command the world through messages.** System modules don't write world state directly, which keeps decision ownership measurable.
- **Coherence is measured from recorded access**, not from declared read/write lists, so the analysis can't drift from the code.
- **A sketch history replaces "competing architectures".** Steps are revisions with a rationale, not alternatives to pick from.

## Palletizer example

- [`world.ts`](../src/models/palletizer/world.ts) defines the tracks, robot and pallet state, physical responses to pick and place commands, and the constraints. The cell reports the part moved, an empty operation, or a rejected command.
- [`system.ts`](../src/models/palletizer/system.ts) defines both control designs and the state they own. [`palletizer.ts`](../src/models/palletizer.ts) pairs each design with the same world and records the rationale for the revision. The player shows these definitions before the replay. Composition uses the existing TypeScript model primitives. A language-level split remains open.
- The floor plan uses the world's pickup and pallet coordinates and the recorded robot bases. Queued parts sit at schematic FIFO positions along the conveyors. Robot occupancy comes from recorded zone state. The player draws arm joints schematically and interpolates the gripper along the recorded motion segment.
- The full factory sketch in [`factoryLayout.ts`](../src/models/factoryLayout.ts) lays out the shared warehouse, central conveyor, and palletizing zones. Robot IDs and roles come from the furniture-line seed. The earlier two-robot experiment is still available under its own heading.
- The progress clock starts when a track first has a queued part, resets on placement, and clears when all track queues are empty. The cell schedules a check at 60 seconds so the result does not depend on controller polling or the next arrival. Events at the deadline follow the runtime's FIFO order.
- **Step 1. Independent controllers.** Both controllers decide from the pallet and reachable tracks. At seed 7 they enter the overlap together and stall after both prefetch a `B` while the pallet needs an `A`. Buffers overflow, and coherence points to shared decision inputs.
- **Step 2. Sequencer.** One module assigns slots, reserves the overlap, and advances the plan from confirmed results. It records unexpected results and stops dispatching. Recovery remains a hole. Across seeds 1–8, tests found zero overlap, progress, or pattern violations and zero coherence findings. Track 2 still overflows at seed 3, and full-buffer behavior remains a hole.

## Open questions
- Sketch syntax for logic and how much of it stays TypeScript.
- How stubs (canned or replayed inputs) and mixed fidelity look in practice.
- Opt-in read delay and staleness for sensing.
- Seed sweeps and summary statistics in the player.
- Second example: balancing market with several participants, imbalance and activations, plus delivery obligations.
