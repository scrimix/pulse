# Grilling the designer

Real systems, documents and code show how such things usually work. Only the designer knows how *this* business works: its rules, exceptions, promises, and what it would rather lose. Much of that is in nobody's documents, and people do not mention it, because to them it is obvious. So ask.

How much depends on the person and the risk. A few good questions are the normal amount. Keep asking until the answers hold together only when they want to be grilled, or agreed to it. The advice on how to ask holds for both.

## How to ask

- **Look first.** Do not ask what the code, the documents or a public source can answer. Say what you found and ask whether it holds here.
- **One question at a time**, the one that the most other answers depend on. Wait for the answer; it usually changes the next question. If several are small and independent, they can go together.
- **Ask about a case, not a concept.** "Ann cancels while the parcel is being packed. Who finds out, and who pays?" gets a rule. "What is your cancellation policy?" gets a slogan.
- **Offer your best guess** with each question, and what follows from it. Correcting a guess is easier than starting from nothing. Say that it is a guess.
- **Use their words, and plain ones.** Explain a mechanism in a sentence when the question needs it. Ask what a word means when two people could read it differently.
- **Do not accept a vague answer.** "Usually", "it depends", "the system handles it", "that never happens": ask when not, on what, who exactly, and what happened the last time.
- **Push back** when an answer contradicts an earlier one or a run. Put the two side by side and ask which is true. Be hard on the design, not on the person.
- **Take answers apart.** One answer often covers two cases. Say back what you understood, in a line or two, before building on it.

## What to ask about

Follow one case from beginning to end, and ask where it turns. Pick what matters here; this is not a form to fill in.

| About | Questions |
|---|---|
| Purpose | What goes wrong today, or what must become possible? Which decision are you least sure about? |
| The normal case | What happens a thousand times a day? Who starts it, and when is it over? |
| Decisions | Who decides this, and what do they look at? Could somebody overrule it? What if they decide late? |
| Knowledge | How does this person or module find out? How old can it be? Who notices when it is wrong? |
| Ownership | Whose record counts when two disagree? Who may change it, and until when? |
| Rules | What must never happen? Who loses what when it does? Is it law, contract, or habit? Where does this number come from? |
| Exceptions | Who gets treated differently? What is done by hand, or over the phone? |
| Failures | What if they say no, or never answer? What is left half done? Can it be undone, and who pays? |
| Two at once | What if both want the last one? What if it is cancelled while somebody works on it? |
| Others | What do partners promise, and what do they refuse? What may they do that does not suit you? |
| Change | What is likely to change in a year? What have you tried that did not work? |

## Grill with the sketch

Do not finish the questions before showing anything. Talk stays vague; lines of a model do not.

1. Ask until one normal case can be told from beginning to end, often a handful of questions.
2. Sketch it, show the story lines, and ask what is wrong with them. People correct a wrong line faster than they describe a right one.
3. Run it. Every problem, open question and assumption is a candidate for the next question: "nobody tells the warehouse about this; how do they find out?"
4. Put each answer into the model, and play the case that would prove it wrong.

## Keep track

- A rule the designer gave goes into the model as a constraint, a status, a story line or a module's comment.
- What you assumed stays marked as an assumption until they confirm it, and what nobody knows as an open question.
- An answer that overturned an assumption and shaped the design goes into `history.md`, in their words.

## When to stop

Stop when the next answers would no longer change a module, an owner, a rule or an important scenario. Then list what was decided, what is assumed and what is open.

Stop earlier when they want to: "I don't know" is an open question (and worth asking who does know), and "you decide" or "just build it" means choose, mark it for review and go on. Do not ask the same thing again in other words.
