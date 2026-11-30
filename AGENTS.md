# Pulse — agent instructions

## Purpose
Pulse is a system design language used as a process: sketch a system like on a whiteboard, make the uncertain parts executable, run it, and let the results (broken constraints, stale or duplicated knowledge, deadlocks) tell you where the architecture is wrong. Then revise the sketch and run it again. The aim is a correct and coherent design: constraints hold, each piece of knowledge has one owner, and nothing is duplicated across modules. It is not a production framework or a documentation generator. It moves toward a digital twin only where the world's complexity matters.

Design notes, core complexity and known hidden assumptions: `docs/design.md`. Keep that file in sync with the code.

## Concepts
- **Entity**: a domain thing with state, with exactly one owning module.
- **Module**: an architectural boundary ("div") that holds logic. `world` modules model the environment (physics, market, other actors). The rest is the system being designed. Both use the same primitives, and detail goes wherever the complexity is.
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
- `src/core`: runtime (`sim.ts`) and coherence analysis.
- `src/models`: example models (palletizer).
- `src/player`: browser player (Vite, plain TS and SVG).
- `test`: vitest.

`pnpm dev` runs the player, `pnpm test` runs the tests, `pnpm check` runs the type check.

## Agent workflow
- Work in small vertical slices. Read existing code before adding abstractions.
- State assumptions and unresolved semantic choices, and ask before consequential architectural commitments.
- Test determinism, event ordering, information and ownership recording, constraint failures, and both clean and failing scenarios.
- Report what actually ran and passed. Keep surprising findings visible instead of tuning them away.
- Record significant decisions and rejected alternatives briefly in `docs/design.md`.
