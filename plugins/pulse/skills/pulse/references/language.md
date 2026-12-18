# Pulse language reference

A model is a folder:

| File | Holds |
|---|---|
| `x.pulse` | `system X { … }`: what there is to know (things, states, messages, devices), the modules, and what must hold. No instances, no coordinates, no data flow. |
| `scenarios/*.pulse` | `scenarios for "../x.pulse" { scenario … }`: who and what is there, and the data flow as stories, with real values. |
| `x.layout.pulse` (optional) | `layout X { … }`: the `diagram` (where the player draws each module), and for a system with a floor the equipment, its timing and the logical `map`. Found beside `x.pulse`. |

`//` comments. A comment right above a declaration is its doc: one short sentence. Above a module, it says what the module takes care of. Format with the formatter, not by hand.

## System file

```pulse
system Shop {
  unit EUR;
  // Orders, and how far they are.
  knowledge Orders {                                   // types, states, messages, rules of one part of the domain
    enum Reason { tooLate, broken }
    entity Order { cart: Cart; total: EUR; status: lifecycle; }
    lifecycle Order { Placed -> Accepted on OrderConfirmed; }   // the message moves it
    message OrderConfirmed { order: id Order; }
  }
  knowledge CardPayment {
    entity Payment { order: id Order; total: EUR; status: lifecycle; }   // which order, not what is in it
    lifecycle Payment { Asked -> Held on MoneyHeld; }
    message HoldMoney { payment: id Payment; total: EUR; }
    message MoneyHeld { payment: id Payment; }
  }

  // Takes orders and decides when they are final.
  module Checkout {
    knows: Orders, CardPayment;
    writes: Order, Payment.order, Payment.total;
    reads: Product.price;
    receives: PlaceOrder;                                       // optional: all it can be told, and can tell
    sends: HoldMoney, OrderConfirmed;                           // to whom, and when, is in the stories
  }
  module PaymentProvider { knows: CardPayment; writes: Payment.status; }   // is never told about orders

  constraint ShippedIsPaid { kind: obligation; formula { … } }
}
```

- **Types**: `Number`, `Length`, `Time` (a moment), `Duration`, the model's units, `Bool`, `Point`, `Path`, `Text` (in quotes), `Node`, `Location`, `Entity`, `Device`, `T?` (optional, `none`), `list of T`, tuples `(Length, Length)`. `type Name = Text;` is an alias, `type Lining { … }` a record, `enum Side { left, right }` a choice.
- **Units**: `unit MW;` is a new one, `unit MWh = MW * h;` is made of others, `unit MW = 1000 kW;` is a number of another (make the larger of the smaller). `EUR / MWh` (for energy) and `EUR / MW / h` (for power kept ready) are different: comparing them, or multiplying one by what belongs to the other, is a finding. Compare what each costs for a time: `price * 1h`. Count power kept ready over time as `MW * h`. Types can combine them: `price: list of EUR / MWh;`, `speed: cm / s;`. They convert by themselves: `power * 15min` is an energy, `charge / power` a `Duration`, so no `* 3600` or `/ 4`. A number written into a field, a message or a list is in the unit of that place (`capacity: 6;`) or has its own (`6 MWh`); in a formula it needs one (`missing <= 0.01 MWh`), except 0. Findings: adding, comparing or sending what does not fit, two moments added, `floor` of something with a unit. `Number` is for counts and what is not decided yet: give a quantity its unit as soon as you know what it measures. `unit cm = Length;` names the unit of the floor plan.
- **`knows`** is understanding built into a module. **`writes`** and **`reads`** are access to data, by thing (`Order`) or field (`Order.status`). One writer per thing; a field named on its own can have another writer. What a story gives a new thing (`Sale ExtraSun { power: Available.power; }`) is read by the module that works it out, so it has to declare that or have been told in a message.
- **Who makes a new thing** is said in the story: `new Payment AnnPayment by Payments { total: AnnOrder.total; }`, a module, a person or a device. Write the line where it happens: after the message that makes them do it, before the one that names the new thing. A module that gives a value to a field it does not write is a finding.
- **Made from a message**: `new Product Lamp by Catalog from AddProduct;` after `Mia -> AddProduct(80 EUR, "a desk lamp") -> Catalog`. Fields defined `from AddProduct` get its values. Write the rest on the line, also with what the message said: `{ price: AddProduct.price * 1.2; }`. Where the names differ, say which is which: `{ price: AddProduct.cost; }`. The message does not name the new thing: there is none yet. A maker that has not heard the message is a finding. Optional values at the end of a message can be left out (`cart: id Cart?`).
- **Something changes**: `change Lamp by Catalog from ChangeProduct;` after the message that asks for it, with `{ price: …; }` for what is calculated or named differently. A list that is kept `from` the message gets one more entry. A field can only be changed by a message it is declared `from`, so write every message that can change it there. It stays the same thing. Statuses need no line: the lifecycle moves them, and the trace shows that as a change too.
- **Where a value comes from** is seen from the story; there is nothing to declare. Whoever makes a value (writes the field, or sends it) has to know its sources; whoever is sent it does not. `total: AnnOrder.total` is taken as it is, `total: AnnOrder.total * 1.2` is calculated. A decision says what it was made out of, and its outcome: `new Sale AuctionSale by Trader from AfterReserve, Evening { power: [4, 4, 3]; }`. `from` lists messages and things, and says what it is made out of, not why; leave it out when the values show it. Made out of a thing, the module looks at everything in it. Findings: a source the module does not know, may not read or has not heard. A bare result (`total: 120 EUR`) says nothing about where it is from; fine where that does not matter.
- **`receives`** and **`sends`** (optional) list every message the module can be told or can tell, in any scenario, without who is at the other end. Actions of devices count as messages to them. Findings: a message a story plays that the module does not list, and a listed one that no scenario of the system plays (add the scenario, or drop the message). Listed messages count for `must-know`, so it can be checked before anything is played.
- **`order: Order` or `order: id Order`**: the thing, or only which one. Nothing can be worked out from what is behind an id: `sum(x in items: x.price)` needs `items: list of Product`. Constraints may look through it. Sending or hearing a message requires the knowledge it is defined in; a whole thing also requires knowing what it is. An id requires only `knows: id Order`: that there are orders and which one is meant. That includes an id inside a thing that is sent whole, and whatever is named in a knowledge block that the module knows: if `Payment` in `CardPayment` has `order: id Order`, whoever knows `CardPayment` knows of orders. To keep them apart, let a thing of its own link the two (`OrderPayment { order: id Order; payment: id Payment; }`), in a block that only the module in between knows. Missing knowledge is a `must-know` finding: send less, or accept that the module knows it. Before adding `id Order`, ask whether this module should hear of orders at all.
- **Statuses**: `status: lifecycle;`, at most one per entity, with the moves in `lifecycle Kind { A -> B on Message; }`. It starts in the first state. A message in the wrong state still moves it, and is reported.
- **`from Message`** keeps the value of the same name that a message carries. Where the names differ, write which one: `supplied: list of Number from SupplyDelivered.quantity;`. Nothing is matched by type; `list` collects one per message, or keeps a list the message carries whole (a price for each quarter of an hour). Without `id` it is the thing itself (`items: list of Product from AddToCart.product;`), so later changes show; nothing is copied. Several modules can keep a copy of what one message says; each keeps it only if it sent or heard it.
- **Calculated fields**: without `state`, `name: T = e` is always `e`, also inside a story line or an action, written by nobody. Use them for numbers people talk about. With `until Message` (`total: EUR = sum(x in items: x.price) until AskForPayment;`) it stays as it is from that message on; a scenario that starts later gives the fixed value itself. Ask of every such number when it stops following its sources.

```pulse
entity Stock {
  product: id Product;
  supplied: list of Number from SupplyDelivered.quantity;
  reserved: Number = sum(s in StockShare where s.status == Reserved: count(x in s.order.cart.items where x == product));
  left: Number = sum(supplied) - reserved - sold;
}
constraint NotOversold { kind: resource; formula { forall s in Stock: s.left >= 0 } }
```

- **`replica of`**: a module's own record of somebody else's fact. The run measures its drift: `charge: MWh from Reading replica of battery.charge;`.

### Constraints

```pulse
constraint WithinReach {
  kind: physical;                               // physical | resource | obligation | quality
  formula { forall a in Arm: distance(a.base, a.tool) <= a.reach }
}
constraint AnsweredInTime {
  kind: obligation;
  formula { forall r in Request: now() >= r.due => r.status == Answered }
}
```

Checked after every event and at the horizon, never enforced. A top-level `forall` reports one violation per failing item. A violation opens when the item fails and closes when it holds again. Start with the few whose breach costs somebody something. No invented deadlines. A rule across several parts of the domain stands outside the `knowledge` blocks.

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
      new Order AnnOrder by Checkout { cart: AnnCart; total: 80; }   // a step of its own, just before the next message
      Checkout -> ReserveItems(AnnOrder) -> Warehouse
      wait 4h;
      Warehouse -> ShowStock(Lamp, LampStock.left) -> Ann   // whatever the record says then
    }
    story Pack after Order { … }                         // starts once Order is over; `after A, B` waits for both
    story Readings at 0s every 30min until 2d { … }      // repeats; without `until`, to the end of the run
  }
  // The same beginning, then Ann cancels.
  scenario AnnCancels extends AnnBuysALamp { story Cancel at 2h { … } }
  // scenario AnnReturns extends AnnBuysALamp from "ann-buys.pulse" { … }   when it is in another file: never copy a beginning
}
```

- A story is one continuous piece of behaviour. Larger behaviour is stitched from several: `at` (and `every`) starts one at a moment, `after` when others are over, and a line that a device says holds it until the device says it.
- Lines follow each other one second apart; stories run side by side on one clock. Story lines need no `;`. Several receivers: `A -> M(x) -> B, C`.
- `new` and `change` in a story are steps of their own, judged together with the message after it. Outside the stories it is there from the start: right for people and equipment, not for orders.
- Values fill the message's fields in their order, or by name: `SupplyDelivered(Lamp, 10)`, `SupplyDelivered(quantity: 10, product: Lamp)`. A variation can replace an instance of its base by declaring one with the same name and kind, and can set another horizon.
- Keep one rich case through every module, then a few failures, in files whose names say what goes right or wrong. A small cast whose habits say what will happen (Ben is always late).

The run reports lines that do not fit their message type, messages that arrive in the wrong state, senders that name something nobody told them about, and values that contradict the record.

## Devices

Only if something acts over time. A device belongs to the knowledge that describes it.

```pulse
knowledge Batteries {
  device Battery {
    capacity: MWh;                                       // given per instance
    state charge: MWh;                                   // `state`: changes during a run
    action supplyGrid(power: MW, until: Time) {
      move charge to max(0, charge - power * (until - now())) over until - now();   // simulated, interpolated
    }
  }
  message Reading { battery: id Battery; charge: MWh; }
}
```

In a story, `Aggregator -> supplyGrid(4, 20h) -> AnnBattery` tells a device what to do; whoever says it must know `Batteries`. `reads: Battery` sees it live. Actions have no guards: a device does what it is told, and constraints report what was impossible.

Action steps: `field = v`, `x.location = loc`, `move field to v over d`, `move thing to loc [along path] over d`, `wait d`, `abort` (ends whatever else the device is doing, where it is), `forall x in S [where c]: step`, `emit Message(field: v)`. A device or node can also react by itself: `when condition => step`.

### A story waits for what a device says

```pulse
device Conveyor {
  path: Path; speed: Length / s;
  node entry at first(path);                             // the device's own nodes: `belt.entry`
  node end at last(path);
  when $m.location == entry => {
    move $m to end along path over pathLength(path) / speed;
    emit Arrived(node: end);
  }
}

story Store at 5s {
  Part Right01 in mll { article: CAB600R; }
  mll -> PartIn(Right01) -> Warehouse                    // said by the node where parts enter
  Warehouse -> transfer(mll, belt.entry) -> Robot
  belt -> Arrived(belt.end) -> Warehouse                 // goes on when the belt says so
  Warehouse -> transfer(belt.end, R1S2) -> Robot2
}
```

If a device of that kind emits messages, a line it says is waited for, with its values. One emission is one line of one story; of several waiting, the story that began first gets it. If it never comes, the run reports the story as still waiting, and since when. What no story mentions is heard by nobody. A device that emits nothing just says its lines (`AnnBattery -> Reading(AnnBattery, AnnBattery.charge) -> Aggregator`).

Let devices say only what they can tell: a belt knows that something arrived, not which part.

### A device acting unasked

Whoever moves or changes things in the world is a device, a human operator too. Only devices have actions. An operator is not controlled by the system: the scenario starts the action, and modules know what it emits.

```pulse
device Operator {
  action takeAway(from: Location) {
    forall m in top(from): m.location = none;
    emit PartLifted(from: from);
  }
}

Olaf -> takeAway(R2S1)                                   // no receiver: no module told Olaf to
Olaf -> PartLifted(R2S1) -> Warehouse                    // the warehouse notices
```

## Things on a floor (only if the domain has them)

```pulse
entity Part located { article: id Article; }             // has a `location`, moves continuously
entity Stack located carries Part, Shield;               // others can be on it and move with it
node ShelfSlot;                                          // a kind of place; the instances are in the layout
node ShieldZone holds many;
node Source { when $p.location == self => emit PartIn(part: $p); }
device Arm carries Entity at tool { … }                  // holds what it picked up
entity StoredPart {
  part: id Part; slot: id ShelfSlot; status: lifecycle;
  believedAt: id ShelfSlot? = if status == Stored then slot else none replica of part.location;
}
```

```pulse
layout FurnitureLine {
  map {                                                  // the logical view: nodes, and who moves things between them
    ShelfSlot R1S1 at (1673, 446);
    node rack1: R1S1, R1S2;                              // one node for several
    rackFeed12.end -> rack1, rack2 by WarehouseRobot1;   // each from to each to
  }
  Arm WarehouseRobot1 { base: (1745, 600); reach: 180; cycle: 20s; }
  diagram { Warehouse at (72, 36); Operator at (70, 10); }   // percent across, percent down
}
```

Edges are declared, never derived. Use `hops(Kind)`, `edges(Kind)`, `edge(from, to, device)` and `members(node)` in constraints to check moves and geometry. In the diagram, a place can be a module, a kind of person or device, or a single device.

## Expressions

Field paths (`a.order.patient.allergies`), `== != < <= > >= ~=`, `+ - * /`, `and or not =>`, `in` (a list, or "is inside device"), `is Kind`, `a is prefix of b`, `forall/exists x in S [where c]: e`, `count(x in S where c)`, `map(x in S: e)`, `let x = e in …`, `sum(list)`, `sum(x in S [where c]: e)`, `if c then a else b`, `min(…)`, `max(…)`, `abs(x)`, `floor(x)`, `length(x)`, `first(list)`, `last(list)`.

Time literals: `500ms`, `30s`, `15min`, `2h`, `3d`. They are lengths of time; written where a moment is wanted (`at 1d + 4h`, `start: 1d;`), they count from the start of the scenario. In a formula they are never moments. Time: `now()`, `e at t`, `(first time φ).time`, `became(φ)`, `continuous(e)`.

Geometry and history: `point(x)`, `distance(a, b)`, `distanceToPath(p, path)`, `pathLength(path)`, `entryOrder(place, Kind)`, `actions(Kind.action)` / `actions(device)`, `running(a)`, `start(a)`, `top(location)`, `carried(device)`, `nextNode(node, device)`, `hops(Kind)`, `edges(Kind)`, `edge(from, to, device)`, `members(node)`.
