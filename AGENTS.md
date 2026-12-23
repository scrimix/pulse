# Pulse — agent instructions

## Purpose
Pulse is a design canvas for systems, where system design happens: maximum semantic expression with minimum technical detail (no databases, protocols, languages or formats). It is for brainstorming: sketch a system like on a whiteboard, make the uncertain parts executable, play it, look at it together and ask whether it would really happen like that. The session finds the design problems; the run is the canvas, and what it reports (broken constraints, stale or duplicated knowledge, deadlocks) is where to start asking. Then revise the sketch and play it again. A run cannot prove the design right or find what nobody knows was left out. Production is the final test. It is not a production framework or a documentation generator. It moves toward a digital twin only where the world's complexity matters.

Why it exists: software development turns vague wishes into precise code, and on the way many people (clients, domain experts, project managers, developers, customers) make the decisions about business logic and design. Precise requirements cannot be written up front: once they leave no questions open, they are the code. With LLMs the process is the same but the level of detail changes: people describe more, and the LLM makes decisions silently. Pulse is a language for that level, a new abstraction level between the wish and the code, where the important decisions are written down and discussed, and where the architecture is improved by iterating: change the modules, knowledge and messages, and play it again. It is not a complete specification, and it does not check code against a model yet (an open language design problem).

The LLM amplifies the design process; the human designer decides domain policy, constraints and fixes. Offer them as options.

Design notes, core complexity and known hidden assumptions: `docs/design.md`. Keep that file in sync with the code.

## Concepts
- **Entity**: a domain thing with identity and state, physical or not. `located` entities have a location and move; `carries` lets others be located on it (a carrier is not a node). Whoever makes a thing owns it, and only the owner changes it; others hold a copy of it or its `id`. Knowledge distribution and asymmetry are a heuristic for architectural thinking, and what falls outside declared knowledge is a problem to judge, not an error.
- **Data flow**: the messages that modules, people and devices send each other, in order, with the copies they carry. A module does not look into another's data: it asks, or is sent a copy. It defines the system, and is written in the scenarios. A **story** is one continuous piece of behaviour; larger behaviour is several stories joined by what starts them (a moment, the end of others, a message from a device). A **scene** is lines that several stories share, written once and played by name (`play PrepareOrder(…)`).
- **Data formation**: how things come to be and change: who makes or changes a thing, out of what, and because of which message (`new`, `change`, `from`, calculated fields). It brings up questions of ontology (what is it, is it still the same one, the thing or only which one) and of consistency over time (whose value of which moment; use after change, drift).
- **Knowledge organization**: how the understanding of the domain is divided into areas of competence (`knowledge` blocks), and which rests on which (`knows` in a block). It often matches the modules: the module does the work, the knowledge is what has to be understood to do it or to deal with whoever does. What a block uses without saying so is a problem to judge.
- **Module**: an architectural boundary, defined from the outside: what it takes care of (in words; often a decision, but not always), what it knows (a part of the domain: types, states, messages, rules), and the data it writes. It can list the messages it receives and sends (optional, checked against the scenarios); the data flow is in the scenarios' stories. Its decisions are played by scenarios, never implemented. The world (located entities, places, and devices with timed actions) models the environment; modules are the system being designed. Detail goes wherever the complexity is.
- **What devices say**: a device or node emits a message (a sensor, a device finishing an action), and the story line that has it waits until it comes; if it never comes, the run reports the story as stuck. Devices speak of places, not identity, unless identity really comes with the thing. A module that sees only what devices say keeps its own copy of the world (`replica of`), and the run measures its drift.
- **Map**: the layout's logical view. The system declares node kinds; the map declares every node, groups of nodes (a rack), and edges saying which device moves things between which nodes. It is for reading: whether a move is physically possible is a simulator's question, not the design's.
- **Constraint**: central to the system. Kinds: physical, resource, obligation, quality. **The simulation checks constraints and never enforces them.** The system's logic must prevent violations. The runtime never repairs state.
- **Error, problem, known issue**: an error means the model is wrong as written (an unknown name, a wrong type); fix it first. A problem is what the checks or a run show the design doing wrong, for the designer to judge. A known issue (`issue`) is a problem the model declares, mostly in a model of a system as it runs today: what it covers is silenced and reported as silenced, and an issue that silences nothing is reported. Report messages say who did what to whose thing, in plain words.
- **Assumption / open question**: every model states its assumptions explicitly and marks undecided behavior as an open question. Do not silently invent domain policy. The world in a model is the modelled world: the designer's assumptions, not reality.
- **View**: a separate projection of recorded state. Visuals should look good (animated icons, motion, message flow) but show only real state, messages and violations.
- **Sketch history**: a model evolves in steps, each with a rationale (what the last run taught us, what changed), told in its `history.md`. Only the current sketch is kept as files.

## Working principles
- The goal is a design the designer understands, not a design in files. Work in pieces small enough to be read in full, and build on them only after the designer has gone through them.
- Start a model with one or two realistic, common scenarios, with what usually goes wrong inside them. Extend it with more, also edge cases, after those are reviewed and corrected; until then, list the rest in its `history.md` as not modelled yet. The top of a system file says what the system is.
- Optimize for low modeling effort and mixed fidelity: a box with bullets, then a stub, then a rough rule, then detailed logic.
- Messages must causally affect receivers. Model message hops and delays only where they change outcomes.
- Measure coherence (who reads and writes what) from actual runs; do not rely on declarations.
- Deterministic and reproducible runs: (model, scenario) gives the same trace.
- The runtime is independent of the player. No domain behavior in the UI.
- Prefer general primitives over domain-specific keywords, and add one only when an example needs it. Models are `.pulse` files.

## Layout
- `src/language`: lexer, parser, loops and scenes (`for`, `play`: both put in place while parsing), scenes as they read where they are played (`scenes.ts`), times and intervals (`clock.ts`), formatter for `.pulse` files, and the colours of the player and VS Code (`colours.ts`).
- `src/core`: model building and static checks (`model.ts`), things known by a key (`keys.ts`), units (`units.ts`), runtime with constraint and knowledge checks (`runtime.ts`), reports (`report.ts`).
- `src/models/furniture`: the furniture line (system, layout, scenarios; devices on a floor).
- `src/models/shop`: the online shop, told in stories (common situations; `history.md` tells the earlier sketches; `test/models/shop-cases` is an older copy, for the tests of the language). `src/models/energy`: a battery and a solar park that trade through one shared grid connection (a trader and a dispatcher; positions, schedules, calls and deliveries for periods of 15 minutes, continuous quantities, devices). `src/models/reserve`: batteries at several sites kept ready as reserve for the grid balancer (a monitor for each site, telemetry by the minute). `src/models/healthcare`: prescriptions and sick leave as they work in Estonia; its `history.md` keeps the LLM's wrong versions and the corrections. `src/models/arm-cell`: one robot arm that a warehouse tells to pick and place, where a device's states (`in Picking { … }`, `Arm1 does Picking`) are tried; `src/models/site-battery`: one battery at a factory, the same way, that goes Empty by itself and follows the grid's frequency (`until … { … }`, actions called from states). All are told in stories.
- `plugins/pulse`: the Pulse modeling skill, installable in other projects (see its README).
- `README.md`: for people and agents who do not know Pulse: how to read a model and a run.
- `src/player`: browser player (plain TS and SVG, served by `scripts/play.mjs` without a build): any folder of models; views: data flow diagram, floor (models with geometry), state, code (the model's files), and the trace. Its "What is this?" (`help.ts`) has short pages: what Pulse is, design guidelines, examples (a test runs them; when one is corrected, its "How this example changed" says what was wrong), data flow, data formation, knowledge organization, the language, the runtime. Keep them short, and in step with `README.md`.
- `test`: vitest.
- `tasks`: the plan of work. `tasks/README.md` says how it is written down and lists the initiatives (`tasks/initiatives/`); `tasks/tasks.md` has the tasks outside them.
- `research`: research reports, each with its notes in `research/notes/<title>/`.
- `editors/vscode-pulse`: VS Code highlighting, formatting and going to a definition (`src/language/definitions.ts`).

`pnpm dev` runs the player (`node scripts/play.mjs <folder>` for models elsewhere), `pnpm test` runs the tests, `pnpm check` runs the type check, `pnpm scenario <scenario file> [Name | --all]` prints a run. `pnpm format` formats `.pulse` files. `pnpm shot [--model …] [--scenario …] [--view dataflow|floor|state|code] [--time t] [--out f.png]` screenshots the player (Chromium is installed by the dev container build); look at a view after changing it. Run it after editing them, since the tests fail on unformatted models.

## Agent workflow
- Work in small vertical slices. Read existing code before adding abstractions.
- State assumptions and unresolved semantic choices, and ask before consequential architectural commitments.
- Test determinism, event ordering, information and ownership recording, constraint failures, and both clean and failing scenarios.
- Report what actually ran and passed. Keep surprising problems visible instead of tuning them away.
- Record significant decisions and rejected alternatives briefly in `docs/design.md`.
