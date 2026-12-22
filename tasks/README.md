# Tasks

The plan of work, in sprints. One file per sprint (`sprint-NN-<topic>.md`), plus `backlog.md` for work not yet scheduled.

Each task has an id (`S1.2` = sprint 1, task 2), a status, and what it covers:

- **todo**: not started.
- **doing**: in progress.
- **done**: finished and verified: tests, type check and format pass, and views were looked at with `pnpm shot`.
- **dropped**: decided against, with the reason.

**Decision** marks a question for the designer (the human). The task does not go past it without an answer.

A sprint is done when every task in it is done or dropped. Its file then gets a short **Outcome**: what ran and passed, and what was learned. Significant decisions also go to `docs/design.md`.

| Sprint | Topic | Status |
|---|---|---|
| [1](sprint-01-large-systems.md) | Large example systems | todo |
| [2](sprint-02-views-for-large-systems.md) | Views for large systems (alongside sprint 1) | todo |
| [3](sprint-03-skill.md) | The Pulse skill, written last | doing |
| [4](sprint-04-copies-and-ids.md) | Copies and ids: no hidden live values, ownership by the maker, stale copies found | done |
| [5](sprint-05-devices-and-instances.md) | Devices that run, commands as messages, a module per key | doing |
| [Backlog](backlog.md) | Not scheduled | |

## Done before the sprints

- Examples from three other domains (offboarding, battery fleet, medication) and the general primitives they needed. They turned out to be single features, not systems; sprint 1 replaces them.
- The language changed instead of bending models: delayed decisions judged when made, conditions over a kind (`$x is Kind`), unnamed `create`.
- Framing: a run examines the designer's understanding and cannot prove correctness; knowledge ownership is a heuristic (reads outside declared knowledge are findings, not errors); "modelled world"; the human decides.
- Player: any model; data flow, floor, state and sequence views; knowledge distribution heatmap; `pnpm shot` screenshots.
- A first draft of the skill in `plugins/pulse` (rewritten in sprint 3).
