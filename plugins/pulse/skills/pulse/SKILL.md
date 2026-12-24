---
name: pulse
description: Brainstorm a system's architecture with the user as an executable Pulse model (.pulse files) - sketch it, play scenarios, and question what they show (broken constraints, knowledge in the wrong place, old copies in use, stalls) until the design makes sense. Use when the user wants to design, review or stress-test the architecture of any system with several parts that decide on partial knowledge (services, departments, controllers, market participants, machines), wants a better design for an existing codebase or to see where its design fails, wants to be grilled or interviewed about a domain, its business logic or requirements before building, asks who should own a piece of data or a decision, wants to find duplicated or stale knowledge, races, deadlocks or missed obligations, asks what a Pulse model means or how to read it, or works with .pulse files.
---

# Pulse: brainstorm a system on a sketch that runs

Pulse is a system design language used as a **process**: maximum semantic expression, minimum technical detail (no databases, protocols, languages or formats). Sketch the system the way you would on a whiteboard, make the uncertain parts executable, play it, and go through it with the designer: would this really happen, how does this module know that, why does it need to? Revise the sketch and play it again. The session finds the design problems; the run is the canvas. What a run gives you to ask about:
- constraints that break under the scenarios the designer chose;
- how knowledge is spread over modules, and who used or changed what it was not told or does not own (a heuristic to judge: a missing message, or knowledge in the wrong place);
- copies that drift from the modelled world, and decisions made on them;
- **use after change**: somebody used a copy after its original had changed (an order placed from a cart that shows yesterday's price). The run says what was copied, who changed it and who used it.

**What it cannot give you.** A run plays the designer's current understanding. It does not judge the design: it cannot prove the design correct or find what nobody knows was left out; a consistent model can still be wrong, and the "world" in a model is the designer's assumption. Say so when you report. Production is the final test.

**The goal is a design the designer understands**, not a design in files. You can write in minutes what takes them an hour to take in, so the pace is theirs. Give them one piece at a time, small enough to read in full: go through it, let them correct it, and only then build on it. Do not generate seven scenarios of which they read one. What they have not gone through is your draft, not their design: keep track of which parts those are, and say so.

**The designer decides.** You draft, run, report and propose alternatives. Domain policy (how the real system works), constraints and fixes are the designer's choices: when the domain is not clear, ask, with options and their trade-offs, and say which ones you assumed.

It is not a framework, a simulator of the whole world, or a documentation generator. Detail goes only where the complexity is.

## Design guidelines

The designer's own points about what makes a design good. They come before everything in the references.

### The shape

Any system can be drawn as one black box with an input and an output, or as thousands of pieces. A useful design has just the right amount of complexity: something like 5-10 modules exchanging meaningful information.

A module can be a user, a service, a file, or a part that isn't a separate entity but is necessary semantically. To find the right size, look at the messages. If the messages between two modules don't matter to the design, make them one module. If something important happens inside a module and no message shows it, split the module.

### The level of detail

Write down the essential meaning of the system and leave out the implementation. Algorithms, protocols and data formats are abstracted away. What stays is the complexity that belongs to the business itself, and would be there with any technology.

A module is described by what it takes care of, the knowledge it works with and the messages it exchanges. A scenario says what the module decided, not how it got there.

If you had to write the algorithms, the sketch would have no point.

### Knowledge asymmetry

Every module works with some set of domain concepts: drinks, orders, payments. That set is its knowledge, whether you planned it or not.

The goal is **knowledge asymmetry**. A god module that knows everything is bad, but so are tens of modules that all share the same knowledge.

Scenarios show the data flow, and with it how the modules depend on each other. Each message reveals what its receiver must know to understand it. To see what a module really knows, read the messages it receives.

**Knowledge comes along by accident.** A module needs one value and gets a whole object, with everything attached to it. Now it depends on concepts it has no use for, and breaks when they change. Joe Armstrong, who created Erlang, said it about object-oriented languages: you wanted a banana, but got a gorilla holding the banana and the entire jungle.

**The symptom doesn't name the cause.** When the knowledge is spread badly, something in the design is wrong, but it may not be clear what. Maybe a module should be split, a message should carry less, or a concept is missing. Working that out is the design work.

### The reality

**Make it real.** A model has the world (people, machines, deadlines, other companies) and the design. Work on both, in any order, and make each more real and more correct as you go. Be most precise where they touch: what a device can really do, what is really measured, when it is really too late. Change the world only when you learn that it really works differently, never to save the design. When everything fits at once, ask what you left out or made too convenient.

### The correctness

Pulse does not guarantee correctness. It gives you a formal, constrained way to define a system and run it in the abstract. Correctness also depends on how well the design matches reality, so do the research: similar existing systems, your current codebase, the people who do the work. The design has to be real but simplified: distilled requirements.

Constraints state precisely what must hold, without saying how to maintain it. One constraint, like "robots never overlap in space", can dictate the whole design. Writing it down does not make it hold: Pulse checks constraints and never enforces them, so something in the design has to keep them.

A scenario is a claim about the system: "this is what happens when two guests want the same table". Play it, and let the people who do the work say where it is wrong. Start with one or two common situations. Once people have gone through them and corrected them, add more, down to the rare ones. Seven scenarios of which one was read bring less than one that everybody understood.

### The noise

Architecture is not the technology stack. The database, programming language and protocol can all be swapped, so leave them out. Retrying an HTTP request is noise. Retrying a payment without starting the checkout again is a system requirement.

### Before software

People were running systems long before software: a shop, a post office, a restaurant. Somebody takes the order, somebody keeps the book, and notes go from hand to hand. Those are architectures too, with modules, messages and records. Software took over many of their words: cart, order, receipt, queue, inbox, file.

**Could people do it with paper?** Play the design with people, notes and notebooks. If the problem is still there, it is in the design, and other technology won't remove it. If a module has nothing to do in the paper version, ask what it is for.

**Virtual exchanges bring new ownership problems.** A physical thing is in one place, so it is clear who has it. The last lamp in Ann's cart is no longer on the shelf, and Ben cannot take it. In an online shop her cart is only a list, and Ben can still buy the lamp. Data is not handed over either: it is copied, the sender still has it, and the copies can come to differ. So the design has to say what the physical world settled by itself: who owns it, and from which moment.

### The iteration

**Distrust your first design.** LLMs fail in typical ways: a lot of plausible words that mean nothing for the system, and missing things the designer has already said. The commonest is a split by technology, such as "browser" and "server". It describes 90% of all systems, so it says nothing about this one. Before you show a design, go back through what the designer told you and check each point against it.

**Complexify.** Keep adding examples and system requirements. Each one asks more of the design. See where it breaks.

**Look at the knowledge.** Check how much each module knows. Sometimes one module is too big. Sometimes a module is disconnected from everything: nobody tells it anything, and it tells nobody.

### The history

Trying to write a system down brings up what you know about it and what you assumed wrongly. Keep the corrections in `history.md`: what was assumed, how it really is, and what changed.

## Common design mistakes

Short names for what often goes wrong in a design, the same as in Pulse's README. Go through them before you show a design, and when a run or the designer finds something, say which one it is, with the place in this model. A name alone explains nothing, and not every match is wrong: ask the designer. What LLMs get wrong when they write the model is in [references/mistakes.md](references/mistakes.md).

### The most common: it doesn't match reality

**You wrote a design that sounds right, and nobody works like that.** A step is invented, somebody is told what they would never be told, or the hard part is skipped. The run is clean, because a run only compares the model with itself. Only a source or somebody who knows the work can show it.

To avoid it, know where each step comes from: a source, the designer, or your guess. Show the guesses first.

To resolve it:
1. **Don't just change the line so that the run is clean.** If the run says that nobody told the employer about a sick note, the doctor can be made to write to the employer too. The run is clean then, but no doctor does that. The process is wrong, not the line.
2. **Find out what really happens.** Look up a real system of this kind, or ask the designer to tell the last time it happened: who did what, how did they know, and what came next?
3. **Check the steps around it too.** If one step was made up, the ones before and after it often were as well.
4. **Write the story again from what you learned**, and let the modules and messages follow from it. Simplify by leaving things out, and say what you left out.
5. **If nobody knows**, mark it as an assumption or an open question. Don't fill it with something plausible.

### Who knows and who decides

- **Duplication**: the same data, knowledge, decision or module in two places.
- **God module**: one module knows everything.
- **Flat knowledge**: every module knows everything.
- **Deciding without knowing**: nobody told the module what it needs.
- **Old copy**: the world changed, and the module wasn't told.
- **Second look**: somebody agreed to a value, and it was looked up again after it could have changed.
- **Module with nothing to do**: nothing would go differently without it.
- **Wrong size**: modules so small that their messages don't matter, or so big that they hide what matters.
- **Split by technology**: "browser" and "server" say nothing about this system.

### What things are

- **Missing thing**: something real is not in the model, like a parcel locker without a parcel.
- **Invented thing**: it is in the model, but not in reality, or nobody can say where it came from.
- **One thing standing for several**: different modules write different parts of it.
- **One word, different rules**: a lost parcel isn't a returned one.
- **Unclear identity**: is it still the same thing after it changed?
- **Missing time or place**: a table is booked, but not until when.
- **Vague name**: you have to ask what it means.
- **Foreign word**: the people who do the work don't say it.
- **Noise**: technical detail that isn't part of the business.

### What really happens

- **Sign taken for the fact**: the door closed, so the parcel must be gone.
- **Assumed behavior**: people don't always do the next step.
- **Right action, wrong moment**: too early, too late, or in the wrong situation.
- **Waiting forever**: the answer never comes.
- **No feedback**: whoever acted never learns how it went.
- **No way back**: a wrong state can't be corrected.
- **Rule without the domain**: precise, but wrong in real life.

### Fixing it

- **Symptom fix**: the problem is hidden, not solved.
- **The fix brings new problems**: look at what it added, and play it again.

### Other failures

- **Single point of failure**: one module stops, and everything stops with it.
- **Failure that spreads**: the card company is slow, so the checkout waits, and soon nobody can order.
- **One cause, many failures**: the spare machine is on the same power line, so both stop together.
- **Loop that feeds itself**: two shops each set their price a little above the other's, and both prices keep rising.
- **Forgotten world**: machines wear out, clouds cover the sun, and roads are closed.
- **Doesn't grow**: one person checks every order by hand, which can't work with a hundred times as many.
- **Measure turned into the goal**: support is judged by closed tickets, so tickets are closed and the problems stay.
- **One part wins, the whole loses**: the warehouse packs once a day to save work, and every parcel leaves a day later.

To find more, take each message and ask: what if it doesn't come, comes twice, comes too late, or is wrong?

## Review it with the designer

Ask the designer to look for design mistakes, also when the run is clean. They find what no run can. "Is this right?" gets a yes, so make it easy to disagree:

1. **Show one piece**: a story, or a module with its messages. Quote the lines, and say what you guessed and what you suspect yourself, by the names above.
2. **Ask one or two questions about these lines**, such as:
   - Which line would never happen like this?
   - What happens between these two that is not here?
   - How would they know this at that moment?
   - Which word would nobody there use?
   - What usually goes wrong here?
3. **Correct it.** Say which mistake it was, change the structure behind the line, and look for the same mistake in the rest of the model.
4. **Run it again, and show what changed**, with anything the correction made worse. Then ask about the same piece again.
5. **Go on to the next piece** when the designer has nothing more to correct in this one. They decide when it is enough. Say which parts nobody has reviewed: silence is not agreement.

## The rules that make it work

**The data flow defines the system.** It is the messages that modules, people and devices send each other, in order, with the copies they carry. Each module can only act on what has reached it. The flow is written in the scenarios, so they are the design and not tests of it. Design the flow first, and let it show which modules there should be and what they have to know.

**The data formation says what things are.** Beside who tells whom, write down how each thing comes to be and changes: who does it, out of what, because of which message (`new`, `change`). Ask two kinds of questions about it. What is it: who makes it, is it still the same one after a change, the thing itself or only which one? When is it true: whose value of which moment does somebody act on, and can it have changed since? Everything a module has from another is a copy or an id, and whoever makes a thing owns it.

**The knowledge organization says what has to be understood, and by whom.** A `knowledge` block is an area of competence (warehousing, returns, card payments): what you have to understand to do that work or to deal with whoever does it. It often matches a module, and the places where it doesn't are worth a question: shared by several, translated by one, taken care of by nobody. Divide it by the work, not by the entities: what would a new person have to learn? Split where others need only a part, and keep together what changes together. Then say which blocks rest on which (`knows`); often an id is enough, and formulas count too.

1. **Modules are defined from the outside, never implemented.** For each module, write down what it takes care of (in words: what it decides, keeps or handles for the others), the part of the domain it knows, and the data it writes. Decisions are *played* in scenarios, as stories made of messages. If you find yourself writing an algorithm (slot picking, scheduling, matching), stop: write the example line with its values instead.
2. **Every decision is checked twice.** Constraints check whether the result is valid. The knowledge checks ask whether the module could have made that decision with what it knows.
3. **Constraints are checked, never enforced.** The runtime does not repair state. Devices do what they are told: a robot told to reach too far reaches too far, and the constraint reports it.
4. **Whoever makes a thing owns it, and only the owner changes it.** Others are sent a copy, or only which one it is (`id`), and ask the owner when they need to know more. The world owns physical facts; a module's own record of one is a `replica of` it, and the run measures its drift. A problem the run shows about this is a question for the designer: who should tell them, or is the data in the wrong place?
5. **State assumptions and open questions.** Do not invent domain policy silently. Write it in one short comment as an assumption, or as an open question when nobody has decided it, and say it in your answer.
6. **Only the world and devices touch a physical thing.** Where the system moves real things (parts, pallets, parcels), each is an `object` on the floor, and the system's record of it is an `entity`: a part's record and the panel with its label are two things. A module never names an object, not even by id: in the real system it would need a scanner or a camera, and that is a device that tells it. Devices find things by place (`RealPart at from`), as a gripper or a light sensor does. Where what really lies there and what the system believes differ is where the design is tested: a part moved by hand, a label read wrong, a part dropped.
7. **Problems come from interactions.** Look for locally reasonable decisions, made on partial or stale knowledge and contending for shared resources, that add up to a broken constraint. That is what scenarios should provoke.

## Process

1. **Find out how it really works.** Look up what can be looked up: the user's code and documents, and how real systems of this kind work. If the system already exists in code, the code is a source, not the design to copy: follow [references/existing-system.md](references/existing-system.md). Then **ask the designer** what no source says: a few questions about their domain and business rules that would change the design, each with your best guess. Start with the decision they are least sure about. Agree on the boundary, the modules and the few constraints that matter, and sketch as soon as one normal case can be told; problems and assumptions raise the next questions. A full interview ([references/grilling.md](references/grilling.md)) is for when they ask for one, or agree to your offer because the rules are unclear and costly to get wrong. If they would rather have you decide, assume, mark it, and go on.
2. **Sketch the system file.** What there is to know (`knowledge`: things, states, messages), modules with `knows` and `writes` (and `receives` and `sends`, once the stories have shown which messages there are), constraints, and devices only if something acts over time. Devices stand outside the knowledge blocks and say what they know (`knows`); objects stand outside them too. A device's moving parts that hold things are `element`s, and what can physically go wrong with it is a `fault`, with an `on` for it only if it has a sensor that notices. Keep it small, in the order given in [references/language.md](references/language.md) ("The order of a system file"). One short comment above each module says what it takes care of.
3. **Start with one or two common scenarios.** Each is a whole situation that somebody in this business would recognise, from how it begins to how it ends, with the things that usually go wrong in it: a card is refused, somebody never pays, somebody cancels too late. List the rarer cases in `history.md` as not modelled yet.
4. **Check, run, talk it through and revise.** Show the designer the lines of the story and ask about them, also when the run is clean: most real corrections come from that, not from the run. For each problem, decide whether it is a design flaw (offer ways out, and revise when the designer has chosen), a gap in the model, or a scenario mistake (fix it). **Keep surprising problems visible**: do not tune them away. In a model of a system as it runs today, a problem that is what the model is there to show can be declared as an `issue`, with what is wrong in its comment: the run then lists it under the issue, and new problems stand out. Ask the designer first; never use one to make a new design look clean.
5. **Review it without the runtime.** A clean run does not mean the model is right, so go through [references/mistakes.md](references/mistakes.md) and the questions in [references/design.md](references/design.md) before showing it to anyone.
6. **Report, and ask for a review** ("Review it with the designer"). Say what ran and what it showed, the design question each problem raises with options and their price, the known issues, and the assumptions and open questions. Lead with what the user has to decide. Show lines of the model rather than describing them.
7. **Then extend, a scenario at a time.** Once the designer has gone through what is there and it is corrected, suggest which case to add next and why: one that puts a decision under pressure, or that has really happened. Edge cases belong in the model; they come when the common ones are understood.
8. **Save the edits that shaped the design, not only the final version** (see below).

Put a model where the user keeps design documents, or in `design/<name>/` if there is no such place: `x.pulse`, `scenarios/*.pulse`, `history.md`, and the note for other readers (below).

## Save how the design changed

The final model shows what was decided. It does not show the work, or which assumptions broke on the way, and that is often worth more: the next person would make the same assumptions again. So the edits that shaped the design go into the model's `history.md`, without being asked, while the old lines are still at hand.

Write down an edit when it is fundamental (it moved a decision, an owner or a boundary), when it was not obvious at first, or when somebody reading the final model would ask "why not the simple way?". Leave out the rest: small fixes, renames that changed nothing else, questions that led nowhere. Several edits in a row on the same point are one entry, told from the first assumption to where it ended, and that entry may be rewritten while the point is still moving. A few entries that explain the design are better than a log nobody reads.

An entry says:
- what was there, with the wrong lines as they were;
- what was assumed, and why it seemed right;
- what broke it: a problem a run showed, or the designer's own words;
- what it became, and what was rejected.

Corrections by the designer are often the ones to keep, since no run would have found them. So are wrong versions that ran clean, and your own mistakes. When a settled decision is overturned later, say so instead of quietly replacing it: that an assumption broke is the point. List the important guesses nobody has confirmed yet. The current design is in the `.pulse` files and is not described here.

The form is free. One that works:

````markdown
### Corrected: the item is freed when the card is declined
```
PaymentProvider -> HoldRefused(DanOrder, "not enough money") -> Payments
```
**Assumed:** a declined card needs no answer, because the order simply does not go on.
**Broke:** in the run the item stayed reserved, and nobody else could buy it.
**Now:** a reservation lasts 30 minutes, then the order is refused. Rejected: freeing the item at once, since the customer may try another card.
````

## Help people who do not know Pulse

You, the designer and the next reader do not know the same things. Colleagues and other agents will find these files without having heard of Pulse.

**Leave a note.** With the first model in a project, put a `README.md` in the folder that holds the models (add to the one there, if there is one). Fill it in and keep it this short:

````markdown
# Design models

These `.pulse` files describe how <the system> is meant to work: its modules (the parts of the system), what each one takes care of, the constraints (rules that must hold), and scenarios (example situations) that can be run. They are a design, not code that is used in production.

Start with `<x>/<x>.pulse` (read the comments), then `<x>/scenarios/<the normal case>.pulse`. Why it looks like this is in `<x>/history.md`.

How to read and run them: https://github.com/scrimix/pulse#readme
````

If the model describes today's system and not a proposal, say that instead.

**Explain a model** when somebody asks what it means. Start with what the system does and what each module takes care of, in the words of their business. Then tell one scenario as a story, and say what went wrong in the run and why it matters. Explain a Pulse word (`knows`, constraint, drift) when it first comes up, and only if it is needed. Quote a few lines rather than the whole file. Do not redesign anything unless asked.

**Let the model explain itself, and comment little.** Names, messages and constraints should say it. A comment is one short sentence, only where they can't: what a module takes care of, what a scenario is about, what is wrong in an `issue`, an assumption. The player shows these to a newcomer first. When a comment has to be long, either the model doesn't handle something (a better name, a missing thing, message or constraint), so fix that, or it only needs shortening. Reasons and rejected options go into `history.md`.

## What to read

| File | When |
|---|---|
| [references/grilling.md](references/grilling.md) | when the designer wants to be grilled, or for how to ask a good question |
| [references/existing-system.md](references/existing-system.md) | when the system already exists in code |
| [references/language.md](references/language.md) | before writing or reading `.pulse` files |
| [references/design.md](references/design.md) | before cutting a system into modules, reviewing a design, or proposing a fix |
| [references/shop.md](references/shop.md) | before a first model: a complete example and how it evolved |
| [references/mistakes.md](references/mistakes.md) | before showing a model to anyone |

## Running models

The runtime is in the Pulse repository, and runs with Node 22.18 or later, without an install step. Adding the plugin's marketplace also put a copy of the repository on this machine. Find it once:

```sh
for d in "$PULSE_HOME" . "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/marketplaces/pulse"; do
  [ -f "$d/scripts/run-scenario.mjs" ] && (cd "$d" && pwd) && break
done
```

Then, with that path for `PULSE`:

```sh
node PULSE/scripts/parse-pulse.mjs  design/x/scenarios/y.pulse                 # errors, and problems seen before the run
node PULSE/scripts/run-scenario.mjs design/x/scenarios/y.pulse --all --brief   # or the name of one scenario
node PULSE/scripts/format-pulse.mjs design/x/*.pulse design/x/scenarios/*.pulse   # always name the files
```

Parse before running, and format after editing. Treat that copy as read-only: updating the plugin replaces it.

If nothing is found, the marketplace may have been added from a local folder: its `installLocation` is in `plugins/known_marketplaces.json` in the same configuration folder. Otherwise offer to clone `https://github.com/scrimix/pulse` and ask first. Without a runtime, still write the model, check it by hand, and **say plainly that it was not run**. Do not present expected findings as results.

## Looking at a run in the player

The player draws the data flow, plays a run message by message, and shows what each module knows. Its Code view shows the `.pulse` files themselves. It opens any folder of models and follows changes to the files, so never copy or link models into the Pulse repository for it.

The user runs it in their own terminal, so that they can start and stop it. Give them the command with the real path filled in, and do not start it yourself unless they ask:

```sh
node PULSE/scripts/play.mjs design          # the folder with the models, or one model
```

It prints the address (port 4317, or the next free one; `--port` picks one) and stops with Ctrl+C. **What is this?** at the top right tells a newcomer what Pulse is for. In a dev container, VS Code usually forwards the port when the address is printed in its terminal. If the page does not open: add `--open`, which opens it through VS Code, or forward the port by hand in the Ports panel. If `scripts/play.mjs` is missing, the copy of Pulse is old and the marketplace has to be updated.

Without a layout the player places the modules by itself. When the picture matters, write one (`x.layout.pulse` with a `diagram`).

## Colours in the editor

The skill comes with a VS Code extension: colours and Format Document for `.pulse` files (no checking while typing). When the user asks for it, run `sh <this skill's folder>/scripts/install-editor.sh`, also inside a dev container, and tell them to run **Developer: Reload Window**. The first time they get `.pulse` files to read, mention it once; do not install it unasked. Rebuilding a dev container removes it, and then it has to be installed again.

## Reading a run

Per scenario (`--brief` shortens the trace):
- **Trace**: messages, device actions, alerts and drifts in time order. The last event is the horizon (`end`).
- **Stories still waiting at the end**: a story waited for something a device never said. Ask who in the real system would notice.
- **Constraint violations**: `Constraint (kind) [key] start–end: detail`. An open end means it never recovered.
- **Errors**, before the run: the model is wrong as written (an unknown name, a value of the wrong type). Fix them first.
- **Problems seen before the run**: the design, read without playing it. `indirect` means that a knowledge block uses another that it does not say it knows. Judge the border before adding `knows`.
- **Somebody else's things, read or changed**: `OrderDesk reads AnnOrder.payment, which is Checkout's`. Who should send it, or be asked?
- **Known issues**: what each `issue` silenced, with the lines; what it names that did not happen; and an issue that silenced nothing. Is the problem gone, or did no scenario play it?
- **Stories that do not add up**: a sender named or said something it was not told, or a message does not fit the record. The message was still sent. Judge it: a missing message, or knowledge in the wrong module.
- **Status changes that do not fit**: a message reached a thing in a state it does not move.
- **Drift**: a module's copy disagreed with the modelled world. **Wrong copies used** are where it actually mattered.
- **Used after change**: a copy of another's thing was used after the original had changed, with who changed it and when. It can be expected, when the design refuses what is out of date; say which it is.
- **What each module has to know**, with the messages and data that make it so. A module that has to know everything, or a topic everybody has to know, is worth a look.
- **Data used by each module**: what it writes, and the copies it used. "unused" means over-knowledge, a scenario that does not exercise it, or a decision made without looking at what it depends on. Ask which before deleting the declaration.
- **Knowledge distribution**: for each thing, how many of its facts each module read or wrote.

## Pitfalls that cost time

- People are checked like modules: "names Dune1, which nobody told Ann about" asks how Ann found it. Play that step (somebody shows it, or they look it up) if it matters to the design.
- A device that only waits writes `wait until c;` (a belt until something lies on its entry). Name a long condition as a calculated `Bool` of the device, and a stuck story says it in those words.
- `X at place` is the one put down last there, and `none` if nothing lies there. An arm told to take what isn't there closes on nothing and says it is done: that is the real behaviour, and a constraint or a record's drift shows it.
- A fault is the world's, so a scenario says when it comes (`Robot does motorFails`), not a message. Play it with and without the sensor (`start { change Arm1 { vacuumSwitch: false; } }`) when who notices is the question.
- A device that emits messages is waited for: its line must have the values it really says. If a story is stuck, look in the trace for what the device said instead.
- Two stories waiting for the same words get them in the order the stories began.
- What a robot says when it puts something down is not that it is free. Wait for the message that says it is free before telling it the next thing.
- `after` starts a story when others are over. Do not type times you worked out from a run.
- A story's instances come into being with the next message. Declare one outside only if it is really there from the start.
- Copies are compared exactly. A copy of a continuously changing number drifts at every change, so read drift on numbers with that in mind.
- Deadlines (`if now() >= t.due then …`) are judged at events. A miss shows at the next event, the horizon at the latest.
- `φ for 30d` is true when φ has been true without a break for that long: `if l.status == Closed for 30d then …`. Like every deadline, it is judged at events.

## When the language falls short

Model how the system really works first: how the people and systems in that industry actually behave, where checks happen, what crosses each interface. Never time or shape a scenario around a language limitation; a model bent that way shows problems of the language, not of the system.

If the domain needs something Pulse cannot say (module roles with many instances, entity supertypes, waiting for whichever comes first, tolerances on copies), do not bend the model into something misleading. Model the smallest honest version, say what is missing as an open question, and, if you are in the Pulse repository itself, add it to the generalization backlog in `docs/design.md`. Prefer general primitives over domain keywords, and add one only when an example needs it.
