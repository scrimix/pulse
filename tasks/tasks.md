# Tasks outside an initiative

How they are written: [README.md](README.md).

### 🔨 1 Release 0.6.0
A version to try in another project (the designer, 2026-12-23: "I want to test this version in another project. it might also request more changes"): states, the world, objects, elements, faults, devices outside the knowledge blocks, a module's own entities, `wait until`. The skill, the README, the help and `AGENTS.md` say how to use them; 0.6.0 was a major release, the designer's call.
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
- 👀 0.6.3 (the extension 0.7.5): dicts by the quarter written, changed, added and compared; a number worked out from an old copy is a use of it, also from one kept in a thing that is worked on, and only what it was worked out from is compared; and the check before the run knows the type of a value worked out inside a message (`map`, `if`, `last`, `min`, `+` on lists), sees a list of the wrong things, and says "cannot tell what … is" where it does not know
- 👀 0.6.4 (the extension 0.7.6), what the project found in 0.6.3: `none` is not 0, and a story line that works something out with it is reported; `dict(q: Quarter in …: e)`; a change `from` a message with a `Dict`; the quarter before, in a scene; copies of what is there from the start; a set-up file checked alone; the layout of a `Dict` in a message
- 👀 0.6.5, what the project found in 0.6.4: a scene with a type, in a file in another folder; the keys of a `Dict` (`q: Quarter in sold`); `sum` of dicts; messages that no scenario plays are looked for in every folder of the system, and are one line for a module
- 👀 0.6.6 (the extension 0.7.7), the layout of dicts: a `Dict` inside a `Dict` is `{buy: 1}` everywhere, and has a line for each key when it is longer than 60 characters (the LLM's number); a long `dict(…)` after `else` keeps its indentation
- 👀 0.6.7: a key in a story can come from a message (`new Energy[q, CheckPower.direction]`), so that a scene is not told again what a message says; worked out before the run, so not from what only the run knows (the LLM's decision)
- 👀 0.6.8: the trace shows what came out of every value that a message works out (`max(0, -Reading.energy) = 0.499 MWh`), and not only of a plain field
- 👀 0.6.9 (the extension 0.7.8): a thing can be a list (`entity Orders[run: Time] = List<Order>;`); a record in a message; calculated fields of a record; what is wrong in a record is said, also commas for `;`
- 👀 0.6.10: another name for a record (`type Trade = Order;`) has its fields in a message; a key can come from a field of a record in a message (`Free[Enter.order.side]`)
- 👀 0.6.11: a change `from` a message finds the key in a record that the message carries, also inside another; what is added to a list has the type of its items (`self + [{ power: 1; }]` is 1 MW)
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

### 👀 11 Report a list that is out of date, by making the list a thing
An agent is sent the trades of a quarter, `[T1]`. Then `T2` is made, and the agent decides on `[T1]`. The designer (2026-12-24): the trades of 14:30 are one thing, which changed from `[T1]` to `[T1, T2]`; a cart is Ann's and did not change. So the list gets a name and an owner, `entity QuarterTrades[mtu: Quarter] { trades: List<Trade>; }`, and an old copy of it is an ordinary use after change. Since 0.6.9 the thing can be the list itself: `entity QuarterTrades[mtu: Quarter] = List<Trade>;`.
- Why: a bare list sent in a message belongs to nobody, so nothing can say that it changed. Tried: an agent adds up a bare list after a second trade was made, and the run reports nothing.
- Fixed (2026-12-24): use after change was not reported when the agent worked something out from its copy later in the same story it was sent in, also for a plain number. No report of the models in the repository changed.
- The skill advises it, also as a `Dict` of lists (the designer, 2026-12-24).
- Dropped: a rule in the message that says what its list should hold (`trades: List<Trade> where …`), proposed by the LLM; a thing with an owner says it already.
- Fixed (2026-12-24): a number worked out from an old copy that is kept in a thing that is worked on (`Look { trades: QuarterTrades; }`, `Order(5 MW - L.trades.total)`) is reported; it was silent.
- Decided (the designer, 2026-12-24): only what a number was worked out from has to be current, a field or one entry of a `Dict`; a number worked out in time, kept, and sent after the original changed (`P.want`) is a decision made, and is not reported.
- Not covered by it: a trade that is not in the table yet, because the import has not run. No check can see that from the table; the design needs a rule of its own for it.
