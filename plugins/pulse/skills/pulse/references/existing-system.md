# Starting from an existing system

Make a Pulse model of a system that is already built, from its code: to understand it, to find where it can go wrong, or to try a change before making it. Only read the code; changing it is a separate request.

The model is not a translation of the code. It shows who decides what, on which knowledge, and who tells whom. Most of the code does not appear in it.

## 1. Choose a piece

Ask what the model is for, unless it is clear: a problem they keep having, a planned change, or an overview. Then pick one flow that crosses several parts (an order from placing to refund) instead of the whole repository. If they want everything, start with the most important flow and widen it.

## 2. Read for design, not for structure

| Look for | Where it usually shows | In the model |
|---|---|---|
| Things and their states | tables, types, status enums, the code that changes a status | `entity`, `lifecycle` |
| Who writes a fact | every place that saves it, jobs, scripts and admin screens too | `writes`; several writers are a finding |
| Who looks at it | queries, calls to other parts, joins into others' tables | `reads` |
| Copies | caches, duplicated columns, synced tables, search indexes | a field `from` a message, or `mirrors` |
| Who tells whom | calls, events, queues, webhooks, emails | story lines |
| Decisions | conditions on business values, not on technical ones | the module's comment |
| Rules | validations, database constraints, tests, error messages | constraints |
| Trouble they have had | retries, reconciliation jobs, "fix" scripts, comments, the git history | scenarios |

- Modules are the parts that decide, which need not be the folders or services. Two services that only decide together are one module; one service with two jobs may be two. Say where the model's cut differs from the code's.
- Leave out frameworks, storage, formats, and layers that only pass data on.
- Names in code can be old or wrong. Use the word the business uses, and note the code's name.
- Follow one case through the code from end to end. A description of the architecture says what was intended; the code says what happens.

## 3. Model it as it is

Write what the code does, also where it looks wrong. Do not improve it on the way: the problem you quietly fix is the finding. Where reading the code does not settle something, mark it as an assumption.

Keep the evidence. In `history.md`, list for each module, important rule and surprising message the file it comes from, so that people can check it.

## 4. Ask what the code cannot say

Code shows what happens, not why, nor whether it should. A few questions are usually enough:
- Is this rule wanted, or did it just end up this way?
- These two places disagree. Which one is right?
- What do people do by hand around the system?
- What must never happen, whether or not the code prevents it?

Constraints come from these answers as much as from the code. A rule taken only from the code will always agree with the code.

## 5. Run it, and judge each finding

Play one normal case, then failures at the places where parts meet: a message lost or late, two at once, a partner who says no. Each finding is one of these:
- **a gap in the model**: the code handles it and you missed it. Go back to the code and look before reporting anything;
- **a real problem**: show the story lines that lead to it and the files involved. The run shows that the design allows it, not that it has happened. A test in the code can prove it;
- **accepted**: they know and live with it. Write down why.

## 6. Then change the design

Save the model of today before trying something else, as a folder of its own or a commit. Run the same scenarios on both versions and compare. The difference is what the change would bring and what it costs; moving the code there is a plan of its own.
