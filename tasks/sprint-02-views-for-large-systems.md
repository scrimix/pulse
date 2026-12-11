# Sprint 2: Views for large systems

**Goal.** The data flow view, the trace and the Knowledge tab stay readable for systems with ten or more modules, and help a designer see structure: where knowledge concentrates, where it spreads, and which flows carry the findings.

**Status.** doing. Runs alongside sprint 1, driven by what its screenshots show.

## Tasks

| Id | Task | Status |
|---|---|---|
| S2.1 | Data flow layout for many modules: group modules by how much they exchange, not one row; keep stores near their owner | todo |
| S2.2 | Label collisions: flows with many labels (a device's several commands) overlap; summarize and show the full list on hover | todo |
| S2.3 | Focus: pick a module, a store or a concept and fade everything not connected to it | doing: hovering a module fades everything not connected to it; stores and concepts still open |
| S2.4 | Knowledge tab: the distribution heatmap gets enough room; sort and highlight a concept every module touches, or a module that touches everything | todo |
| S2.5 | Sequence view: many lifelines (narrow columns, scrolling, or folding modules that did nothing in view) | done: removed (2026-12-11), it repeated the trace; the modules talking now glow in the data flow view |
| S2.6 | Findings on the timeline: one strip per kind (constraint, outside declared knowledge, drift), clickable | todo |
| S2.7 | Screenshots of each large example in each view, kept out of the repo, looked at before a task is done | todo |
| S2.8 | Periodic messages: the shop's stock feed (every 15 minutes, 268 messages in the first 33 hours) flooded the old sequence view and buried the finding. Fixed in the model (the feed sends only changes); a view that folds repeated messages of one kind into one row with a count is still open | todo |

## Notes

- First look at eleven modules (the shop, `CancelWhilePacking`, 2026-12-11): the data flow view puts all modules in one row, so neighbours' names collide ("Returns" and "CustomerService") and flow labels overlap mid-diagram (S2.1, S2.2). Checkout's `Orders` store has reads from eight modules crossing the whole picture. The Knowledge tab's column headers break mid-word and the matrix is cut at the panel edge (S2.4). The sequence view shows only the feed (S2.5, S2.8).
- Player rework (2026-12-11): the sequence view (one lifeline per module, thirteen columns of cut names, unreadable arrow labels) repeated the Trace tab, so it is gone and the main view takes the full width. The modules that just talked glow in the data flow view, and so do the flows between them; hovering a module fades everything not connected to it. The bar under the main view resizes it. Long module names wrap at a capital letter (a stopgap for S2.1). Playback runs in events per second (see `docs/design.md`).
