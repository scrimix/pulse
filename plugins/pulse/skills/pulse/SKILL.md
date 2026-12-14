---
name: pulse
description: Sketch a system's architecture as an executable Pulse model (.pulse files), run it, and let broken constraints, reads outside declared knowledge, drifting copies and stalls show where the design contradicts itself. Use when the user wants to design, review or stress-test the architecture of any system with several parts that decide on partial knowledge (services, departments, controllers, market participants, machines), asks who should own a piece of data or a decision, wants to find duplicated or stale knowledge, races, deadlocks or missed obligations before building, or works with .pulse files.
---

# Pulse: design a system by running a sketch of it

Pulse is a system design language used as a **process**: maximum semantic expression, minimum technical detail (no databases, protocols, languages or formats). Sketch the system the way you would on a whiteboard, make the uncertain parts executable, run it, and read what breaks. Revise the sketch and run it again. What a run gives you:
- constraints that break under the scenarios the designer chose;
- how knowledge is spread over modules, and reads or writes outside what each module declared (a heuristic to judge: a missing need, or knowledge in the wrong place);
- copies that drift from the modelled world, and decisions made on them.

**What it cannot give you.** A run examines the designer's current understanding. It cannot prove the design correct or find what nobody knows was left out; a consistent model can still be wrong, and the "world" in a model is the designer's assumption. Say so when you report. Production is the final test.

**The designer decides.** You draft, run, report and propose alternatives. Domain policy (how the real system works), constraints and fixes are the designer's choices: when the domain is not clear, ask or offer options with their trade-offs, and say which ones you assumed.

It is not a framework, a simulator of the whole world, or a documentation generator. Detail goes only where the complexity is.

## The rules that make it work

1. **Modules are defined from the outside, never implemented.** For each module, write down what it decides (in words), the knowledge it writes and reads, the messages it sends and receives, and the devices it may command. Decisions are *played* by example steps in scenarios. If you find yourself writing an algorithm (slot picking, scheduling, matching), stop: write the example decision instead.
2. **Every decision is checked twice.** Constraints check whether the result is valid. The knowledge checks ask whether the module could have made that decision with what it knows.
3. **Constraints are checked, never enforced.** The runtime does not repair state. Devices do what they are told: a robot told to reach too far reaches too far, and a battery told to discharge until empty stops at zero.
4. **One owner per fact, as a heuristic.** The world owns physical facts, and modules own what they decide and remember. A module's own record of someone else's fact is a declared copy (`mirrors`), and the run measures its drift. A read outside declared knowledge is a question for the designer, not a verdict: a deliberate cross-check (a bedside safety check) may be right, and then the need should be declared.
5. **State assumptions and mark holes.** Do not invent domain policy silently. Write it in a comment as an assumption or a hole, and say it in your answer.
6. **Problems come from interactions.** Look for locally reasonable decisions, made on partial or stale knowledge and contending for shared resources, that add up to a broken constraint. That is what scenarios should provoke.

## Process

1. **Frame it.** Ask for, or propose, the system boundary, its modules and the constraints that matter: safety, resources, obligations with deadlines, quality. A real system has many modules; keep each at the level of what it decides and knows, never how it is built. Find out how the real system works before modeling it (who checks what, where, against which copy). Ask which decision the user is unsure about. That is the one to make executable first.
2. **Sketch the system file.** Entities, devices (only if something acts over time), knowledge items with owners, modules, messages and signals, constraints. Keep it small. A comment above each module says what it decides, in words.
3. **Write one clean scenario** where the design works, then **variations** that each change one or two decisions (`extends` / `without`) or add a disturbance (`world:`), to provoke exactly one finding.
4. **Run, read and revise.** Run every scenario. For each finding, decide whether it is a design flaw (keep the scenario as evidence and revise the design in a "sketch 2" variation or a system change) or a scenario mistake (fix it). **Keep surprising findings visible**: do not tune them away.
5. **Report** what ran and what it showed, the design question each finding raises, and the assumptions and holes.

Start with the language reference: [references/language.md](references/language.md). For a sense of the grain, see the worked examples in [references/examples.md](references/examples.md). Before showing a model to anyone, check it against [references/mistakes.md](references/mistakes.md): a clean run does not mean the model is right.

## Running models

Models are run by the Pulse runtime, which lives in the Pulse repository. Find it in this order:
1. Inside the Pulse repo itself: `pnpm scenario <file.scenario.pulse> [Name | --all] [--brief]`, `pnpm parse <file.scenario.pulse>`, `pnpm format`.
2. Elsewhere, with a local checkout of the Pulse repo whose path is in `$PULSE_HOME` (or that the user names). Node ≥ 22.18 is needed, with no install step:
   ```sh
   node "$PULSE_HOME/scripts/parse-pulse.mjs"    path/to/x.scenario.pulse          # static findings
   node "$PULSE_HOME/scripts/run-scenario.mjs"   path/to/x.scenario.pulse --all --brief
   node "$PULSE_HOME/scripts/format-pulse.mjs"   path/to/*.pulse                   # format in place
   ```
3. If no runtime is available, still write the model, check it by hand against the rules above, and **say plainly that it was not run**. Do not present expected findings as results.

Always parse before running, and format after editing.

## Reading a run

`--brief` prints, per scenario:
- **Trace**: decisions, alerts (`!!`) and drifts (`~~`) in time order. The last event is the horizon (`end`).
- **Constraint violations**: `Constraint (kind) [key] start–end: detail`. An open end (`–end`) means it never recovered.
- **Outside declared knowledge**: a step read, named, sent, commanded or wrote something its module did not declare. The decision still executed. Judge it: a missing `reads`, or knowledge in the wrong module.
- **Knowledge distribution**: for each concept, the facts each module read or wrote. A concept every module touches, or a module that touches everything, is worth a look.
- **Status changes that do not fit**: a write to a `status` that is not a declared transition, or that was made by the wrong decision.
- **Drift**: a module's copy disagreed with the world (or with the owner's record). **Decisions made on drift** are where a stale copy actually mattered.
- **Decisions**: how often each declared decision was played. "never" is a hint that the scenario or the boundary is wrong.
- **Knowledge used**: declared versus actually read. "unused" means over-knowledge, or a scenario that does not exercise it (only reads count, not writes). **Shared knowledge** lists items needed by several modules.

## Pitfalls that cost time

- `create Kind Name { … }` needs a unique name. In a rule that fires many times, leave it out (`create Kind { … }`) and the run names the records `Kind1`, `Kind2`, ….
- `on M(…) when c after d` judges `c` when the decision is made, `d` after the message. If `c` no longer holds then, nothing happens. `when c after d` fires `d` after `c` becomes true, without checking again.
- A `when` step fires each time its condition *becomes* true. Granting "on any clearance" fires on every clearance, so match the specific case or keep a queue in the module's own state.
- `$x` in a `when` condition ranges over **located** entities, unless the condition gives it a kind: `when $o is Order and $o.status == Verified`.
- Copies are compared exactly. A copy of a continuously changing number drifts at every change, so read drift on numbers with that in mind.
- Deadlines (`now() >= t.due => …`) are judged at events. A miss shows at the next event, the horizon at the latest.
- `first time φ` returns a moment. Write `(first time φ).time`.
- Message fields carry references. A receiver reading a field of the referenced entity still needs knowledge of it.

## When the language falls short

Model how the system really works first: how the people and systems in that industry actually behave, where checks happen, what crosses each interface. Never time or shape a scenario around a language limitation; a model bent that way produces findings about the language, not the system.

If the domain needs something Pulse cannot say (module roles with many instances, entity supertypes, periodic inputs, tolerances on copies), do not bend the model into something misleading. Model the smallest honest version, list the gap as a finding, and, if you are in the Pulse repo, add it to the generalization backlog in `docs/design.md`. Prefer general primitives over domain keywords, and add one only when an example needs it.
