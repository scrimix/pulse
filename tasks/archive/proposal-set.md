# Proposal: `set`, make a record or change it

**Status.** Proposed 2026-12-22, reviewed below. Not scheduled. **Decision** for the designer: whether to take it, and the name.

## The use case

A battery that trades by the quarter of an hour has one command per quarter. Every trade, bid and activation rebuilds that quarter's command: the service looks it up, changes it if it is there and makes it if it is not, then sends it to the site. The site's monitor does the same with its own copy.

In the model, that one path is two scenes, which differ only in `new` against `change`:

```
scene TheFirstCommand(mtu) {
  new Command[mtu] by CommandsService { np: self.traded; mfrr: self.activated; reserveAfrr: self.afrrBid; }
  Central -> BessCommand(Command[mtu]) -> Monitor
  new SiteCommand[mtu] by Monitor from BessCommand { command; }
  change Command[mtu] by Central { delivered: true; }
}
scene TheCommandChanges(mtu) {
  change Command[mtu] by CommandsService { np: self.traded; mfrr: self.activated; reserveAfrr: self.afrrBid; }
  Central -> BessCommand(Command[mtu]) -> Monitor
  change SiteCommand[mtu] by Monitor from BessCommand { command; }
  change Command[mtu] by Central { delivered: true; }
}
```

Every story has to know which scene applies. `FirstRun` splits its quarters into two loops: 14:00 and 14:15 play `TheFirstCommand`, and 14:30 and 14:45 play `TheCommandChanges`, because the reserve had already made commands for those two. A variation that removes `ReserveIsSold` would have to change `FirstRun`'s loops as well.

## The proposal

```
scene TheCommandIsMade(mtu) {
  set Command[mtu] by CommandsService { np: self.traded; mfrr: self.activated; reserveAfrr: self.afrrBid; }
  Central -> BessCommand(Command[mtu]) -> Monitor
  set SiteCommand[mtu] by Monitor from BessCommand { command; }
  change Command[mtu] by Central { delivered: true; }
}
```

`FirstRun` becomes one loop over the four quarters.

### What `set` does

- It works on the same things as `new` and `change`: one with a key (`set Command[14:00]`) or a name (`set AnnCart`).
- When the thing exists, `set` is a `change`, with every check a change has: use after change, stale copies, ownership, status moves.
- When it doesn't, `set` is a `new`, with the defaults. `self.` reads only the key, if it has one, and the defaults.
- The trace says which one happened: `new CommandsService Command[14:00] {…}` or `change …`. So does the player.
- `self.` in a `set`: in the change case it sees the old values, and in the new case the defaults. That is today's rule, decided at run time.

### What stays `new`

`new` is still for a thing whose second copy would be the bug: an order, a trade, a bid, an activation, a baseline version. For `new`, the run still reports "Command[14:00] already exists". So `new` claims "this is the first one", and `set` claims "there is one, whichever this is".

### What it doesn't hide

- A use after change is still caught. The agent's copy of `Command[14:30]` goes stale on a `set` just as it does on a `change`.
- Forgetting the first command is still caught. A story that uses only `change` reports a missing thing, as today. The modeller picks `set` only where the real system itself makes or changes.

### Where else it fits

- `BatteryForecast[mtu]`, `AgentAvailableEnergy[mtu]` and `SiteLog[mtu]`: every run or log rewrites them, and the first one makes them.
- `Baseline[day]`: the daily row.
- `Telemetry[site, minute]` in the balancing-reserve example is always new, so it stays `new`.

### Open

- Name: `set` or `put`. `set` also reads like setting a field.
- Should the run report a `set` that is always new, or always a change, across all scenarios? That could mean the `set` hides a real difference, or that the scenarios never reach the other case.

## Review

**The case is real, and the claim is the right one.** The real service makes or changes, and a model that splits that into two scenes forces each story to say something the real system never decides. That knowledge belongs to the run's state, not to the person who writes the stories. The brittleness also shows: one removed story breaks another story's loops. The split between `new` ("the first one") and `set` ("there is one, whichever") is a claim about what the thing is, not a shortcut: the command for a quarter is one thing over time, rebuilt again and again. This is data formation, and the line now says it.

**1. `self.` decided at run time brings back a bug that was just removed.** In a `set`, `np: self.np + x` gives the old value plus x in the change case, and the default plus x in the new case. Which one depends on which other stories ran before, and the line does not show it. That is the kind of silent difference that the 2026-12-21 decision (a new thing reads its own fields) removed. A `set` claims "whichever this is", so its values should come out the same either way. **Suggested:** the values in a `set` read the key, other things, and calculated fields that do not depend on the thing's own stored fields. Reading its own stored fields, directly or through a calculated field, is an error ("a set cannot say what Command[mtu].np was: it may be new"). The example passes: `traded`, `activated` and `afrrBid` are worked out from trades, bids and activations. A thing that really adds to what it was (a counter, a log) is two lines and has two meanings, so it stays `new` and `change`.

**2. The checks made before the run differ between `new` and `change`** (`src/core/model.ts`), and the proposal has to say what each does for `set`. A `set` must pass both:
- A `from` message has to say which thing it is about, as for `change`. `SiteCommand[mtu] from BessCommand` needs `BessCommand` to carry the quarter. It does here.
- It has to give at least one field, and it cannot give the status field, as for `change`. In the new case, the status starts where its lifecycle starts.
- It counts as making the thing, both for "only the maker changes it" and for "no such thing comes into being".
- It counts as a change for the check of copies worked on after a thing is made (`checkStaleCopies`). Otherwise a copy held in a field of a `set` thing is no longer noticed before the run.
- No `set` in `start { … }`: there, a thing is either there or it is not.

**3. Who makes it can depend on the order.** If a trade and a reserve both `set` `Command[14:30]` at different moments, the first one makes it and is its owner. If they are two different parties, the second is reported as changing somebody else's thing. That is right, but the owner then depends on which story came first. **Suggested:** before the run, report a kind that is `set` by more than one party ("Command is set by CommandsService and by Agent: whoever comes first owns it"). Two `set`s of one key at the same moment are already sprint 5's same-moment check (S5.15), and that check should treat `set` as a write.

**4. The second point under "What it doesn't hide" says less than it seems.** A forgotten first command is still caught only where stories use `change`. Where they use `set`, it cannot be forgotten, by definition. That is the point of `set`, and the text should say so plainly instead of calling it caught.

**5. Alternatives worth naming as rejected:** only things with a key. A name says which one as well as a key does, and `change` doesn't ask how the system finds a thing either: that is a detail below Pulse's level. Also: marking the kind (`Command` is made by its first change), which would make every `change` of it a `set`. It is shorter, but nothing would catch a forgotten first command anywhere for that kind, and the claim would move away from the line that makes it. The line is the right place.

**6. The open questions.**
- *Name.* Both `set` and `put` are programmer's words: `put` comes from key-value stores, and `set` from fields. A third option is `new or change Command[mtu] by …`. It is longer, but it is plain words, a reader who knows `new` and `change` understands it at once, and the trace then says which of the two happened. **Recommended:** `new or change`, unless it is too long on a line.
- *A `set` that is always one case.* Report it as a hint for the whole scenario file, not as a problem per scenario. A single scenario often reaches only one case, and that is fine. Across the file, "Command[…] was always new" says that `new` would be the stronger claim, or that no scenario plays the second time. **Recommended:** a hint, with the lines.

**7. What the tests need:** a `set` that makes and one that changes, with both trace rows; the error for a `set` that reads its own stored fields; a stale copy after a `set` that changes, before the run and during it; two parties that `set` one key; `set` in `start` refused; the hint for a `set` that is always new; formatter and highlighting.

**Verdict:** take it, with point 1 (the values of a `set` do not depend on which case it is) and point 2 (it passes the checks of both). Without point 1, `set` hides a difference instead of stating that there is none.
