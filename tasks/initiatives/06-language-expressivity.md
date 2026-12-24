# 06 Language expressivity

**Goal.** A model says what the real design does, precisely, without working around the language: what a value measures and whether it can be missing, one part of the system for each of many, and one path that makes or changes a thing.

**Why.** The models worked around it: values were bare numbers during a run, one monitor stood for every site, a list or range that may be missing could not be written, and one real path was written as two scenes.

**Status.** 🔨 since 2026-12-22. Decisions are in `docs/design.md`.

## Tasks

### 🔨 6.1 Units and types
A value keeps its unit through the run, and a type says what a value can be: `List<MW>`, `Dict<Quarter, MW>`, `Range<MWh>`, `MW?`.
- Why: units were checked only before the run, and during it every value was a bare number, so 6 MWh once showed as 21599.167 and `price - 5` subtracted a plain 5 from EUR unseen. `range of MWh?` could not say that the range itself may be missing.
- Open: a field that says its bounds (`charge: MWh in min..max`, agreed); types a model defines with a parameter (`type Reading<T>`), when a second model needs one.

<details><summary>Steps</summary>

- ✅ units in the run's calculations; a mixture stops the run
- ✅ every calculated field and constraint worked out after every event; a moment shown as written (`1d + 17:00`); two different values never shown the same
- ✅ `List<…>`, `Dict<…>`, `Range<…>`; `?` belongs to what it follows; `map` is `Dict`
- 👀 a `Dict` can be written (`{14:00: -1, 14:15: 2}`, in a field and a message), changed in one entry (`power[14:00]: 3;`), added, subtracted and compared, with the keys at which two differ; a list in a `Dict` field is an error (2026-12-24, a bug report). In `==` a missing quarter is not the same as 0: nobody said, or zero (the designer agreed, 2026-12-24)
- 👀 what a project found in 0.6.3 (2026-12-24): `none` in a calculation of a story line is reported, and the reference says how `none` and 0 differ; `dict(q: Quarter in …: e)`; a change `from` a message with a `Dict` by the key; `14:30.previous` is an error and `Quarter(q)` works for a quarter too; a copy of somebody else's thing that is there from the start is reported; a set-up file is checked without the messages it does not play; a `Dict` that is a message's only value stays compact. ❓ for the designer: a short way to write `if x == none then 0 MW else x`
- 👀 bounds on a field: `state charge: MWh in lowest..capacity;`, a constraint on each thing, checked and never kept; the energy battery has one
- 💤 types with a parameter, defined by a model

</details>

### ⬜ 6.2 A module per key: one part of the system for each site
`module Monitor[site: id Site]` is one monitor for each site. It knows its site and what belongs to it; another monitor that reads or writes it is reported. A sender or receiver can be a path (`site.battery -> …`), and things are found by their key (`Telemetry[North, 14:36..]`).
- Why: one monitor stood for every site, so nothing showed one site's monitor using another site's data, and the command named its battery by hand while the real system finds it through the site.

<details><summary>Steps</summary>

- ✅ slicing lists: `power[0..15]`, `lastMinute[-60..]` (S5.7)
- 👀 instances, what one knows and owns (S5.11): `Monitor[North]`; another's thing read, made or told is reported
- 👀 paths as sender and receiver (S5.12): worked out before the run; one through a field that changes is an error
- 👀 lookups by key: leading fields, by name, ranges (S5.13); a missing minute in a range is said
- 👀 the model: batteries at sites kept ready for the grid balancer, `TheCallOutlastsTheCharge`, against the expected run (stops at about 14:57:30 with about 0.194 MWh; about 0.706 MWh delivered against 0.8) (S5.14): `src/models/reserve`; stops at 14:56:57 with 0.194 MWh, 0.706 MWh delivered. What the LLM assumed to get there is in its `history.md`
- 💤 its second scenario: the frequency dips while a call runs (S5.18); waits for the designer's review of the first, and of what the LLM assumed in it

</details>

### 👀 6.3 `new or change`: make a record or change it
One line that makes a thing if it is not there and changes it if it is (`new or change Command[mtu] by CommandsService { … }`), for a thing that is one thing over time and rebuilt again and again. [Proposal and review](../archive/proposal-set.md).
- Why: a battery's command for a quarter is made by the first trade and changed by every later one. In the model that one path is two scenes that differ only in `new` against `change`, so every story has to know which applies, and removing one story breaks another's loops.
- Decided: taken, as `new or change` (the designer, 2026-12-22). Open: the hint across a scenario file; the same-moment check.

<details><summary>Steps</summary>

- ✅ whether, and the name: `new or change` (rejected `set`, `put`, `upsert`)
- ❌ refuse one whose values read the thing's own stored fields: `new`'s check already refuses a field with no value yet, and with a default a position that adds up trades is right (the designer)
- 👀 the checks of both `new` and `change` before the run; allowed in a story that repeats and in a loop; `start` has no `new` at all
- 👀 report a kind that more than one party makes or changes, also where they do not meet on one thing (the designer: modules own the writing to a kind)
- ⬜ a hint when one is always new, or always a change, across a scenario file
- ⬜ it counts as a write in the same-moment check ([tasks](../tasks.md), 2), once that check is built
- 👀 tests, formatter, highlighting, going to a definition, the language reference, the README and the help, `docs/design.md`
- 👀 used in a model: `Availability[site]` in the reserve model, rebuilt each minute by the site's monitor

</details>

### ⬜ 6.4 A pipeline of many things in a story
Thirty parts on one pallet, each fed, milled and stacked, written once: a loop over the parts, not a story for each (the designer, 2026-12-23: "what would you do if you had 30 parts like real pallets have? To me it sounds like a loop over parts").
- Why: the furniture line's stories chain part by part (`StackRight after MillRight, StackLeft`), because three chains overlap: the next part is fed while the last is milled, and a milled part is stacked while the next is milled. A loop's passes follow each other, so one loop that feeds, mills and stacks makes Machining wait for the pallet robot, which it does not (tried: the cabinet ships 42 s later, with no problem reported). Three loops side by side lose that the stacking of a part waits for its milling. A scene for the feeding (`BringToFeed`) only shortens each story.
- The designer, 2026-12-23: the same problem as writing async scenarios in real code; it breaks the story as a sequence, since many run at the same time. Within one part the lines are a sequence; across parts they are not, and what couples them is the devices (a busy robot) and the modules' decisions (the next part when the infeed is free), which the stories now write as `after`. The same wait is in `PartsAreStored`: `StartCargo after PlanCargo, Store` waits for an event, the last part stored, as the designer's code does.
- Already there, and missed when this was written: a story for each item can follow the same item's pass of another (`story Stack for article in [...] after Mill[article], LayShield`). Not there: a pass that follows the one before it in its own list.
- Open: how a pass waits for the same pass of another loop, or for a message another story sends; which, if any, a real line needs.

<details><summary>Steps</summary>

- ⬜ research how other languages write many overlapping sequences of one kind, and where the waits on others go: BPMN (multi-instance, message events), sequence diagrams and message sequence charts (`par`, `loop`), coloured Petri nets, process-based simulation (SimPy), structured concurrency, actors and channels, choreographies and multiparty session types; with the designer's case from real code; a report in `research/`
- ⬜ try the best two or three on the furniture line with 30 parts

</details>
