# Sprint 4: Copies and ids

**Goal.** The language knows, for every value, whether it is a copy or only which one, who made it and when. Hidden live values are gone, and stale copies, changes by somebody else and reads through an id are found by the compiler or the run, without declarations. The shop is remodelled on it.

**Status.** built 2026-12-18, to be reviewed by the designer; S4.9 to S4.12 are open. All tests pass.

## What was agreed

1. **Everything is a copy or an id.**
   - **A copy:** a field that holds a whole thing (`Product`) holds a copy, made when the field is set. It is the holder's own data and can be read at any time. It goes stale when the original changes after the copy was made.
   - **An id** (`id Product`) is a label on a box: which one, not what is in it. To know what is in it, somebody asks the owner, in a message.
2. **A formula uses only the thing's own data**: its fields and the copies it holds. It never follows an id. A calculation is written once: `Cart.total`. An order holds a copy of the cart, so its total is the cart's formula over that copy.
3. **A `new` or `change` line says what it sets, and to what.**
   - It sets every field it changes, with its value. Nothing is implied: today, a list field `from` a message gets one more entry without saying so.
   - It uses only what the maker holds: its own things, the copies it was sent, and ids. Naming what it knows only by id is an error ("Dan only knows which Lamp, not what it is").
   - `from M` means the message caused it. Without `from`, it is the maker's own decision.
4. **Whoever makes a thing owns it.**
   - **Only the owner changes it.** Others get a copy in a message, or its id.
   - **The compiler checks this:** a change by anybody else is an error. A module's `writes:` is checked against what it makes and changes in the scenarios.
   - **People and devices** declare nothing: what they make is theirs.
5. **A stale copy is found** from data formation alone:
   - **Statically:** a holder keeps a copy of a kind that a message can change, and no message brings the holder a new copy.
   - **In a run:** a copy is used after its original changed (told in a message, or copied into a new thing), with both values.
6. **Removed:**
   - **The second-look check and `until`.** The "answer" heuristic guessed which message replies to which.
   - **`reads:`.** Looking something up is a message to the owner.

**The shop, as real shops do it:**
- **The cart is the customer's.** It is made at the first add, from the product Catalog showed.
- **The order is made from a copy of the cart** sent in `PlaceOrder`, which freezes the price.
- **The cart is emptied when the payment succeeds** (`OrderConfirmed`). That is what WooCommerce and Shopify do. Magento empties it when the order is placed, and shops add code to bring it back after a failed payment.

## Tasks

| Id | Task | Status |
|---|---|---|
| S4.1 | `docs/design.md`: "Copies and ids" replaces the parts of "Copies and drift" and "Data formation" it changes. Rejected alternatives and why: `becomes`, `as of <message>`, a `Line` type, reads in formation lines, total carried in a message | done |
| S4.2 | Runtime: a whole-thing field holds a copy, made when it is set; the trace says what it copies and when | done |
| S4.3 | Compiler: a formula that follows an id, or reads another thing's fields, is an error | done: a formula that follows an id is a model finding; reading another owner's thing is found by the run |
| S4.4 | `new` and `change` set fields explicitly; a value uses only what the maker holds (static error otherwise). **Decision:** how to write a list change (proposed `items: items + [Lamp]`, `items: []`) | done: `items: items + [x]`, `items: []`, and `{ ...AddProduct; }` (the designer's idea) for the fields of the same names |
| S4.5 | Ownership: the maker owns; a change by anybody else is an error; `writes:` checked against makers and changers | done |
| S4.6 | `reads:` removed; lookups become a request and an answer to the owner. Plain messages first; a short form only if models get noisy | done, plain messages |
| S4.7 | Stale copies: the static finding and the run finding, in the Problems tab and the text report. The second-look check, `Run.rereads`, `until` and `Run.locks` removed | done |
| S4.8 | Shop remodelled, one scenario first (`ann-buys`), reviewed by the designer, then the other three. `history.md` says what was wrong and why. **Decision:** what Checkout does with a cart whose prices are old: take them, or ask Catalog and refuse | built, all four scenarios at once; to review. **Decided, for review:** Cara sees her cart again before she orders (the lamp is shown anew), so she pays the new price |
| S4.9 | Energy, healthcare and furniture under the new rules; each `history.md` notes what changed | partly: converted to the new syntax without changing the design; what the new rules find is pinned in `test/domains.test.ts`, the redesign is open |
| S4.10 | Player: problem texts for the new errors; data flow and trace show requests to an owner and the copies made | partly: problem texts for "not its own", owner and stale copies; requests to an owner are not shown apart |
| S4.11 | Help, README, the skill and `AGENTS.md`. Wording agreed with the designer before editing | todo; only made the examples valid (no `reads:`, no field `from`, a scan and a box take the parcel's id) |
| S4.12 | VS Code extension: highlighting and formatting for what changed, then rebuilt | todo |

**Order:** S4.1, then S4.2 to S4.5 together with the shop's first scenario (S4.8), since the shop is the case that drives them. Then S4.6, S4.7, the remaining scenarios and models, and the views and texts last.
