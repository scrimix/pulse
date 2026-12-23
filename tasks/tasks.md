# Tasks outside an initiative

How they are written: [README.md](README.md).

### 🔨 1 Release 0.6.0
A version to try in another project (the designer, 2026-12-23: "I want to test this version in another project. it might also request more changes"): states, the world, objects, elements, faults, devices outside the knowledge blocks, a module's own entities, `wait until`. The skill, the README, the help and `AGENTS.md` say how to use them; the plugin is at 0.6.0 (a major release, the designer's call), the extension at 0.7.4.
- Why: what a real domain needs that the language cannot say comes from a real project, not from our models.
- Open: everything 👀 in 05 and 07 stays for the designer's review, also after the release; the parcel-locker example's door states (`DoorClosed`, `Ajar`, `Open`, `BouncingBack`), wording not agreed.

<details><summary>Steps</summary>

- ✅ 0.5.8: the version, and the four constructs of 6.2 and 6.1 in the language reference
- ✅ the skill, README, help and `AGENTS.md` on objects, elements, faults and `wait until` (2026-12-23, wording for review)
- ✅ VS Code rebuilt, in the skill too
- ✅ 0.6.0 on `main`, so that `claude plugin marketplace update pulse` finds it
- 🔨 tried in another project; what it asks for goes on the board
- ✅ 0.6.1, its first two bug reports: a 0 that is multiplied keeps its unit (an empty `sum` of MW times 15min is 0 MWh), and `receives` and `sends` of a module for each count what `Monitor[North]` plays
- ✅ 0.6.2, three more: a loop inside a loop over quarters (`for r: Quarter in q..q + 30min`), use after change across two stories for who copied a thing without being sent it, and `q.next` as a key
- ⬜ the designer's review

</details>

### ⬜ 2 Two stories at one moment that touch one field
When one of them writes it, report it.
- Why: their order decides the outcome, and in the real system nobody knows that order either. The run plays them in a fixed order and says nothing (S5.15).

### 👀 3 Review the healthcare model
- Why: it replaced the planned hospital example and was decided without the designer ([sprint 1](archive/sprint-01-large-systems.md), S1.4). The energy model, which replaced grid balancing (S1.5), had its choices looked at on 2026-12-22 with no problems found.

### ⬜ 4 Model card payments, a large example
- Why: a system with many parties and money in transit (a charge captured twice, a hold that outlives the order, a chargeback against a settled payment) is what Pulse is for, and no model has it ([sprint 1](archive/sprint-01-large-systems.md), S1.3).

### 💤 5 Model the identity lifecycle, a large example
- Why: access that outlives an employee is a common failure across HR, identity provider and apps ([sprint 1](archive/sprint-01-large-systems.md), S1.6). In doubt since 2026-12-14.

### ⬜ 6 Make the views readable for ten modules or more
- Why: the shop's eleven modules sit in one row with names colliding, flow labels overlap, the Knowledge tab is cut at the edge, and repeated messages bury the finding ([sprint 2](archive/sprint-02-views-for-large-systems.md), S2.1–S2.8).

### 🔨 7 Try the skill in a fresh project, by a fresh session and then by another person
- Why: only its author has tried it, and its language reference was never checked construct by construct ([sprint 3](archive/sprint-03-skill.md), S3.2, S3.5).

### ⬜ 8 Review the old decisions
The decisions in `docs/design.md` marked "for review" or "on trial" (2026-12-14 to 2026-12-20) that no task holds: stories that start after stories, a story that waits for what a device says, `abort`, `receives` and `sends`, a knowledge block's `knows`, `change` as a step of its own, the open questions of sprint 4, and what trading by the quarter needed.
- Why: they were built and marked for the designer, and have not been looked at since; a decision nobody reviewed is one the LLM made.

### ➡️ 9 One way to say each thing
Moved to [initiative 07](initiatives/07-organising-a-model.md) (7.2).

### ⬜ 10 `self.` for a device's own fields
Whether a device's steps must write `self.power` for its own fields, so that a bare name is always a value it was given. `self.x` works today and is optional; a value given a field's name is an error since 2026-12-23 (`on Limits(power)` in a battery with a `power`).
- Why: the designer found `on Limits(power) => limits = power;` unreadable. The check removes the mix-up, but a reader still has to know which names are fields. Against it: an entity's formulas name their fields bare, and the physics lines get long (`self.charge -= self.power * dt`).
