# Starting from an existing system

**The goal is not to copy the code.** It is a good design for what the business needs. The code is one source about that: it shows which cases exist, which rules somebody once needed, and where it hurts. How it is cut into parts is only how it was solved so far, and no reason to solve it that way again.

Only read the code; changing it is a separate request.

## 1. Ask what they want from it

Unless they already said, ask one question first:
- **A better design** (the usual one): what should this system look like, given what the business needs? Use the code to learn the requirements, then design from those. Model today's design only where comparing helps.
- **Where today's design fails**: model the part as it is, and play the cases that break it.
- **Both**: today's design first, then a better one, on the same scenarios.

Before choosing what to model, list what the product is about in its users' words: the things they handle, and who may do what with them. The part with the most intricate code is not always the part with the most important decisions.

Then pick one flow that crosses several parts (an order from placing to refund) instead of the whole repository. If they want everything, start with the most important flow and widen it.

## 2. Read for design, not for structure

| Look for | Where it usually shows | In the model |
|---|---|---|
| Things and their states | tables, types, status enums, the code that changes a status | `entity`, `lifecycle` |
| Who writes a fact | every place that saves it, jobs, scripts and admin screens too | `writes`; several writers are a problem |
| Who removes it | delete handlers, cascading deletes in the database, clean-up jobs | `writes` in another's data, easy to miss because no code calls it |
| Who looks at it | queries, calls to other parts, joins into others' tables | a question to the owner and its answer; a join into another's table is a problem |
| Copies | caches, duplicated columns, synced tables, search indexes | a thing held whole (`cart: Cart`), or `replica of` for facts about the world |
| The data flow | calls, events, queues, webhooks, emails | story lines |
| Decisions | conditions on business values, not on technical ones | the module's comment |
| Rules | validations, database constraints, tests, error messages | constraints |
| Trouble they have had | retries, reconciliation jobs, "fix" scripts, comments, the git history | scenarios |

- For a first list of modules, go through the files and folders and ask what each one takes care of, instead of starting from what is deployed (browser, server, database). In a large codebase that is a lot, and the file names often hint at it. These are candidates: merge, split and rename them.
- Modules need not be the folders or services. Two services that only make sense together are one module; one service with two jobs may be two. Say where the model's cut differs from the code's.
- One file can hold the decisions of several modules, and one decision can be spread over many (an access check repeated everywhere, a rule inside a query about who sees what).
- Leave out frameworks, storage, formats, and layers that only pass data on. The exception is a second store that is not updated together with the first (files next to a database, a search index, another company's service): one can succeed while the other fails, and then they disagree. Model it as a part of its own, and ask who compares the two.
- Names in code can be old or wrong. Use the word the business uses, and note the code's name.
- Follow one case through the code from end to end. A description of the architecture says what was intended; the code says what happens.

## 3. Get from the code to the requirements

Turn what you found into what the business needs, in its own words: "a customer who paid gets the goods or the money back", not "a job retries failed refunds every hour". For each rule, ask whether it is a need or only a consequence of how the system was built. Needs go into the new design; consequences do not.

Code shows what happens, not why, nor whether it should. A few questions are usually enough:
- Is this rule wanted, or did it just end up this way?
- These two places disagree (two parts of the code, or the code and its documents). Which one is right?
- What do people do by hand around the system?
- What must never happen, whether or not the code prevents it?

Constraints come from these answers as much as from the code. A rule taken only from the code will always agree with the code.

## 4. Design from the requirements

Cut the modules by what has to be taken care of and known ([design.md](design.md)), as if nothing were built yet. Then compare with the code: where the two differ, either the new design is better, or the code knows something you missed. Ask which. If your modules have the same names and borders as the folders or services, check that you did not just copy them.

## 5. Show where today's design fails, if they want that

Here, do model what the code does, also where it looks wrong: the problem you quietly fix is the one they need to see. Where reading does not settle something, mark it as an assumption. In `history.md`, list the files that the important rules and surprising messages come from, so that people can check them.

Play one normal case, then failures at the places where parts meet: a message lost or late, two at once, a partner who says no. Each problem is one of these:
- **a gap in the model**: the code handles it and you missed it. Go back to the code and look before reporting anything;
- **a real problem**: show the story lines that lead to it and the files involved. The run shows that the design allows it, not that it has happened. A test in the code can prove it;
- **accepted**: they know and live with it. Write down why.

Once the designer has confirmed a real or accepted problem, it can be declared as an `issue`, with what is wrong in its comment. The run then lists it under the issue in every scenario, so new problems stand out, and it says when the issue no longer happens. Keep today's design in its own model: a fix belongs in the new one, not in this.

## 6. Compare, if there are two

Keep today's design and the new one as separate models, and run the same scenarios on both. The difference is what the change would bring and what it costs. How to move the code there is a plan of its own.
