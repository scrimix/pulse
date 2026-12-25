# Pulse language reference

A model is a folder:

| File | Holds |
|---|---|
| `x.pulse` | `system X { … }`: what there is to know (things, states, messages, devices), the modules, and what must hold. No instances, no coordinates, no data flow. |
| `scenarios/*.pulse` | `scenarios for "../x.pulse" { scenario … }`: who and what is there, and the data flow as stories, with real values. |
| `x.layout.pulse` (optional) | `layout X { … }`: the `diagram` (where the player draws each module), and for a system with a floor the equipment, its timing and the logical `map`. Found beside `x.pulse`. |

`//` comments. A comment right above a declaration is its doc: one short sentence, and none where the name already says it. Above a module, it says what the module takes care of. Format with the formatter, not by hand.

## The order of a system file

From what a reader needs first to what they need last. The language does not require it:

1. What the system is, in a comment of a line or two above `system`.
2. `unit`s, then what there is to know: the `knowledge` blocks, each after the ones it rests on where possible.
3. The modules.
4. The constraints, most important first.
5. Known issues, if there are any. They come last: they say where today's system falls short of all the above.

## A complete small model

```pulse
system Shop {
  unit EUR;

  // What is sold, and for how much.
  knowledge Products {
    entity Product { description: Text; price: EUR; }
    message ShowProducts { products: List<Product>; }
  }
  // Orders, and how far they are.
  knowledge Orders {
    knows: Products;

    entity Customer;
    entity Cart { items: List<Product>; total: EUR = sum(x in items: x.price); }
    entity Order { cart: Cart; note: Text?; total: EUR = cart.total; status: lifecycle; }
    lifecycle Order { Placed -> Accepted on OrderConfirmed; }
    message PlaceOrder { cart: Cart; }
    message OrderConfirmed { order: id Order; }
  }
  // A payment by card. It says nothing about orders.
  knowledge CardPayment {
    entity Payment { total: EUR; status: lifecycle; }
    lifecycle Payment { NotAsked -> Asked on HoldMoney; Asked -> Held on MoneyHeld; }
    message HoldMoney { payment: id Payment; total: EUR; }
    message MoneyHeld { payment: id Payment; }
  }

  // Decides what is sold, and shows it.
  module Catalog {
    knows: Products;
    writes: Product;
    sends: ShowProducts;
  }
  // Takes orders and decides when they are final.
  module Checkout {
    knows: Products, Orders, CardPayment;
    writes: Order, Payment.total;
    receives: PlaceOrder, MoneyHeld;
    sends: HoldMoney, OrderConfirmed;
  }
  // Another company: it is never told about orders.
  module PaymentProvider {
    knows: CardPayment;
    writes: Payment.status;
    receives: HoldMoney;
    sends: MoneyHeld;
  }

  // Nobody orders for nothing.
  constraint OrderHasItems {
    kind: obligation;
    formula { forall o in Order: count(x in o.cart.items) > 0 }
  }
}
```

```pulse
// Everything goes right.
scenarios for "../shop.pulse" {
  // Ann buys a lamp.
  scenario AnnBuysALamp {
    run until 1h;
    Customer Ann;
    Product Lamp { description: "a desk lamp"; price: 80; }

    story Order at 10min {
      Catalog -> ShowProducts([Lamp]) -> Ann
      new Cart AnnCart by Ann { items: [Lamp]; }
      Ann -> PlaceOrder(AnnCart) -> Checkout
      new Order AnnOrder by Checkout from PlaceOrder { cart; }
      new Payment AnnPayment by Checkout { total: AnnOrder.total; }
      Checkout -> HoldMoney(AnnPayment, AnnPayment.total) -> PaymentProvider
      PaymentProvider -> MoneyHeld(AnnPayment) -> Checkout
      Checkout -> OrderConfirmed(AnnOrder) -> Ann
    }
  }
}
```

## Copies and ids

The rules that the rest follows from:

- **Everything is a copy or an id.** A field of a whole thing (`cart: Cart`, `items: List<Product>`) holds a copy, made when the field is set. It belongs to its holder, can be read at any time, and is old once the original changes. `order: id Order` says only which one. To know what is in it, ask the owner in a message. Things of the world (devices, nodes, objects) are not copied: a field that names one points at it.
- **Whoever makes a thing owns it, and only the owner changes it.** A module lists what it makes or changes under `writes`; a person or a device declares nothing. A status can have a writer of its own (`writes: Payment.status;`): it is moved by messages.
- **There is no looking into another module's data.** It asks the owner in a message and gets an answer, or is sent a copy. The same goes for people: copying a thing one was never sent is an error.
- **A formula uses only what its thing holds**: its own fields, the copies in it, and the things its owner made. It never follows an id. A formula in the system file uses its own fields by their names (`left: Number = supplied - reserved`), and cannot name a thing of a scenario (`North.limit`): it goes through a field, or through every one of a kind (`b in Battery`). Constraints may look through everything.
- **The owner sees its thing as it is now; everybody else uses the last copy they were sent**, or took without being sent it (which is reported), also in a later story.
- **A copy kept as a record is fine when old.** An order says what was agreed, and is not changed afterwards. A thing that is changed, such as a cart, is used as if everything in it were current. When it is used while a copy in it is old, the run reports **use after change**: what was copied and when, who changed it, and who used it. A number worked out from an old copy uses it (`Order(5 MW - Look.trades.total)`), but only what it was worked out from: another field, or another quarter of a `Dict`, may be old. A number worked out in time and kept in a field is a decision made, and is not reported. Ways out: ask the owner again before relying on it, refuse what is out of date and say why, or hold the value for a while.

Before adding `id Order` to a message, ask whether that module should hear of orders at all. If not, turn it around: whoever asks for something keeps its id (`Order.payment: id Payment?`), and whoever is asked never learns what it is for.

## System file

- **Types**: `Number`, `Length`, `Time` (a moment), `Duration`, `Interval`, the model's units, `Bool`, `Point`, `Path`, `Text` (in quotes), `Node`, `Location`, `Entity`, `Device`, `T?` (can be missing: `none`), `List<T>`, `Dict<K, V>` (a value for each key: `stock.at[Left01]`), `Range<T>` (`1 MWh .. 6 MWh`, both ends in it: `limit.min`, `limit.max`), tuples `(Length, Length)`. `?` belongs to what it follows: `List<MWh?>` is a list in which a value can be missing, `List<MWh>?` a list that can be missing. `type Name = Text;` is an alias, `type Lining { … }` a record, `enum Side { left, right }` a choice.
- **Intervals**: `period: Interval` is any, written with both ends: `12:53..13:20`, `calledAt + 8min .. calledAt + 35min`. The end is not in it. `type Quarter = Interval every 15min;` (or `Interval every 8h from 6:00`) is one that sits on a split, written by its start: `quarter: 12:45`. `q.start`, `q.end`, `q.length`; with a split also `q.previous` and `q.next`; `Quarter(t)` is the one a moment falls in. A bare `14:30` is a moment and has no `previous`: a scene that needs the quarter says so, `scene Bid(q: Quarter)`, or uses `Quarter(q)`, which works for both; `t in q`, `q in period`; `overlap(period, q)` is how long both last together. In a formula `map(q: Quarter, i in evening: …)`, also with `sum`, `count`, `forall`, goes through the quarters that have a part of an interval. Use these instead of a list with `start + i * 15min`, and instead of an entity for a quarter: it is a value, nobody makes it.
- **A value for each key** is a `Dict`: `entity Schedule { power: Dict<Quarter, MW>; }`, written `{14:00: -1, 14:15: 2}` in a field or a message. Any value can be a key; a name of a loop goes in brackets, `{(q): 1}`. `power[14:15]` reads one entry, `none` where there is none, and `change Mine by Agent { power[14:15]: 3; }` changes one and leaves the others. `dict(q: Quarter in evening: e)` works one out key by key, as `map` does a list. `x in sold` goes through the values of a `Dict`, and `q: Quarter in sold`, with the type of its keys, through the keys, in every formula with an `in`: `dict(q: Quarter in filled: sum(s: Side in filled[q]: if s == sell then filled[q][s] else -filled[q][s]))` is what was sold less what was bought in each quarter, and no missing side is read. `sum` of dicts adds them key by key. `a.power + b.power` and `-` put two together key by key, and an entry that only one of them has goes in as it is (with `-`, negated if it is the second's). `==` is broken where any key differs, and the run says at which. A message with a `Dict<Quarter, …>` says which quarters it is about: `change Traded[14:15] by Trades from Filled` is right if `Filled` has an entry for 14:15. A list where a `Dict` goes is an error: its items have no key.
- **A thing can be a list**: `entity Orders[run: Time] = List<Order>;`. Made with `new Orders[13:02] by Agent = [ … ];`, sent whole as `SendOrders(Orders[13:02])`, and used as a list in every formula: `sum(o in Orders[13:02]: o.power)`, `Orders[13:02][0]`, `length(…)`, `T1 in …`. `change Orders[13:02] by Agent = self + [T3];` adds to it, and `= [];` empties it. Other fields go in braces after it, where it is declared and where it is given: `entity Staged[minute: Time] = List<Trade> { state synced: Bool = false; }`, `change Staged[13:02] by Agent = self + [T3] { synced: true; }`. Its own formulas say `self`: `total: MW = sum(t in self: t.power);`. Reports call what it holds `Orders[13:02].list`. Only a `List`, not a `Dict`.
- **A record** (`type Order { side: Side; power: MW; cost: EUR = …; }`) is written `{ side: buy; power: 1; }`, in a field and in a message, with `;` and not with commas: those make a `Dict`. Every field needs a value unless it is `T?`, and a calculated one is never given. Whole things in it are copies, as in an entity.
- **`none` is not 0.** `none`: nobody said, or there is no such thing. 0: somebody said zero.
  - Where it comes from: a field `T?` that was not given, a key that a `Dict` does not have (`sides[sell]`), a thing that is not there (`Command[North, 5]`), `first`, `last`, `one`, `min` or `max` of nothing.
  - `+ - * /`, and a `sum`, `min` or `max` with a `none` in it, give `none`. `< <= > >=` with `none` are false. `none == 0` is false. The `sum` of an empty list is 0.
  - When a line of a story works something out with `none`, the run reports it. In a constraint or a calculated field it does not, so write there what `none` means.
  - Say what it means where you use it: `(if sides[sell] == none then 0 MW else sides[sell]) - sides[buy]`, or write the 0 into the `Dict` when it is made.
  - Two whole dicts are different: `{buy: 1} + {sell: 3}` is `{buy: 1, sell: 3}`. It puts entries together, and reads no missing one.
- **Units**: `unit MW;` is a new one, `unit MWh = MW * h;` is made of others, `unit MW = 1000 kW;` is a number of another (make the larger of the smaller). `EUR / MWh` (for energy) and `EUR / MW / h` (for power kept ready) are different: comparing them, or multiplying one by what belongs to the other, is an error. Compare what each costs for a time: `price * 1h`. Count power kept ready over time as `MW * h`. Types can combine them: `price: List<EUR / MWh>;`, `speed: cm / s;`. They convert by themselves: `power * 15min` is an energy, `charge / power` a `Duration`, so no `* 3600` or `/ 4`. A number written into a field, a message or a list is in the unit of that place (`capacity: 6;`) or has its own (`6 MWh`); in a formula it needs one (`missing <= 0.01 MWh`), except 0. Errors: adding, comparing or sending what does not fit, two moments added, `floor` of something with a unit. `Number` is for counts and what is not decided yet: give a quantity its unit as soon as you know what it measures. `unit cm = Length;` names the unit of the floor plan.
- **`knows`** is understanding built into a module, or a device that stands in the system: knowledge blocks, or `id Order` for only which order. Sending or hearing a message requires the knowledge it is defined in, and a whole thing also requires knowing what it is. An id requires knowing that there are such things, also an id inside a thing that is sent whole. What is missing is a `must-know` finding: send less, or accept that the module knows it.
- **A key**, `entity Command[battery: id Battery, hour: Number] { power: MW; }`, says what identifies it, like a composite key of a database: at most one for each combination. Write `new Command[North, 3] by Planner { power: 2; }`, then `Command[North, 3]` wherever a name can stand. The fields in the brackets are filled from them and never change. A formula looks it up by values, `Command[c.battery, c.hour - 1]`, and gets `none` where there is no such thing. With a part of the key, a key by name or a range it gets a list, sorted by the key: `Command[North]` (all of North's), `Telemetry[minute: 14:40]`, `Telemetry[North, 14:36..15:00]` (either end can be left out: `14:36..`). A name must be one of the key's fields, and after one, every key is named. Where a range over a split has a gap, the run says which one is missing when a party reads it. A second one with the same key is reported by the run: a problem of the design. A key is a thing, a choice, a `Number`, a `Text`, a `Time`, or a type with a split (`Command[North, 12:45]`). Use it for what there is one of (one stored record per part, one command per battery and hour), and ask the designer: may there really be only one? What can happen twice keeps a name of its own. `change Command[North, 3] by Planner from Metered` needs the whole key in the message, under the same names and types (`Metered { battery: id Battery; hour: Number; }`), its own or those of the one thing or record in it that has them (`EnterTrade { trade: Trade; }`, and a `Trade` has the `quarter`), and the run reports a message about another one.
  - In a story a key can come from a message said before it there: `new Energy[q, CheckPower.direction] by Validator { … }`, also in `change`, in `from`, as a choice: `if EnterTrade.side == sell then Generation else Consumption`, and from a record in the message, also a calculated field of it: `Free[Enter.order.side]`. Whoever makes or changes the thing has to have heard the message. It is worked out before the run, so a key that depends on what happens in the run (a sum, a field that a story changes) is an error.
- **A knowledge block has `knows` too**, first in the block: `knowledge Orders { knows: Products, id Payment; … }`. It may use its own things and those of the blocks it names; `id Payment` allows only which one, `Order.total` only that field. Nothing is passed on: a block that holds a whole order, which has products in it, has to know `Products` as well. Anything else it uses is an `indirect` problem: a type, a calculated field, a rule, a message that a device says or that moves a status. Constraints outside the blocks see everything. An `indirect` problem is a border to judge, not a line to add: see [design.md](design.md), section 4.
- **A module for each**: `module Monitor[site: id Site] { … }` is one module for each site of the scenario, written `Monitor[North]`. They all know and write the same, and the reports count them as one. Each makes, changes, reads and is told only its own site's things: those with the site in their key, or in their one field of that kind. The run reports `Monitor[North] makes Telemetry[South, 14:31], which is South's`. It knows its own site, so a message it changes a thing from need not say it. A plain `Monitor` there is an error: say which.
- **`writes`** is the data a module is responsible for, by thing (`Order`) or field (`Payment.total`). One writer each.
- **`receives`** and **`sends`** (optional) list every message the module can be told or can tell, in any scenario, without who is at the other end. Actions of devices count as messages to them. Errors: a message a story plays that the module does not list, and a listed one that no scenario of the system plays (add the scenario, or drop the message). Listed messages count for `must-know`, so it can be checked before anything is played.
- **Statuses**: `status: lifecycle;`, at most one per entity, with the moves in `lifecycle Kind { A -> B on Message; }`. It starts in the first state. A message in the wrong state still moves it, and is reported.
- **Calculated fields**: `name: T = e` without `state` is always `e`, and nobody writes it. Use them for numbers people talk about. In a copy they are worked out from the copy, so an order's total stays what it was when a price changes later.
- **Starting values**: `state reservedUntil: Time = now() + 30min;` is worked out once, when the thing is made.
- **Bounds**: `state charge: MWh in lowest..capacity;` (the ends are values or the thing's own fields) is a constraint on each thing of the kind, named `Battery.charge`: physical, for an entity quality. The run checks it and never keeps the value inside.
- **What can be missing is said in the entity** (`note: Text?`). Every other field needs a value when the thing is made. A list starts as `[]`.

```pulse
entity Stock {
  product: id Product;
  supplied: Number;
  reserved: Number = sum(p in Packing where p.status == Held: count(x in p.items where x == product));
  left: Number = supplied - reserved;
}
constraint NotOversold { kind: resource; formula { forall s in Stock: s.left >= 0 } }
```

- **`replica of`**: a module's own record of a fact about the world. The run measures its drift: `canGive: MW replica of battery.canGive;`. The module changes it when a device tells it something.

## Making and changing things

A `new` or `change` line says everything it sets: nothing is filled in without the line saying so.

```pulse
Mia -> AddProduct(80 EUR, "a desk lamp") -> Catalog
new Product Lamp by Catalog from AddProduct { price; description; }       // taken from the message
Mia -> SupplyDelivered(Lamp, 10) -> Warehouse
new Stock LampStock by Warehouse from SupplyDelivered { product; supplied: SupplyDelivered.quantity; }
Mia -> ChangeProduct(Lamp, 95 EUR, "a desk lamp") -> Catalog
change Lamp by Catalog from ChangeProduct { price; }                      // the same lamp
change AnnCart by Ann { items: self.items + [Chair]; }                    // `items: [Chair]` would throw the rest away
```

- `price;` takes the field of that name from what the line is made `from`. `price: AddProduct.cost * 1.2;` says which value, or works one out. With several sources, or none, every field is written out with its value.
- A value can use the thing's own fields, also calculated ones, as `self.`: `np: self.traded`. A bare name there is a thing, a choice or a loop's variable, never a field. All are read before any is given, so a `change` sees the old values, and a `new` only the key and the defaults.
- **`by`**: who does it: a module (`Monitor[s]` for one of a module for each), a person or a device. **`from`**: the message that caused it, which the maker must have heard, or the thing it is made out of. Without `from` it is the maker's own decision.
- A decision says what it was made out of, and its outcome: `new Sale AuctionSale by Trader from AfterReserve, Evening { power: [4, 4, 3]; }`. A bare result (`total: 120 EUR`) says nothing about where it is from; fine where that does not matter.
- Write the line where it happens: after the message that makes them do it, before the one that names the new thing. Statuses need no line.
- Read every `change` of a list twice: no check notices that something was lost from it.
- **`new or change Command[mtu] by Service from Trade { power; }`** makes the thing if it is not there, and changes it if it is; the trace says which. It passes the checks of both. A value can use what the thing was: the first time that is its default (`sold: self.sold + Trade.power` adds up a quarter's trades, from `state sold: MW = 0`), and without one it is an error. Two parties that make or change things of one kind are reported: whoever comes first owns the one they meet on. Where a second one would be a mistake, `new` says so and the run reports it.

### Constraints

```pulse
constraint WithinReach {
  kind: physical;                               // physical | resource | obligation | quality
  formula { forall a in Arm: distance(a.base, a.tool) <= a.reach }
}
constraint AnsweredInTime {
  kind: obligation;
  formula { forall r in Request: if now() >= r.due then r.status == Answered }
}
```

Checked after every event and at the horizon, never enforced. A top-level `forall` reports one violation per failing item. A violation opens when the item fails and closes when it holds again. Start with the few whose breach costs somebody something. No invented deadlines. A rule across several parts of the domain stands outside the `knowledge` blocks.

### Known issues

```pulse
// OrderDesk is sent only which order, and looks the rest up in Checkout's.
issue OrderDeskLooksUpOrders {
  by: OrderDesk;
  reads: Order;                                 // a thing, or one field: Order.payment
}
```

A problem the design is known to have, written down where the run can keep checking it: mostly in a model of a system as it runs today. What `by` reads of somebody else's (`reads`) is silenced, and the report lists it under the issue, with the lines. Nothing else is: a new problem stays a problem. An issue that silences nothing is reported, and so is what it names that did not happen. The comment is required and says what is wrong. Top level only, like constraints.

## Scenarios

```pulse
// Everything goes right.
scenarios for "../shop.pulse" {
  // Ann buys a lamp and gets it.
  scenario AnnBuysALamp {
    run until 3d;
    Customer Ann;                                        // there from the start

    story Order at 10min {
      Ann -> PlaceOrder(AnnCart) -> Checkout
      new Order AnnOrder by Checkout from PlaceOrder { cart; }   // a step of its own, just before the next message
      Checkout -> ReserveItems(AnnOrder) -> Warehouse
      wait 4h;
      Warehouse -> ShowStock(Lamp, LampStock.availability) -> Ann   // whatever the record says then
    }
    story Pack after Order { … }                         // starts once Order is over; `after A, B` waits for both
    story Readings at 0s every 30min until 2d { … }      // repeats; without `until`, to the end of the run
    // One story for each item: Store[Part1], Store[Part2]. `after Store` waits for all, `after Store[part]` for one.
    story Store for (part, start) in [(Part1, 5s), (Part2, 35s)] at start { … }
  }
  // The same beginning, then Ann cancels.
  scenario AnnCancels extends AnnBuysALamp { story Cancel at 2h { … } }
}
```

Lines that several stories share are a **scene**, beside the scenarios or in a file of its own. A file imports the scenes and scenarios it uses from others:

```pulse
// scenes.pulse
scenarios for "../shop.pulse" {
  // The customer has placed the order: Checkout has the items held.
  scene HoldTheItems(order, packing) {
    new Order order by Checkout from PlaceOrder { cart; address; }
    Checkout -> HoldItems(order.cart.items) -> Warehouse
    new Packing packing by Warehouse from HoldItems { items; }
    Warehouse -> ItemsHeld(packing, packing.heldUntil) -> Checkout
  }
}
```

```pulse
import HoldTheItems from "scenes.pulse";
import AnnBuysALamp from "ann-buys.pulse";             // to extend it: never copy a beginning

scenarios for "../shop.pulse" {
  scenario AnnBuysAgain extends AnnBuysALamp {
    story Again at 1d {
      Ann -> PlaceOrder(AnnCart, "Ann's home") -> Checkout
      play HoldTheItems(AnnNewOrder, AnnNewPacking)     // the lines run as if written here
      …
    }
  }
}
```

- Write the lines out first. Make a scene when they really are the same in several stories, not only similar.
- The message that starts a scene stays in the story, so the cause can be read there. A scene is given the names of what it makes, and little else; many values are a sign that it is cut in the wrong place.
- Name it so that the story can be followed without looking inside. End it where something can go wrong: a story that goes another way halfway through is written out.
- Only lines in order: no conditions, no result, no start of its own. When something starts, and what runs at the same time, is said by the stories.

- A story is one continuous piece of behaviour. Larger behaviour is stitched from several: `at` (and `every`) starts one at a moment, `after` when others are over, and a line that a device says holds it until the device says it.
- Lines follow each other one second apart; stories run side by side on one clock. Story lines need no `;`. Several receivers: `A -> M(x) -> B, C`. A sender or receiver can be a path, `s.battery -> Reading(…) -> Monitor[s]`, `Dispatch -> Activate(o) -> Monitor[o.site]`: who it is is worked out before the run, so a path through a field that a story changes is an error.
- The same lines for several things are a loop, inside a story too: `for (order, filled) in [(FirstOrder, 1), (SecondOrder, 2)] { Market -> OrderFilled(order, filled) -> Trader }`. `for q: Quarter in 12:00..13:00` goes through the quarters of an interval, `(q: Quarter, power) in [(12:00, 2), …]` through pairs; a loop inside can start from it (`for r: Quarter in q..q + 30min`), and `q.next` or `q.end` can be a key (`new Command[q.next] by …`); `story Measured for q: Quarter in 12:00..13:00 at q.end` is told when each one ends. Outside the stories `for` declares what is there from the start. The passes follow each other; stories with `for` run side by side, each from its own start. The list is written out, with the values that differ, and the run shows every line as if written by hand. A new thing takes its name or its key from the list. Stories that differ in what happens, not only in names and values, stay separate.
- `new` and `change` in a story are steps of their own, judged together with the message after it. Outside the stories it is there from the start: right for people and equipment, not for orders.
- Values fill the message's fields in their order, or by name: `SupplyDelivered(Lamp, 10)`, `SupplyDelivered(quantity: 10, product: Lamp)`. A variation can set another horizon, and says what is different at the start, and nothing else, in a `start` block:

  ```pulse
  scenario TheBatteryIsAlmostEmpty extends SetUp {
    start {
      change Bess { charge: 1.5; }                       // the rest of Bess is as in SetUp
      change Right01 in R2S1;                            // starts in another place
    }
  }
  ```

  It holds before any story begins. Nobody does it, so there is no `by`. `charge: self.charge / 2` is half of what it was. What is worked out from the value follows, so let things that must agree refer to each other (`socEnd: Bess.charge`). The run lists what is different, with what it was.
- Keep one rich case through every module, then a few failures, in files whose names say what goes right or wrong. A small cast whose habits say what will happen (Ben is always late).

The run reports lines that do not fit their message type, messages that arrive in the wrong state, senders that name something nobody told them about, and values that contradict the record.

## Devices

Only if something acts over time. A device is a party, like a module: it stands in the system, outside the knowledge blocks, and says what it `knows`, checked like a module's. The messages it shares with others are in knowledge. It is always in one of its states, and does there what the state says: the first one is where it starts.

```pulse
knowledge Arms {
  message Pick { at: id Spot; }
  message Holding;                                       // said by the arm: a state of it
  message Aborted { reason: Reason; }
}

device RobotArm {
  knows: Floor, Arms;                                    // what it has to understand, checked as a module's
  reach: cm; maxLoad: kg; stroke: Duration;              // given per instance, with its `base`
  element gripper;                                       // a point of it, relative to its base; it moves
  state reason: Reason? = none;                          // `state`: changes during a run

  in Idle {
    on Pick(at) => Picking(at);                          // told a message, it goes into a state
  }

  in Picking(spot: Spot) {
    move gripper to point(spot) over stroke;             // simulated, interpolated
    let part = RealPart at spot;
    if part == none then { reason = nothingThere; Aborted; }
    attach part to gripper;                              // it follows the gripper; only where the gripper is
    move gripper to base over stroke;
    Holding;                                             // a step that names a state goes into it
  }

  in Holding { on Place(at) => Placing(at); }
  in Aborted { on Reset() => GoingHome; }
  …
}
```

- **Steps**: `field = v`, `x += e`, `x.location = loc`, `attach x to element` (only where the element is; else it closes on nothing, and the run says so), `detach x into node` (it lies where the element is, on what carries it there if anything does; the run says so when that is not in the node), `move field to v over d`, `move element to p over d`, `move thing to loc [along path] over d`, `wait d`, `wait until c`, `let x = e;`, `if c then { … } else { … }`, `forall x in S [where c]: step`, a state's name (it goes there; what follows it is not done), an action's name.
- **`on Msg(p) => step`** in a state: what it does when told that there. Written in the device, outside the states, it holds in every state that has none of its own (`on Limits(power) => limits = power;`). Told a message its state does not take, it does nothing, and the run reports `tells Arm1 Pick while it is Picking; nothing happens`. There are no guards: constraints report what was impossible. The names it gives the values (`asked`, `at`), like a state's or an action's, cannot be the device's own fields: `on Limits(power)` in a battery with a `power` is an error.
- **`until c { … }`**: the steps inside are done every `dt` until `c` holds, then the next step. Change over time is written as what changes in one `dt`: `charge -= power * dt;`. The steps only change values (`x = …`, `let`, `if`, an action that does only these); a calculated `Bool` names a condition (`drained: Bool = charge <= chargeLimits.min;`, `until drained or filled`), and the run's reason says what it is made of. `wait until c;` only waits (a belt waits until something lies on it; an `until` with no steps is an error that says so), and `loop { … }` does its steps every `dt` for as long as the device is in the state (a meter counting); it ends only when the device goes into another state, so nothing comes after it.
- **`action name(p) { … }`**: steps with a name, so that several states can do them, or that a story starts unasked (below). Called in an `until`, it is done in each `dt` with what it is given then (`until drained { approach(setpoint); }`); there an action only changes values.
- **`mode`**: the state it is in, a field of every device: `if became(a.mode == Picking) then …`, `light: Light = if mode == DoorClosed then Off else On;`.

```pulse
in Running {
  until charge <= lowest and power > 0 MW {
    power += clamp(setpoint - power, -ramp * dt, ramp * dt);
    charge -= power * dt;
  }
  Stopping;                                              // by itself: nobody told it
}
```

### A story waits for what a device says

Going into a state that is a message of its knowledge says it, with its values: from the state's parameters, or else from the device's fields of the same names. In a story, `Warehouse -> Pick(Conveyor1) -> Arm1` tells a device something, and the line `Arm1 -> Holding() -> Warehouse` waits until the arm goes into `Holding`; if it already is, and no story has heard it yet, it goes on at once. Of several stories waiting, the one that began first gets it. If it never comes, the run reports the story as still waiting, since when, and what the device is doing now (`Arm1 is Aborted since 7s`). A message the device sends that is none of its states is a reading, said when the story says it (`AnnBattery -> Reading(AnnBattery, AnnBattery.charge) -> Aggregator`).

When a device leaves a state it was told into, by itself, and no story is waiting for it, the run reports it: something changed that nobody hears of.

Let devices say only what they can tell: a belt knows that something arrived, not which part.

### A device acting unasked

Whoever moves or changes things in the world is a device, a human operator too. Nobody tells an operator what to do, and a machine also does things nobody told it to (a gripper fails, a belt stops on an overload): `does` in a story does one of its actions, with no receiver, and the story goes on when the action is over. Modules learn of it only in a line of their own.

```pulse
device Operator {
  action takeAway(from: Location) {
    (RealPart at from).location = none;                  // the part lying there, on top if there are several
  }
}

Olaf does takeAway(R2S1)                                 // he does it; nobody told him to
Olaf -> PartLifted(R2S1) -> Warehouse                    // the warehouse notices

Wear -> PartBreaks(1) -> BigBattery                      // the world, where the cause matters
```

What goes wrong with a device is a `fault`: the device declares what physically happens, the scenario says when it comes, in whatever state the device is, and an `on` for it is the sensor that triggers, at once and mid-move too. Without one the device never finds out. A fault goes into no state, and the device does not do it itself (both are errors).

```pulse
device RobotArm {
  vacuumSwitch: Bool;                                    // a sensor it has, or not
  state suction: Bool = true;

  fault pipeCracks {                                     // what happens: values change, a part falls
    suction = false;
    let part = RealPart at gripper;
    if part != none then { detach part; }
  }

  // the sensor triggers: in any state, or in one (in Holding { on pipeCracks() => … })
  on pipeCracks() => if vacuumSwitch then { reason = suctionLost; Aborted; }
}

Arm1 does pipeCracks                                     // the cause, in the scenario: it comes now
```

## Things on a floor (only if the domain has them)

```pulse
entity Part { article: id Article; }                    // a record: made and owned by a party
object RealPart { code: id Part; weight: kg; }           // physical, the world's: lies at a point, or on an element or a carrier
object Stack carries RealPart, Shield;                   // others can be put down on it, and move with it
let part = RealPart at spot;                             // the one lying there (a point, a node's area, an element, a carrier); the top one of several
object Package = RealPart | Stack;                       // one of a closed list, like a Rust enum; entities too
element deck carries Package;                            // an element that holds these, and what is put down on it rides along
// Only the world and devices touch an object: a record, a message or a module that names one, even by id, is an error.
element gripper;                                         // in a device: a point relative to its base, which moves and holds objects
node ShelfSlot;                                          // a kind of place; the instances are in the layout
node ShieldZone holds many;
entity StoredPart {
  part: id Part; slot: id ShelfSlot; status: lifecycle;
  believedAt: id ShelfSlot? = if status == Stored then slot else none replica of part.location;
}
```

```pulse
layout FurnitureLine {
  map {                                                  // the logical view: nodes, and who moves things between them
    ShelfSlot R1S1 at (1673, 446);
    Spot R2S4 at (120, 40) size (40, 30);                // the area a node names, around its point
    node rack1: R1S1, R1S2;                              // one node for several
    rackFeed12.end -> rack1, rack2 by WarehouseRobot1;   // each from to each to
  }
  Arm WarehouseRobot1 { base: (1745, 600); reach: 180; cycle: 20s; }
  diagram { Warehouse at (72, 36); Operator at (70, 10); }   // percent across, percent down
}
```

Edges are declared, never derived. They are for reading and drawing: nothing checks that a move follows them. In the diagram, a place can be a module, a kind of person or device, or a single device.

## Expressions

Field paths (`a.order.patient.allergies`), `== != < <= > >= ~=`, `+ - * /`, `and or not`, `if c then e` (a rule: it holds whenever c does not), `in` (a list, or "is inside device"), `is Kind`, `forall/exists x in S [where c]: e`, `count(x in S where c)`, `map(x in S: e)`, `dict(x in S: e)` (a `Dict` with `x` as the key), `x, i in list` in any of these (`i` is the item's place, from 0: `map(s, i in sold: s + called[i])`), `let x = e in …`, `sum(list)`, `sum(x in S [where c]: e)`, `if c then a else b`, `min(…)`, `max(…)`, `clamp(x, lo, hi)`, `abs(x)`, `floor(x)`, `length(x)`, `first(list)`, `last(list)`, `one(x in S where c)` (the only one, or `none`).

Time literals: `500ms`, `30s`, `15min`, `2h`, `3d`. They are lengths of time; written where a moment is wanted (`at 1d + 4h`, `start: 1d;`), they count from the start of the scenario. In a formula they are never moments. `12:45` and `1d + 17:00` are moments everywhere. Time: `now()`; `became(φ)`, true only at the moment φ becomes true (`if became(o.status == Accepted) then o.payment.status == Held`); `φ for 30d`, true when φ has been true without a break for that long (`if l.status == Closed for 30d then exists b in Benefit: b.leave == l`).

Geometry: `point(x)`, `distance(a, b)`, `pathLength(path)`. There are no functions for what a device does: what a rule needs to know is state of the device (`d.mode == Failed`, `d.charge`). What lies at a place is an ordinary condition: `forall m in Entity where m.location == from: …`.
