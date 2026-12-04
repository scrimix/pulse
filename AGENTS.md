# Pulse — agent instructions

## Purpose
Pulse is a system design language used as a process: sketch a system like on a whiteboard, make the uncertain parts executable, run it, and let the results (broken constraints, stale or duplicated knowledge, deadlocks) tell you where the architecture is wrong. Then revise the sketch and run it again. The aim is a correct and coherent design: constraints hold, each piece of knowledge has one owner, and nothing is duplicated across modules. It is not a production framework or a documentation generator. It moves toward a digital twin only where the world's complexity matters.

Design notes, core complexity and known hidden assumptions: `docs/design.md`. Keep that file in sync with the code.

## Concepts
- **Entity**: a domain thing with identity and state, physical or not. `located` entities have a location and move; `carries` lets others be located on it (a carrier is not a node). Each fact (an entity's field) has exactly one owner: the world or one module.
- **Module**: an architectural boundary, defined from the outside: what it decides (in words), the knowledge it owns and needs, its messages and commands. Its decisions are played by scenarios, never implemented. The world (located entities, places, and devices with timed actions) models the environment; modules are the system being designed. Detail goes wherever the complexity is.
- **Signal**: a message the world sends (a sensor, a device finishing an action), received by the modules wired to it. Signals carry devices and nodes, not identity, unless identity really comes with the thing. A module that sees only signals keeps its own copy of the world (`mirrors`), and the run measures its drift.
- **Map**: the layout's logical view. The system declares node kinds; the map declares every node, groups of nodes (a rack), and edges saying which device moves things between which nodes. Geometry checks the map; the map checks moves.
- **Constraint**: central to the system. Kinds: physical, resource, obligation, quality. **The simulation checks constraints and never enforces them.** The system's logic must prevent violations. The runtime never repairs state.
- **Assumption / hole**: every model states its assumptions explicitly and marks undecided behavior as a hole. Do not silently invent domain policy.
- **View**: a separate projection of recorded state. Visuals should look good (animated icons, motion, message flow) but show only real state, messages and violations.
- **Sketch history**: a model evolves in steps, each with a rationale (what the last run taught us, what changed).

## Working principles
- Optimize for low modeling effort and mixed fidelity: a box with bullets, then a stub, then a rough rule, then detailed logic.
- Messages must causally affect receivers. Model message hops and delays only where they change outcomes.
- Measure coherence (who reads and writes what) from actual runs; do not rely on declarations.
- Deterministic and reproducible runs: (model, seed, horizon) gives the same trace.
- The runtime is independent of the player. No domain behavior in the UI.
- Prefer general primitives over domain-specific keywords. Syntax is deferred: models are TypeScript until examples justify a `.pulse` syntax.

## Layout
- `src/language`: lexer, parser, formatter for `.pulse` files.
- `src/core`: model building and static checks (`model.ts`), runtime with constraint and knowledge checks (`runtime.ts`), reports (`report.ts`).
- `src/models/furniture`: the furniture line (system, layout, scenarios).
- `src/player`: browser player (Vite, plain TS and SVG).
- `test`: vitest.
- `editors/vscode-pulse`: VS Code highlighting and formatting.

`pnpm dev` runs the player, `pnpm test` runs the tests, `pnpm check` runs the type check, `pnpm scenario <scenario file> [Name | --all]` prints a run. `pnpm format` formats `.pulse` files. Run it after editing them, since the tests fail on unformatted models.

## Agent workflow
- Work in small vertical slices. Read existing code before adding abstractions.
- State assumptions and unresolved semantic choices, and ask before consequential architectural commitments.
- Test determinism, event ordering, information and ownership recording, constraint failures, and both clean and failing scenarios.
- Report what actually ran and passed. Keep surprising findings visible instead of tuning them away.
- Record significant decisions and rejected alternatives briefly in `docs/design.md`.
