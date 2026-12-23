# Tasks outside an initiative

How they are written: [README.md](README.md).

### 🔨 1 Release 0.5.8
After the designer's review of what is done since 0.5.7: 5.1, 5.2 and 6.1. The skill's language reference has bounds, a module for each, paths, lookups and a device's states (5.6), and the plugin is at 0.5.8, to be tried on a real project (2026-12-23).
- Why: each step is reviewed before the next; the plugin is still at 0.5.7.
- Open: the parcel-locker example in help and README got the door commands `PullOpen`, `PullTooHard`, `PushShut`, converted mechanically, wording not agreed; it is on states now (`DoorClosed`, `Ajar`, `Open`, `BouncingBack`), also for review.

<details><summary>Steps</summary>

- ⬜ the designer's review
- ⬜ help, README, the skill and `AGENTS.md`: modes, transitions, the world, `List<…>` (wording agreed first) (S5.16)
- ⬜ VS Code rebuilt (S5.17)
- ✅ the version, and the four constructs of 6.2 and 6.1 in the language reference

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

### ⬜ 9 One way to say each thing: find what can be folded together
Count which constructs each model uses, and find the ones that say the same idea twice: an entity's `lifecycle` (`Placed -> Accepted on OrderConfirmed`) and a device's modes and transitions; actions, modes and `emit` against the story line (all three go with states, initiative 05, 5.1 and 5.2); a node's `when` and a transition; scenes and stories. Keep what real systems need (the world and the model of it was a design problem from the start); fold the duplicates.
- Why: the designer (2026-12-22) worries about Pulse's size. The additions came from real cases, but some are a second notation for one idea, and a sketch needs a language small enough to keep in one's head.

### ⬜ 10 `self.` for a device's own fields
Whether a device's steps must write `self.power` for its own fields, so that a bare name is always a value it was given. `self.x` works today and is optional; a value given a field's name is an error since 2026-12-23 (`on Limits(power)` in a battery with a `power`).
- Why: the designer found `on Limits(power) => limits = power;` unreadable. The check removes the mix-up, but a reader still has to know which names are fields. Against it: an entity's formulas name their fields bare, and the physics lines get long (`self.charge -= self.power * dt`).
