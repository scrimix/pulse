# Backlog

Not scheduled. Each item says what it would give and why it waits. Items marked **Decision** need the designer before they can be scheduled.

## The canvas

- **Editing in the views (design canvas).** Pulse aims to be where system design happens, like Figma for interfaces. Today you design in `.pulse` text and the player only replays runs. Editing modules, stores and flows in the data flow view, kept in step with the text, is the step toward a canvas. **Decision:** whether and when; it is a large piece of product work.
- **Shared understanding in a team.** Comments, review of a sketch, comparing two sketches side by side. Waits for the canvas decision.

## Examining a design more thoroughly

All of these explore only what the model contains. They find more contradictions within the designer's understanding, not what was left out.

- **Systematic failure variations.** For each decision: not made, made when it should not be, too early or too late, stopped too soon (from STPA, the safety analysis method). For each message: lost, duplicated, delayed, reordered. Generated as variations instead of written by hand. Becomes worth it once sprint 1's models are too large to stress by hand.
- **Exploring orderings.** Explore the orderings of simultaneous events and message delays, not one trace, and report the shortest sequence that breaks a constraint (model checking). Today ties are broken by order of arrival (hidden assumption 4).
- **Behavior over time.** Measures (orders waiting, stock, money in transit) charted over a run; conservation constraints (money and goods neither created nor lost); feedback loops found in the measured data flow, with their delays.
- **Capacity.** Arrival rate, waiting time and load per queue (a pharmacist's work queue, a warehouse).

## Design over time

Only if design sessions show a need; each adds constructs, and constructs are made from the same understanding they are meant to check.

- Requirements with a source and a date, linked to the constraints that check them.
- Sketches kept as a series; which sketch meets which requirements.
- Facts and rules marked as likely to change, and a report of which modules a change would reach.
- Runs that switch a module or an interface partway through (old and new running at once).

## Language (from the generalization backlog in `docs/design.md`)

- Module roles with many instances (likely needed in sprint 1).
- Entity supertypes ("an access by any app").
- Copies of numbers compared with a tolerance or a declared staleness.
- "Layout" is a floor word; without geometry it is the installed base and its partitions.
- A story that waits for whichever comes first, or gives up after a time.
- **Composing stories. Decision:** a story that starts in the middle of another (today only `after` whole ones), several that run at the same time within a larger behaviour, and what happens "on" something. A played scene is a named moment in a story, so `story Audit after BenCannotPay.PrepareOrder` could start there and still say what it follows. Stories that start on a message were rejected: the cause is somewhere else. Waits for a real example.
- **`start { … }`:** a variation that says which values differ at the start (`change Bess { charge: 1.5; }`), instead of declaring the whole thing again.

## Code

- Rename `knowledgeViolations` and related names in the code to match "outside declared knowledge".
