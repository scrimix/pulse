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
- ⬜ bounds on a field: `charge: MWh in min..max`
- 💤 types with a parameter, defined by a model

</details>

### ⬜ 6.2 A module per key: one part of the system for each site
`module Monitor[site: id Site]` is one monitor for each site. It knows its site and what belongs to it; another monitor that reads or writes it is reported. A sender or receiver can be a path (`site.battery -> …`), and things are found by their key (`Telemetry[North, 14:36..]`).
- Why: one monitor stood for every site, so nothing showed one site's monitor using another site's data, and the command named its battery by hand while the real system finds it through the site.

<details><summary>Steps</summary>

- ✅ slicing lists: `power[0..15]`, `lastMinute[-60..]` (S5.7)
- ⬜ instances, what one knows and owns (S5.11)
- ⬜ paths as sender and receiver (S5.12)
- ⬜ lookups by key: leading fields, by name, ranges (S5.13)
- ⬜ the model: batteries at sites kept ready for the grid balancer, `TheCallOutlastsTheCharge`, against the expected run (stops at about 14:57:30 with about 0.194 MWh; about 0.706 MWh delivered against 0.8) (S5.14)
- ⬜ its second scenario: the frequency dips while a call runs (S5.18)

</details>

### ❓ 6.3 `set`: make a record or change it
One line that makes a thing if it is not there and changes it if it is (`set Command[mtu] by CommandsService { … }`), for a thing that is one thing over time and rebuilt again and again. [Proposal and review](../archive/proposal-set.md).
- Why: a battery's command for a quarter is made by the first trade and changed by every later one. In the model that one path is two scenes that differ only in `new` against `change`, so every story has to know which applies, and removing one story breaks another's loops.
- Open: ❓ whether to take it, and the name (`set`, `put`, or `new or change`, which the review recommends).

<details><summary>Steps</summary>

- ❓ whether, and the name
- ⬜ refuse a `set` whose values read the thing's own stored fields (they would differ between new and changed)
- ⬜ the checks of both `new` and `change` before the run; refused in `start`
- ⬜ report a kind that more than one party `set`s (the first one owns it)
- ⬜ a hint when a `set` is always new, or always a change, across a scenario file
- ⬜ a `set` counts as a write in the same-moment check ([tasks](../tasks.md), 2)
- ⬜ tests, formatter, highlighting, the language reference, `docs/design.md`
- ⬜ used where the case came from, and in other kinds that are rebuilt (`BatteryForecast[mtu]`, `Baseline[day]`)

</details>
