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

1. **Modules are defined from the outside, never implemented.** For each module, write down what it decides (in words), the part of the domain it knows, and the data it writes and reads. Decisions are *played* in scenarios, as stories of who tells whom what. If you find yourself writing an algorithm (slot picking, scheduling, matching), stop: write the example line with its values instead.
2. **Every decision is checked twice.** Constraints check whether the result is valid. The knowledge checks ask whether the module could have made that decision with what it knows.
3. **Constraints are checked, never enforced.** The runtime does not repair state. Devices do what they are told: a robot told to reach too far reaches too far, and a battery told to discharge until empty stops at zero.
4. **One owner per fact, as a heuristic.** The world owns physical facts, and modules own what they decide and remember. A module's own record of someone else's fact is a declared copy (`mirrors`), and the run measures its drift. A read outside declared knowledge is a question for the designer, not a verdict: a deliberate cross-check (a bedside safety check) may be right, and then the need should be declared.
5. **State assumptions and mark holes.** Do not invent domain policy silently. Write it in a comment as an assumption or a hole, and say it in your answer.
6. **Problems come from interactions.** Look for locally reasonable decisions, made on partial or stale knowledge and contending for shared resources, that add up to a broken constraint. That is what scenarios should provoke.

## Process

1. **Frame it.** Ask for, or propose, the system boundary, its modules and the constraints that matter: safety, resources, obligations with deadlines, quality. A real system has many modules; keep each at the level of what it decides and knows, never how it is built. Find out how the real system works before modeling it (who checks what, where, against which copy). Ask which decision the user is unsure about. That is the one to make executable first.
2. **Sketch the system file.** Entities, devices (only if something acts over time), what there is to know (`knowledge`: things, states, messages), modules with `knows`, `writes` and `reads`, constraints. Keep it small. A comment above each module says what it decides, in words.
3. **Write one clean scenario** where the design works, one rich case through every module, then **a few failures**: the same beginning (`extends`) and then one thing that goes wrong, to provoke exactly one finding.
4. **Run, read and revise.** Run every scenario. For each finding, decide whether it is a design flaw (revise the design, and tell in `history.md` what the run showed and what changed) or a scenario mistake (fix it). **Keep surprising findings visible**: do not tune them away.
5. **Report** what ran and what it showed, the design question each finding raises, and the assumptions and holes.

Start with the language reference: [references/language.md](references/language.md). For a sense of the grain, see the worked examples in [references/examples.md](references/examples.md). Before showing a model to anyone, check it against [references/mistakes.md](references/mistakes.md): a clean run does not mean the model is right.

## Running models

Models are run by the Pulse runtime, which lives in the Pulse repository. Find it in this order:
1. Inside the Pulse repo itself: `pnpm scenario <scenario file> [Name | --all] [--brief]`, `pnpm parse <scenario file>`, `pnpm format`.
2. Elsewhere, with a local checkout of the Pulse repo whose path is in `$PULSE_HOME` (or that the user names). Node ≥ 22.18 is needed, with no install step:
   ```sh
   node "$PULSE_HOME/scripts/parse-pulse.mjs"    path/to/scenarios/x.pulse         # static findings
   node "$PULSE_HOME/scripts/run-scenario.mjs"   path/to/scenarios/x.pulse --all --brief
   node "$PULSE_HOME/scripts/format-pulse.mjs"   path/to/*.pulse                   # format in place
   ```
3. If no runtime is available, still write the model, check it by hand against the rules above, and **say plainly that it was not run**. Do not present expected findings as results.

Always parse before running, and format after editing.

## Reading a run

Per scenario (`--brief` shortens the trace):
- **Trace**: messages, device actions, alerts and drifts in time order. The last event is the horizon (`end`).
- **Stories still waiting at the end**: a story waited for something a device never said. Ask who in the real system would notice.
- **Constraint violations**: `Constraint (kind) [key] start–end: detail`. An open end means it never recovered.
- **Outside declared knowledge**: a sender named or said something it was not told and does not look up, or a message does not fit the record. The message was still sent. Judge it: a missing `reads`, or knowledge in the wrong module.
- **Status changes that do not fit**: a message reached a thing in a state it does not move.
- **Drift**: a module's copy disagreed with the modelled world. **Wrong copies used** are where it actually mattered.
- **What each module has to know**, with the messages and data that make it so. A module that has to know everything, or a topic everybody has to know, is worth a look.
- **Data used by each module**: declared against used. "unused" means over-knowledge, or a scenario that does not exercise it.
- **Knowledge distribution**: for each thing, how many of its facts each module read or wrote.

## Pitfalls that cost time

- A device that emits messages is waited for: its line must have the values it really says. If a story is stuck, look in the trace for what the device said instead.
- Two stories waiting for the same words get them in the order the stories began.
- What a robot says when it puts something down is not that it is free. Wait for the message that says it is free before telling it the next thing.
- `after` starts a story when others are over. Do not type times you worked out from a run.
- A story's instances come into being with the next message. Declare one outside only if it is really there from the start.
- Copies are compared exactly. A copy of a continuously changing number drifts at every change, so read drift on numbers with that in mind.
- Deadlines (`now() >= t.due => …`) are judged at events. A miss shows at the next event, the horizon at the latest.
- `first time φ` returns a moment. Write `(first time φ).time`.

## When the language falls short

Model how the system really works first: how the people and systems in that industry actually behave, where checks happen, what crosses each interface. Never time or shape a scenario around a language limitation; a model bent that way produces findings about the language, not the system.

If the domain needs something Pulse cannot say (module roles with many instances, entity supertypes, waiting for whichever comes first, tolerances on copies), do not bend the model into something misleading. Model the smallest honest version, list the gap as a finding, and, if you are in the Pulse repo, add it to the generalization backlog in `docs/design.md`. Prefer general primitives over domain keywords, and add one only when an example needs it.
