# Designing a system well

The main points (shape, level of detail, knowledge asymmetry, reality, correctness, noise, iteration, history) are in "Design guidelines" in [SKILL.md](../SKILL.md). This file has the details.

Guidelines for the design itself, not the notation. Each was learned by getting it wrong in a model and being corrected. They are questions to ask of a sketch, not rules to apply blindly: the designer may have a reason, and then the reason is worth writing down. What goes wrong when an LLM writes the model is in [mistakes.md](mistakes.md); a worked example is in [shop.md](shop.md).

Contents: 1 the real system · 2 things and names · 3 modules · 4 knowledge and data · 5 data flow and messages · 6 constraints · 7 failures · 8 scenarios · 9 fixing what a run shows · 10 comparing two designs

## 1. Start from how it really works

- Pick one real system and find out who does what, through what, in which order, and who pays. Its instructions for users and its contracts also list the failures that really happen.
- Include the parts that make the business work: the plan, the command that carries it out, and the measurement that says whether it happened. A result that nobody measures is known to nobody.
- Simplify by leaving things out, and say what you left out.
- Model what happens every day before the special case.
- Other organisations are systems of their own. You decide what you tell them, not what they do or keep. They may do everything the agreement allows, also when it does not suit you.

### Use the language to check against reality

A run only compares the model with itself. The constructs help with the rest, because each one makes you answer a question about the real system:

| Construct | Ask |
|---|---|
| `knowledge` | Do the people who do this work use these words, and mean this by them? |
| `entity` | Is it really one thing, or several under one name? Who writes down each value, and when? |
| `lifecycle` | How does it begin, go wrong and end? Can it get stuck? |
| `message` | Would they really tell them this, and how do they know it themselves? |
| `module` | Who is really responsible? Do they have what they need at that moment? |
| `replica of` | How old can it get, and who notices when it is wrong? |
| `constraint` | Who loses what when it breaks? Is it a real rule, or one we made up? |
| `device` | What can it really do and notice, and how long does it take? |
| `scenario` | Has this happened, or could it? What happened the last time? |
| `story` | Would somebody who does this every day tell it like this? |

Take the answer from a source or from the designer, and mark it as an assumption when you have neither. Then:
- Hold every problem a run shows against reality. If it can really happen, it is about the design. If it cannot, the model is wrong: find out how it really works before changing a line.
- Replay something that really went wrong, with its real values. If the model does not show the problem, something is missing from it. This is the strongest check there is, so ask the designer for such a case.
- Let somebody who does the work read the stories. They see in seconds what no run finds.

## 2. Things and their names

- Use the trade's own nouns. When several modules write fields of one thing, it is usually several things under one name. Give each its own name and one owner.
- Time is a field of a thing (a booking, a delivery), not a thing that modules share.
- One word, one meaning; one fact, one name. What was wanted and what came out are two facts, even when they are usually equal.
- Deciding what should happen and carrying it out are often two things with two owners: a plan and its execution, an order and its shipment.
- A name that could hold anything (`Manager`, `Optimiser`, `Data`) will hold everything. Name a module after a job, not a kind of software. A name must also say which of two similar roles is meant.
- When somebody questions a name, question the structure behind it too.
- Where a thing is in its life is one `status` with a lifecycle. Spread over several flags, nobody can say what state it is in.
- A number people talk about is a calculated field with one definition, not a sum hidden in a constraint.
- What is fixed at a moment is copied at that moment, so that later changes do not rewrite the past.
- Write a relationship that is real in the domain into the model, instead of leaving it in a name or in the reader's head. Signs that one is missing: a name made of other names (`NorthAt1245`: a command for one battery at one moment, so `Command[North, 12:45]`); a place in a list that means something; a calculation that keeps coming back (`start + i * 15min` is a quarter of an hour); the same steps or values in several places; a line that the designer has to explain ("that one belongs to this one"). To test it, imagine every name replaced by A, B and C: what can no longer be told was only in the names. For things that look the same, ask whether one has to change when the other does; if not, they are only alike and stay apart.
- Classify by function. Whatever moves or changes things in the world is a device, whether it is a machine or a person.

## 3. Cutting the system into modules

A module is worth having when it takes care of something, so that the others do not have to know about it. That can be a decision, a record that must be right, a part of the domain, or dealing with an outside party. Not every noun is a module: a part of the domain usually earns one when it has rules, records or a lifecycle of its own.

- To find modules, go through what the system has to take care of, and, if there is code, through its files. It sometimes helps to imagine a person in a role: what would they be responsible for, and what would they have to know? Where that feels forced, drop it.
- Compare the number with the size of the system. Two modules for a large product means that most of the design is hidden inside them; five to ten is common for a whole product. It is a hint, not a target: each one still needs a job of its own.
- Say in one sentence what it takes care of. An "and" in it often means two modules, above all when the two parts run on different clocks (a day ahead and by the minute) or change for different reasons.
- If a module only passes on or shows others' data, ask what the others would have to know without it, and which failures the model would no longer show. If the answer to both is nothing, it can go.
- Follow stages of the work or kinds of responsibility, not the organisation chart, screens or technical layers.
- Where a part runs (browser, server, device) says little about what it is for. If the modules are named after places to run and all the complexity is in the messages between them, you have drawn the transport. Ask what each side takes care of.
- Who gets to see or hear what is a decision too, often with rules about privacy and roles. Give it an owner instead of hiding it in the delivery.
- Look at the messages a module receives and sends. If they fall into groups that share nothing, it does several jobs. What holds the groups together is often one status that goes on too long.
- Look at what each module has to know. One that has to know every topic does several jobs. A topic that every module has to know is cut in the wrong place, or its messages carry too much.
- Check that a split really moves knowledge. A central planner divided into a planner and a helper still knows everything: the same problem under another name. Giving each stage its own decisions usually works better.
- Choices that depend on each other belong in one module, and that module must be told what the choice rests on.
- Splitting is not free. Between two modules there is now something one tells the other (what is available, what is done), and it can be old when it is used. Make it a named thing, and play the case where it is out of date.
- Algorithms (routing, matching, scheduling) stay out. Decide which module owns the result, and write an example result in the scenario.

## 4. Knowledge and data

`knows` is understanding: which concepts, states and rules are built into a module. `writes` is the data a module is responsible for. What it has of others' data are copies it was sent. They cost differently: shared understanding means modules change together, copies mean they can disagree at run time.

- Knowledge blocks have borders as well. A run checks what each module was sent, and takes the blocks as they are, so a warehouse whose stock is counted from whole orders runs clean. `knows` in a block shows it. When a block uses another without saying so, try these before adding it: keep only the id; move the thing to the block it belongs to; take apart a block that two others need for different reasons; let the story fill in a value instead of a formula that reaches into another's things. Add `knows` when the one cannot be understood without the other: an order without products.
- Every fact has one writer. If two modules want to write it, either it is two facts, or one should tell the other.
- An id is often enough. Whoever only passes a thing on, or acts on one number of it, need not understand it. But an id is knowledge too (`knows: id Order`): another company that takes a payment has no business with orders, so send it the payment's id.
- Every copy needs an answer to: who updates it, how late, and what happens when it is wrong? No copy is needed where the owner can be asked at the moment of deciding.
- A copy that records what was agreed (the products in an order) is right to stay as it was. A copy somebody goes on working with (the products in a cart) has to be checked before something is built on it. Decide which of the two each one is, and who checks. Somebody agreed to a value and it has changed since: refuse it and say why, keep to what was agreed, or hold the value for a while.
- A refusal says its reason, and the one who is refused needs a way to go on.
- A record of the physical world is always a copy. Nobody sees the floor; they know what sensors, machines and people told them.
- A place filled again says that something is there, not which thing. Know where identity really comes from.
- What is true, what somebody said, and what somebody concluded are three facts with three sources. An uncertain conclusion has a status: suspected, confirmed, ruled out.
- Two lists of the same thing, each right about what it was told, can disagree for ever if nobody compares them. Say who does, or that nobody does.
- For everything that can be deleted, ask what hangs on it, who owns that, and how they hear of it. Some of it goes too; a record of what happened (time spent, money paid) often has to stay.
- Remember what went wrong with a thing. A record that forgets a failure offers the same thing again, and it fails again.
- **A list that others rely on is a thing with an owner.** The desk sends the agent the trades of 14:30, and then one more is made. A list that is only a value in a message belongs to nobody, so nothing says that it changed, and the run cannot tell that the agent's is old. Give it a name and an owner, for one quarter (`entity QuarterTrades[quarter: Quarter] { trades: List<Trade>; }`) or for all of them (`entity TradeBook { trades: Dict<Quarter, List<Trade>>; }`, changed with `trades[14:30]: [T1, T2];`). Then using an old copy is reported as use after change. A cart is such a thing already: it is Ann's, and holds what she chose.

## 5. Data flow and messages

The data flow defines the system. The same modules with another flow are another design, so compare flows when you compare designs.

- Follow one case from beginning to end. Ask of each module: how does it find out, from whom, and is that in time?
- For every message: would this sender really tell this receiver, and through what? Often the sender writes it down in one place and the others look there.
- A message says what happened or what is wanted. It does not carry the receiver's internals.
- If a message drags foreign knowledge into a module, change the message, not the module.
- Who can send something shows who must know it. If the sender cannot know what the message says, somebody else has to send it.
- A request can be refused or time out. Give each answer a receiver who acts on it, or what was set aside for the request stays set aside.
- Noticing is not telling. One module sees that something is gone, while another starts work that depends on it. For every change, ask who is acting on the old state.
- Information that arrives after the decision does not count. Compare when it is known with when it is needed.

## 6. Constraints

- Start with the few whose breach really costs somebody. Name who loses what. No answer: leave it out.
- State the outcome that must hold, not the procedure that should ensure it.
- Do not invent numbers or deadlines. If one is needed, mark it as an assumption.
- It must be possible to break it. A value worked out from its limit can never exceed it, so nothing is checked. Write the decision as a value and the limit as a constraint.
- Before writing the formula, say what the rule means in real life, with what everybody in that business takes for granted. "No table is booked twice" was written without times, so the same table on Monday and on Friday was a double booking. No run reports that; it takes understanding of what a booking is.
- Check a promise twice: when it is made (is it backed by anything, counting what is already promised?) and when it is due (was it kept?). The first finds the bad decision, the second only its result.
- Slow or expensive is not broken. Keep optimization apart from what must hold.
- Make things wait for each other only where one really needs the other. "Prepare it beforehand" does not mean "as early as possible", and work that can go on side by side should.

## 7. Failures

- Keep a failed job apart from a failed system. One bad item goes aside and the rest goes on; a broken machine may stop everything. They need different answers.
- Work done by hand next to the system is expected, not a fault. Decide how the system hears of it.
- Ask what is left half done: after a restart, who finishes the move that was interrupted, and who knows where the thing is now?
- Partial success is a state too. If half can go ahead, say what the other half is now, and who still knows that they belong together.
- Say early that a promise cannot be kept. Others can often still help, and that is cheaper than failing at the moment it is due.
- Ask who notices. A step that waits for something that never comes waits in silence.

## 8. Scenarios

- A story is one continuous piece of behaviour, with one thing that starts it. A larger system is many stories side by side, joined by what starts them: a moment, the end of other stories, or a message from the world. For each, ask what starts it in reality.
- Start with one or two that are realistic and common. Ask what happens here in an ordinary week, and play that, through every module, from how things come into being to how they end.
- Put what usually goes wrong inside them: a card is refused, somebody never pays, the last one is wanted twice, a parcel is sent back. People meet in one situation, so their problems touch each other. One scenario per failure hides that, and nobody reads them all.
- Add more once the designer has gone through these and corrected them, one at a time, down to the rare and nasty cases. Until then, list those in `history.md` as not modelled yet. The top of the system file says what the system is. The scenarios are there to bring the system into the designer's head, and ten unread ones do not. To try out one change (a decision, its timing, somebody who is not told), change a line and run again; it does not have to be kept.
- Name a scenario file after its situation, and let it open on that situation, not on a long lead-up.
- Pick the accident that really happens, not the one that is easy to show in a run. Before blaming a person, ask what the thing itself does: nobody forgets the one parcel they came for, but a locker's door that is pulled open too hard bounces back and locks, and the code is used up. Then play what they do next: how do they get it back?
- Look where two decisions meet: the last one wanted twice, cancelling while the work is under way, the same capacity promised to two parties, a reservation that runs out.
- When two things race, play both orders. If the result is bad either way, the order is not the problem. If it depends on the order, ask what decides it in reality, and do not let the scenario choose silently.
- A scenario shows something about the design. One that only shows that a constraint works is a test.
- Keep the cast small and give each person a habit (the ordinary one, the one who is always late).

## 9. When a run shows a problem

First ask whether the problem exists in the real system, or only in the model. A missing message or connection may be a gap in what you wrote. Then offer the designer choices with their price, for example:

| Way out | What it costs |
|---|---|
| Tell whoever decides | The news can be late or lost; the receiver has to understand it |
| Let them look it up when deciding | They depend on the owner, and on its data |
| Move the decision to where the knowledge is | That module gets more to do and to know |
| Reserve first, confirm later | Reservations run out, and somebody has to free them |
| Let it happen and make it good afterwards | Somebody has to notice, and somebody pays |
| Accept the risk | Write down who agreed, and why it is rare or cheap |

Do not stop at the first change that turns the run clean. Look where the problem went. Often it has only moved: one part knows less, and another now knows more. Tell the designer what the change gave up.

## 10. Comparing two designs

Run the same scenarios on both, and look at:
- which constraints break, and after which mistake;
- how many topics each module has to know, and how many modules know each topic;
- which copies exist, and how old they can get;
- what would have to change if a likely thing changed (another partner, a second site).

Fewer topics per module is a hint, not a score. A design with one more topic can be better because its modules have clearer jobs.
