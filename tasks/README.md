# Tasks

The plan of work: how it is written down, and the initiatives. Tasks outside an initiative are in [tasks.md](tasks.md).

## How work is written down

- **An initiative** is a large goal, in `initiatives/`, numbered in order: what Pulse should be able to say once it is reached, why, and its tasks. A group of tasks is not an initiative by itself.
- **A task** is one topic, by its meaning ("the world", "units and types"), not by the order the work was done in. Its heading has its status icon, its number and its name; under it, what it is, in a few lines with an example, **Why** (the problem that made it), and what is **open**. Tasks of an initiative are numbered inside it (`5.1`); others are numbered in `tasks.md`.
- **Steps** are the smaller pieces of a task, folded under it (`<details>`), one line each with its icon. They are for whoever does the work; a reader can skip them.
- **When it is updated**: a task's text at checkpoints (a release, a decision that changes what the task is), not after every design decision; those go to `docs/design.md`, with what was rejected. Its steps when they change. A done step is not rewritten: new work on the same thing is a new step. A dropped one stays, ❌, with the reason.
- **A spec** is the detail of a task: the use case, the proposal, the review, the decisions. It is linked from the task.
- **What gets written down**: what changes the language, needs the designer's decision, or takes more than one commit; and every problem discussed and not solved at once, as a task or a step, when it comes up. It is not started unless it blocks the work at hand. Small fixes need nothing.
- **A release** is a task of its own, and ends with the designer's review.
- When an initiative is done, it gets a short **Outcome** (what ran and passed, what was learned) and moves to `archive/`. Sprints 1 to 5 are there, as they were written.

**Status:** ⬜ todo · 🔨 doing · 👀 done, waiting for the designer's review · ✅ done (tests, type check and format pass, views looked at with `pnpm shot`) · ❓ a decision for the designer: no further without an answer · 💤 waits for something · ❌ dropped, with the reason · ➡️ moved, with where to.

## Initiatives

| | Initiative | |
|---|---|---|
| [05](initiatives/05-the-real-world-and-the-system.md) | The real world and the system: devices, the world, the furniture line | 🔨 |
| [06](initiatives/06-language-expressivity.md) | Language expressivity: units and types, a module per key, `new or change` | 🔨 |
| [07](initiatives/07-organising-a-model.md) | Organising a model: where knowledge, modules, devices, people and entities go, and a guideline | 🔨 |

[Tasks outside an initiative](tasks.md): the release 0.6.0, two stories at one moment, the example models, the views, the skill, reviewing the old decisions, a list that is out of date.

Ideas that are not planned: [docs/ideas.md](../docs/ideas.md).
