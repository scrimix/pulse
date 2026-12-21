# Mistakes an LLM makes in a model

A clean run does not mean the model is right. A run only marks what does not fit inside the model; a made-up system can be perfectly consistent. Nearly all of these were made in real models, and most ran without a problem. People who knew the domain saw them in seconds.

## Making things up

**An invented process**, because it sounds right. This is the most common one; how to resolve it is in [SKILL.md](../SKILL.md) ("The most common: it doesn't match reality"). **Do:** follow one real system, read its own instructions, and name the sources in `history.md`. Writing from memory gives the right shape and wrong details.

**A field that exists only so a constraint can be written**, such as "what is really true" when nobody has that data. **Ask:** who wrote this down, where, and when? No answer: the field goes.

**An actor or a delay added to produce a failure.** **Ask:** would this role exist if the failure were not wanted? Real failures are in the contracts and instructions.

**A model built around one problem.** It shows the point and nothing of how the business works. **Ask:** would somebody who does this for a living recognise their day?

**A guess that is not marked as one.** Merging two systems, the order of two steps, a number. **Do:** list it as an assumption, also when it seems obvious.

**A gap in the model taken for a fact about the world.** "It cannot get there", because no connection was written down. **Ask:** is it impossible, or only slow, or only missing here?

## Silencing problems instead of answering them

**Adding a receiver** because the run says nobody told X:

```
Clerk -> RequestApproved(AnnRequest) -> Ann, Finance, Manager, Archive     // wrong: nobody writes to them all
Clerk -> RecordApproval(AnnRequest) -> Register                            // the others look it up there
```

**Ask:** how does X really find out?

**Declaring an `issue` to make a run clean.** An issue writes down a problem that is the point of the model, such as how a system works today. **Ask:** did the designer decide that this one is known, and does its comment say what is wrong?

**Deleting what the run calls unused.** A seller who never looks at what is available is a gap in the decision, not a declaration too many. **Ask:** should it have been used here?

**A second message for the same fact**, with the same fields, to get around a problem the run showed. **Ask:** does anybody act differently on the two? A comment that defends a design is a sign the design is wrong.

**Explaining a problem away.** If the tool seems wrong, find out why; it may be pointing at a value that came from nowhere.

**Working out a decision from its limits**, so that it can never break them. The run turns clean because nothing is checked any more.

**Changing the inputs so that a scenario still shows something.** It can be right, but say so.

## Skipping the hard part

**Talking to a module because it is the only one of its kind.** The model has one `Supplier`; the world has hundreds. **Ask:** which one, who chooses it, and how do they find it? That search is often the hard part.

**A module that knows without being told**, as if it had eyes. **Ask:** which message or reading brought it this? The same goes for a price, a total or a status that a line simply quotes.

**The result typed into the scenario.** "20 are missing", when nobody counted. **Ask:** who measures this, and who compares it with what was agreed?

**Commands at times and sizes worked out by hand.** They hide the module that should have decided them. **Ask:** who decides this, and on what?

**Starting in the middle.** Records, accounts and carts that simply exist. **Ask:** how did this come to exist, how is it corrected, and how does it end?

## Mixing things up

**What somebody says, written as a fact.**

```
Ann -> PumpIsBroken(Pump1) -> Workshop                                     // wrong
Ann -> ReportProblem(AnnReport, "it hums and gives no water") -> Workshop
Workshop -> TellSuspicion(Pump1Fault, WornBearing) -> Ann                  // what the workshop thinks
```

**Ask:** whose words are these, and could they be wrong? Give what is said and what is concluded a place each.

**Two kinds of trouble treated as one**, because they came up in the same answer: a failed job and a broken plant. **Ask:** what stops, and what goes on?

**One after the other, where only one step needs the other.** **Ask:** what exactly is this waiting for?

**Two systems merged into one module**, because they belong to the same owner. **Ask:** are these separate in reality?

**A catch-all thing** (a time slot, a row, a file) that holds the numbers of several modules. Splitting who writes which field does not cure it; the things need their own names.

**Arguing from what something is instead of what it does.** A person who moves things is a device in a model, like a robot arm.

**A vague name.** `MakeOrder` from the cashier to the barista: placing an order, confirming it or preparing it? **Ask:** what exactly is being said here, and would the reader know it from the name alone?

**One thing standing in for another.** `Carl -> BringParcel(Ann) -> LockerService`: Ann is not a parcel, and the model had none. It ran clean. **Do:** read every story line aloud as a sentence. If it is odd ("Carl brings Ann", "the door closes itself"), a thing is missing or the wrong one is speaking.

**A comment that does the model's work.** Three lines above a declaration say what its name, a message or a constraint should. **Ask:** what is the model not handling? Nothing: cut it to one short sentence, or remove it.

## Wrong size

**The clever mechanism instead of the system.** Synchronising, queues or retries are the interesting part of the code, so the model becomes one thing, a sender and a receiver, with a rich protocol between them. It runs, it even finds races, and what the system is for is missing. **Ask:** which things would its users name, and are they here? Of the mechanism, keep what changes a decision: who records what, who is told, and how old it can be.

**Many small examples instead of one real case.** Each looks fine, and none shows how the parts meet. **Do:** follow one case through every module, with more than one thing going wrong on the way.

**A module or a field that nothing depends on.** **Ask:** what goes differently without it? Nothing: remove it. Or, more often, its real job was given to somebody else by mistake.

**The special case instead of the common one.** **Ask:** what happens here a thousand times a day? Start there.

**A module that does everything**, because its name allowed it.

## When the designer corrects you

- Fix the structure, not only the line they pointed at. A question about a name or one odd message is usually about the design behind it.
- Do not defend the model first. Ask what is true in their world.
- When one answer covers several things, take them apart before building on it.
- If the correction shaped the design or was not obvious, save the wrong version and what broke it in `history.md` (SKILL.md, "Save how the design changed").
