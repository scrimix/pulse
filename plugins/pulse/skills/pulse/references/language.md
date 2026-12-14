# Pulse language reference

A model is two or three files in one folder:

| File | Holds |
|---|---|
| `x.pulse` | `system X { … }`: types, entities, nodes, devices, knowledge, modules, messages, signals, lifecycles, constraints. No instances, no coordinates. |
| `x.layout.pulse` (optional) | `layout X { … }`: device and node instances with their geometry and timing, the logical `map`, and `area`s; and `diagram { Checkout at (40, 30); … }`, where the player draws each module and kind of person (percent across, percent down). Found beside `x.pulse` even when the scenarios do not name it. Leave it out for a system with no floor and no diagram. Keep it, without a map, to declare an installed base and its partitions. |
| `x.scenario.pulse` | `scenarios for "x.pulse" [layout "x.layout.pulse"] { scenario … }`: initial state, world inputs, example decisions, horizon, variations. |

`//` comments. A comment block right above a declaration is its doc: say in words what a module decides there. Format with the formatter, not by hand.

## System file

```pulse
system Offboarding {
  type Name = symbol;                         // alias; `symbol` = any bare name
  type Size = (Length, Length);               // tuple
  type Lining { plastic: Plastic; side: Side; }   // record type
  enum Side { left, right }

  entity Employee {                           // a thing with identity and state, physical or not
    name: Name;                               // set at creation, fixed
    state employed: Bool = true;              // `state`: changes during a run
  }
  entity Account {
    holder: Employee;
    state enabled: Bool = true;
    state disabledAt: Number? = none;         // `?` optional; `list T`; `map K to V`
  }
  // A module's own copy of another owner's fact: the run measures drift against the expression.
  entity WikiSession {
    account: Account;
    state valid: Bool = true mirrors account.enabled;
  }
  entity Stock { state at: map Part to Location = {} mirrors key.location; }  // per entry: `key`
}
```

Built-in types: `Number`, `Length`, `Duration`, `Bool`, `Point`, `Path`, `Text`, `Node`, `Location`, `Entity`, `Device`. A record type can name a key field (`key article: Article;`), and reports show the record by it.

### Physical things (only if the domain has them)

```pulse
entity Part located { spec: PartSpec; }        // has a `location`, moves continuously
entity Stack located carries Part, Shield;     // others can be located on it and move with it
node ShelfSlot;                                // a kind of place in the map; instances are in the layout
node ShieldZone holds many;
node Source { when $p.location == self => emit PartIn(part: $p, node: self); }
```

### Devices: world equipment with timed actions

```pulse
device Battery {
  capacity: Number;                            // set per instance in the layout or scenario
  state soc: Number;
  state power: Number = 0;
  action discharge(kw: Number, d: Duration) {
    power = kw;                                            // instant transition
    move soc to max(0, soc - kw * d / 3600) over min(d, soc * 3600 / kw);  // simulated, interpolated
    power = 0;                                             // runs after the move ends
  }
  action meter() { emit Reading(battery: self, soc: soc); }
}
device Conveyor {
  path: Path; speed: Number;
  node entry at first(path);                   // device nodes: `belt.entry`
  node end at last(path);
  when $m.location == entry => {               // physics: reacts to state, no module involved
    move $m to end along path over pathLength(path) / speed;
    emit Arrived(device: self, node: end);
  }
}
device Arm carries Entity at tool { … forall m in top(from): m.location = self; … }
```

Action steps: `field = v`, `x.location = loc`, `move field to v over d`, `move thing to loc [along path] over d`, `wait d`, `forall x in S [where c]: step`, `emit Signal(…)`. Actions have no guards: a device does what it is told.

### Knowledge, modules, messages

```pulse
knowledge Staff { owner: HR; facts: Employee; }                     // a whole kind
knowledge Orders { owner: Ward; facts: Order.patient, Order.drug; }   // fields
knowledge Dispensing { owner: Pharmacy; facts: Order.status, PharmacyProfile; }
knowledge Site2Battery { owner: world; facts: Battery.soc within site2; } // restricted to an area
knowledge StorageMap { owner: world; facts: Node within storage; }  // knowing places, not contents

// Verifies each order against its own profile of the patient, then dispenses it.
module Pharmacy {
  decides: verify, dispense;            // the questions it answers; scenarios play them
  writes: Dispensing;
  reads: Orders;                        // world items are sensed instantly; module items via messages
  receives: NewOrder, AllergyRecorded, Arrived within storage;  // a signal only from that area
  sends: ReadyToGive, OrderRejected;
  commands: Battery.discharge within site2, CncLine.load;
}

message NewOrder { order: Order; }
signal Reading { battery: Battery; soc: Number; }   // sent by the world (a device or node emits it)
```

Static checks: owners and facts exist, **each fact has one owner** (`owned-twice`), and lifecycle decisions are declared. A message field whose type the receiver has no knowledge of is a **leak**; a field the sender cannot know is an **unknowable send**.

### Lifecycles

```pulse
entity Order { …; status: lifecycle; }          // a special field, at most one per entity
lifecycle Order {                               // starts in the first state
  Ordered -> Verified by Pharmacy.verify;       // a decision
  Ordered -> Rejected by Pharmacy.verify;
  Verified -> Dispensed by Pharmacy.dispense guard <condition>;
  Active -> Ready when length(assigned) == length(target);   // a consequence of a fact
  Outputting -> Done on StackShipped;           // a consequence of a message
}
```

Scenario steps write the status, and the run checks each write against these transitions. It never performs or blocks a transition.

### Constraints

```pulse
constraint NoReportedAllergenGiven {
  kind: quality;                                // physical | resource | obligation | quality
  formula { forall a in Administration: a.given => not (a.order.class in a.order.patient.reported) }
}
constraint DoseOnTime {
  kind: obligation;
  formula {
    forall o in Order:
      now() >= o.due + 1800 and o.status != Rejected
      => exists a in Administration where a.order == o and a.given
  }
}
constraint OneActionPerDevice {
  kind: resource;
  formula { forall d in Device: count(a in actions(d) where running(a)) <= 1 }
}
```

Constraints are checked after every event and at the horizon. A top-level `forall` reports one violation per failing item, keyed by the item. A violation opens when the item fails and closes when it holds again.

## Layout file

```pulse
layout FurnitureLine {
  map {                                               // the logical view: nodes and who moves between them
    ShelfSlot R1S1 at (1673, 446);
    PalletizationZone zone1 at (912, 615) { dock: zone1Dock; }
    node rack1: R1S1, R1S2;                           // a group node
    rackFeed12.end -> rack1, rack2 by WarehouseRobot1;   // each from to each to, by a device
  }
  Arm WarehouseRobot1 { base: (1745, 600); reach: 180; cycle: 20s; }
  Battery B1 { capacity: 10; maxPower: 5; soc: 8; }   // no geometry needed
  area storage: R1S1, R1S2, WarehouseRobot1, rackFeed12;
}
```

Edges are declared, never derived. Use `hops(Kind)`, `edges(Kind)`, `edge(from, to, device)` and `members(node)` in constraints to check moves and geometry.

## Scenario file

```pulse
scenarios for "offboarding.pulse" {
  // What this scenario shows, in words: it is printed with the run.
  scenario AliceLeaves {
    run until 1200s;

    Employee Alice { name: alice; }               // initial instances: `Kind Name [in loc] { … }`
    Account AliceLogin { holder: Alice; }
    arrivals Left01, Right01 at mll from 5s every 30s seed 7;   // located things entering

    HR.offboard: at 100s => {                     // Module.decision: trigger => body
      Alice.employed = false;
      send Identity.Leaver(employee: Alice);
    }
    Identity.disable: on Leaver(employee: $e) after 60s => { … }   // `$e` binds a message field
    Wiki.revoke[wikiRevoke]: on AccountDisabled(account: AliceLogin) => AliceWiki.valid = false;
    Payroll.serve: on Open(account: AliceLogin) when AlicePayroll.valid and now() < 500
      => create PayrollAccess Payslip1 { account: AliceLogin; time: now(); };
    Warehouse.store: when WarehouseStock.at [$p] == mll after 1s
      => MllRobot.transfer(mll, rackFeed12.entry);   // command a device
    Payroll: on AccountState(account: AliceLogin, enabled: $e) => AlicePayroll.valid = $e;  // bookkeeping

    world: at 600s => send Payroll.Open(account: AliceLogin);   // a person or a fault: unchecked
  }

  scenario ShortTokens extends AliceLeaves {      // a variation: same scenario, some steps changed
    without wikiRevoke;                           // drop labelled steps
    Payroll.refresh: at 240s => send Identity.CheckAccount(account: AliceLogin);
  }
}
```

Triggers: `at t [every p]` (periodic, up to the horizon), `on Message(field: pattern, …) [when c]`, `when c` (fires each time `c` becomes true), with an optional `after d`. In `on M when c after d`, `c` is judged when the decision is made, `d` after the message; if it no longer holds, nothing happens. Free `$x` in a condition range over located entities, or over a kind when the condition says `$x is Kind`. Bodies: `send M.Msg(…)`, `device.action(args)`, `entity.field = v`, `map[key] = v`, `create Kind Name { … }` (or `create Kind { … }`, named `Kind1`, `Kind2`, … by the run), `forall`. A step without `.decision` is bookkeeping. `world:` steps are disturbances. A variation (`extends`) drops labelled steps with `without`, adds its own, and can start from another state: an instance it declares under a base instance's name (same kind) replaces it.

## Expressions

Field paths (`a.order.patient.allergies`), `== != < <= > >= ~=`, `+ - * /`, `and or not =>`, `in` (list, map values, or "is inside device"), `is Kind`, `a is prefix of b`, `forall/exists x in S [where c]: e`, `count(x in S where c)`, `map(x in S: e)`, `let x = e in …`, `sum(list)`, `sum(x in S [where c]: e)`, `if c then a else b`, `min(…)`, `max(…)`, `abs(x)`, `length(x)`, `first(list)`, `last(list)`.

Time literals: `500ms`, `30s`, `15min`, `2h`, `3d` (all in seconds). Time: `now()`, `e at t`, `(first time φ).time`, `became(φ)`, `continuous(e)`.

Geometry and history: `point(x)`, `distance(a, b)`, `distanceToPath(p, path)`, `pathLength(path)`, `entryOrder(place, Kind)`, `actions(Kind.action)` / `actions(device)`, `running(a)`, `start(a)`, `top(location)`, `carried(device)`, `nextNode(node, device)`, `hops(Kind)`, `edges(Kind)`, `edge(from, to, device)`, `members(node)`.

## Domain knowledge and stories

The short form for systems that are mostly messages. The system file describes what there is to know, which module knows it, whose data it is, and what must hold; who tells whom is only in the scenarios:

```
// shop.pulse
knowledge Orders {                                     // types, states, messages, rules of one part of the domain
  entity Order { cart: Cart; total: Number; status: lifecycle; }
  lifecycle Order { Placed -> Accepted on OrderConfirmed; }  // the message moves it
  message OrderConfirmed { order: id Order; }
}
knowledge CardPayment {
  entity Payment { order: id Order; amount: Number; }  // which order, not what is in it
  message HoldMoney { order: id Order; amount: Number; }
}
module Checkout { knows: Orders, CardPayment; writes: Order; }  // one writer per thing; another module may take one field: `writes: Order.status`
module PaymentProvider { knows: CardPayment; writes: Payment; }  // never needs to know Orders
constraint ShippedIsPaid { formula { … } }             // a rule across several parts stands outside

// scenarios/ann-buys.pulse
scenarios for "../shop.pulse" {
  scenario AnnBuysALamp {
    story Order at 10min {
      Ann -> PlaceOrder(AnnCart) -> Checkout
      Order AnnOrder { cart: AnnCart; total: 80; }     // comes into being with the next message, or on its own at the end of a story
      Checkout -> ReserveItems(AnnOrder) -> Warehouse
      wait 4h;
    }
  }
  scenario AnnCancels extends AnnBuysALamp { … }       // same beginning, its own story after it
}
```

Keep a few scenarios per file, in files whose names say what goes right or wrong, and a small cast whose habits say what will happen (Ben is always late).

Sending or hearing a message requires the knowledge it is defined in; `order: Order` also requires knowing `Orders`, `order: id Order` does not; so does reading or writing the data. Missing knowledge is a `must-know` finding: send an id, send another message, or accept that the module knows it.

A number people talk about (what is left in stock) is a field of its own. Without `state`, `name: T = e` is calculated: always `e`, after every event, written by nobody. Constraints and messages then refer to it. What must not follow later changes is copied by a message: `items: list Product from AddToCart;` (without `id`) keeps each product as it was at that moment. A scenario may also give such a field its starting value (`Cart AnnCart { items: [Lamp, Lamp]; }`), which is copied the same way; that lets a scenario start in the middle.

```
entity Stock {
  product: id Product;
  supplied: list Number from SupplyDelivered;          // a list collects: one entry per delivery
  reserved: Number = sum(s in StockShare where s.status == Reserved: count(x in s.order.cart.items where x == product));
  left: Number = sum(supplied) - reserved - sold;
  availability: Availability = if left <= 0 then NoneLeft else InStock;
}
constraint NotOversold { formula { forall s in Stock: s.left >= 0 } }
Warehouse -> ShowStock(Lamp, LampStock.availability) -> Ann   // in a story: whatever the record says then
```

Start with the few constraints whose breach costs somebody something (shipped unpaid, oversold, paid and nothing received). No invented deadlines.

The run reports lines that do not fit their message type, messages that arrive in the wrong state, senders that name something nobody told them about, and values that contradict the record. A constraint that counts things may filter: `sum(map(o in Order where o.items == Reserved: …))`.

A device described in a `knowledge` block is told what to do like anyone else, and can speak (`Reading` is an ordinary message). Its actions are the messages; whoever sends one must know that knowledge. `reads: Battery` sees it live. A story can repeat:

```
knowledge Batteries {
  device Battery { state charge: Number; action supplyGrid(power: Number, until: Number) { … } }
  message Reading { battery: id Battery; charge: Number; }
}
entity FleetBattery { battery: id Battery; charge: Number from Reading mirrors battery.charge; }  // the run measures how stale it is

story Readings at 0s every 30min {
  AnnBattery -> Reading(AnnBattery, AnnBattery.charge) -> Aggregator
}
Aggregator -> supplyGrid(AnnShare.power, Evening.end) -> AnnBattery
```

Several modules can keep their own copy of what one message says (`from Reading` at the aggregator and at the home). Each keeps it only if it took part in that message, so leaving out a receiver shows what happens when somebody is not told.
