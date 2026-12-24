# Pulse

**A place to design systems: a whiteboard whose sketches can run.**

Pulse is a formal language for brainstorming a system, alone, with others or with an AI assistant. You describe a situation, play it, look at it together and ask: would this really happen? Why does this module need to know about payments? How can we express global constraints? The questions and answers are the design work. The sketch and its run give you something concrete to ask about.

![The Pulse player: the data flow diagram, the code of the scenario and the trace, all at the moment Ann places her order](docs/images/player.png)

*An online shop, played: Ann places her order. The diagram, the scenario and the trace show the same message.*

You sketch with a few elements, and without databases, protocols or code:

- A `module` takes care of something and works with some `knowledge`. It is described from the outside, and its algorithms are never written.
- A `scenario` plays one situation with real values. Its stories are the **data flow**: each `message` that modules, people and devices send each other, in order. That is what defines a system.
- A `constraint` says what must always hold. It is checked, never enforced: keeping it is up to the design.

While you play with them, watch the **knowledge asymmetry**: different modules should know different things. When one knows everything, or all know the same, there is something to talk about.

The [guidelines](#design-guidelines) explain how to think about a design. The [examples](#simple-examples) show such sessions: what the LLM drafted, what the designer asked, and how the design changed.

It works for a new system and for rethinking one that exists. The result is a design you understand, not production code.

## Why?

**Software development turns vague wishes into precise code.** On the way, clients, domain experts, project managers, developers and customers make hundreds of decisions about the business logic and the design. Each of them knows a piece of the answer. What happens to a reserved item when the card is declined? Often nobody wrote that down, because nobody had thought of it yet.

**Precise requirements can't be written up front.** Once they leave no questions open, they are the code. Waterfall tried it anyway: everything was decided at the start, when people knew least, and the mistakes showed at the end, when changing them cost most. Many questions only come up while you work on the system, so understanding it and building it can't be separated.

**With LLMs the process is the same, but the level of detail changes.** People describe more and write less code. "Implement GTA 7" is a perfectly good sentence, and an LLM will turn it into code, making the decisions on the way, often without telling anybody that there was something to decide.

**Today a design lives in markdown files and in code, and its problems show up late.** Take one requirement: can a customer cancel an order they have paid for?

- **Markdown is too detailed, and nothing compiles it.** Page 1 says a customer can cancel until the order is shipped. Page 14 says a paid order can't be changed. They can't both be true, but nothing objects, and few people read all the pages. Nobody wrote who returns the money, and in a long text a gap doesn't show.
- **Code compiles, but it is full of technical detail.** The same decision is spread over database columns, transactions, calls to the payment provider, retries and error codes. The compiler checks that they fit together, not that the order makes sense.
- **So the design problem appears in production.** A customer cancels a paid order, and the money doesn't come back. By then, changing the design costs the most.

**Pulse highlights meaning and compiles design.** It is a language for the level between the wish and the code. It shows the key decisions and processes of a system in a very compressed but formal way, where people can discuss them.

- **It highlights meaning.** Each kind of meaning has its own place: states in a `lifecycle`, rules in a `constraint`, who tells whom in a `story`. All the states of an order are together, so you see how it gets from `Paid` to `Cancelled`, or notice that it can't. In a story you write what happens after that, and notice that nobody said who returns the money.
- **It compiles design.** What you wrote in one place is compared with what you wrote in another: the stories with the lifecycles, the messages with what each module knows, the run with the constraints. If only an unpaid order can be cancelled, and a customer in a story cancels a paid one, Pulse reports it. It is something like a compile error, but about the meaning.
- **It plays.** The same scenario always runs the same way, so everybody discusses the same thing. What you find out goes back into the sketch.

As with code, a design that compiles can still be wrong. Pulse finds only contradictions between things you wrote down, and the rest you notice yourself. It isn't a complete specification either. *It does not check the code against the design yet.* How the language should do that is an open design problem.

**Pulse is also where you make the architecture better.** Play a scenario and look at the design: one module needs too much knowledge, a message carries more than it should, a constraint breaks. Split the module, move the knowledge, change the messages, and play it again. Trying another architecture takes a few changed lines, not a rewrite, so you can compare several before you build one.

**Reality is the true teacher.** A design is made of what people know and what they assume, and in a run everybody behaves as somebody imagined. Real customers, machines and companies don't, and they show which assumptions were wrong. A parcel locker takes a closed door to mean that the parcel was picked up. That assumption is right there in the design, and anybody can read it, but it isn't obvious why it is a problem. Then a customer pulls the door too hard, and it bounces back and locks with the parcel inside. Pulse can help you discover such problems, but it can't guarantee by itself that a design is correct.

**The design has to be in somebody's head.** The goal is not to have a design in files, but to have one that the people who build and run the system understand. An LLM writes a whole model in minutes, and a model nobody has gone through is worth as little as code nobody has read. So go through it in small steps: read it, ask about it, correct it, and only then add to it.

## Design guidelines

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

### Unexpressed relationships

**A relationship that is real in the domain should be written in the model**, not left in a name or in the reader's head. A command is for one battery at one moment. If it is only called `NorthAt1245`, a reader can guess that, but no rule can use it and no run can check it. `Command[North, 12:45]` says it.

Such a gap is hard to see, because you know the relationship and read it into the words. Look for these signs:

- **A name is made of other names.** `NorthAt1245` is a battery and a moment. What do they have to do with each other?
- **The place in a list means something.** The fifth number is for the fifth quarter of an hour, and only you know that.
- **The same calculation keeps coming back.** Behind `start + i * 15min` there is a quarter of an hour that nobody has named.
- **The same steps or values stand in several places.** If one changes, does the other have to change too? If so, they are one thing, or one follows from the other. If not, they are only alike, and should stay apart.
- **You have to explain it.** Somebody asks what a line means, and you say "that one belongs to this one". What you just said is missing from the model.

**To test it, imagine every name replaced by A, B and C.** What you can no longer tell was only in the names. Then ask whether the design depends on it. If it does, write it down: as a field, a key, a calculated value, a message or a scene.

### The reality

**Make it real.** A model has two halves. One is the world: people, machines, weather, deadlines, other companies. The other is your design: who knows what, who decides, who tells whom. Work on both, in any order, and make each more real and more correct as you go. The design shows what you need to find out about the world, and the world shows where the design doesn't hold. It is like a rehearsal of production, where you choose the bad day.

Be most precise where the two touch: what a machine can really do, what is really measured, when it is really too late. A battery sells energy and also helps to keep the grid's frequency. As two contracts they look separate. But the battery has only one power and one meter, so who can say which contract got what? Nobody had to know this problem in advance. It shows once the battery is described as it is.

**Don't bend the world to save the design.** Change the world in the model when you learn that it really works differently, not because the design would fit better. If everything fits at once, ask what you left out or made too convenient.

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

**Start with an LLM, but don't trust its first design.** LLMs fail in typical ways. They produce a lot of plausible words that mean nothing for the system. They also miss things you have already told them. Tell one not to split modules by technology, and it may still give you "browser" and "server". That split describes 90% of all systems, so it says nothing about yours.

**Complexify.** Keep adding examples and system requirements. Each one asks more of the design. See where it breaks.

**Look at the knowledge.** Check how much each module knows. Sometimes one module is too big. Sometimes a module is disconnected from everything: nobody tells it anything, and it tells nobody.

### The history

Trying to write a system down brings up what you know about it and what you assumed wrongly. Keep the corrections in `history.md`: what was assumed, how it really is, and what changed.

More detailed questions to ask of a design: [`design.md`](plugins/pulse/skills/pulse/references/design.md).

## Common design mistakes

Short names for what often goes wrong in a design. The examples refer to them.

### The most common: it doesn't match reality

**The design sounds right, and nobody works like that.** This happens most when an LLM writes it: a step is invented, somebody is told what they would never be told, or the hard part is skipped. The run is clean, because a run only compares the model with itself. Look up a real system, or ask somebody who does the work what happened the last time. If one step was made up, the ones around it often were as well.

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

## Simple examples

Three small systems, each complete enough to run. Each shows one thing you can find by playing a design and asking about it. An LLM wrote them, and the first versions were wrong. What changed, and why, is under each example.

How to read them: `knowledge` is a subject with its things and messages. A `module` is a part of the system, with the knowledge it works with (`knows`), the data it is responsible for (`writes`), and the messages it can receive and send (`receives`, `sends`). A `constraint` is a rule that must always hold. A `scenario` plays one situation, and each line in it is a message from a sender to a receiver: `Ann -> PlaceOrder(Latte, card) -> Cashier`. Lines starting with `//` are comments.

### A café: what the barista has to know

Ann buys a latte. The cashier takes the order and the money, and the barista makes the drink.

```pulse
system Cafe {
  knowledge Drinks {
    enum Drink { Espresso, Latte }
    message DrinkReady { drink: Drink; }
  }
  knowledge Sales {
    knows: Drinks;

    enum PaidBy { card, cash }
    entity Guest;
    entity Order { drink: Drink; price: Number; paidBy: PaidBy; }
    message PlaceOrder { drink: Drink; paidBy: PaidBy; }
    message OrderPaid { order: Order; }
  }

  // Takes the order and the money.
  module Cashier {
    knows: Sales, Drinks;
    writes: Order;
    receives: PlaceOrder;
    sends: OrderPaid;
  }
  // Makes the drinks.
  module Barista {
    knows: Drinks;
    receives: OrderPaid;
    sends: DrinkReady;
  }
}
```

```pulse
scenario AnnBuysALatte {
  run until 10min;
  Guest Ann;

  story Latte at 1min {
    Ann -> PlaceOrder(Latte, card) -> Cashier
    new Order AnnOrder { drink: Latte; price: 4; paidBy: card; }
    Cashier -> OrderPaid(AnnOrder) -> Barista
    Barista -> DrinkReady(Latte) -> Ann
  }
}
```

The definition says that the barista knows only `Drinks`: it should not have to care about prices and cards. But it receives `OrderPaid`, and in the story the cashier sends it. That message is defined in `Sales` and carries the whole order, so whoever receives it has to understand `Sales`. The definition contradicts itself.

**What the run says:** `Barista must know Sales: OrderPaid`.

**A way out:** send only what the barista needs. Put a new message in `Drinks`, and use it in the story instead of `OrderPaid`:

```pulse
message MakeDrink { drink: Drink; }

Cashier -> MakeDrink(AnnOrder.drink) -> Barista
```

Now `Drinks` is enough, as the definition says. The cashier can change how people pay, and the barista never notices.

**What it shows about design:** what you tell somebody decides what they have to understand. No software is needed for that. If the cashier hands over the receipt, the barista has to find the drink among prices and payments. If the cashier writes "latte" on a cup and passes it on, the cup says all there is to know. That is `MakeDrink`, and many cafés work this way.

[Mistakes](#common-design-mistakes) in this design: **flat knowledge** (the barista has to understand sales to make a drink).

<details open><summary>How this example changed</summary>

```pulse
Ann -> Buy(Latte, card) -> Till
Till -> MakeOrder(AnnOrder) -> Barista
```

**The designer asked:** is `Buy` a request from the customer? Is `MakeOrder` a kind of confirmation? Nobody could tell whether it meant placing an order or preparing it.

**The designer asked:** why must the barista know `Sales`? The definition does not show it. The text gave only the result, without the message that causes it. Now a module also lists the messages it receives and sends, so the definition shows it.

**Now:** `PlaceOrder` is what Ann asks for, and `OrderPaid` is what has happened. The unfamiliar word "till" became a cashier.

[Mistakes](#common-design-mistakes) in writing the example: **vague name** (`MakeOrder`).

**Take from it:** notice vague names. If you have to ask what a message means, the design does not say it yet.

</details>

### A restaurant: two good decisions, one broken constraint

Ann books the window table by phone, from 19:00 to 21:00. Two minutes later Ben books the same table online, from 20:00 to 22:00.

```pulse
system Restaurant {
  knowledge Bookings {
    entity Guest;
    entity Table;
    entity Booking { table: id Table; begins: Time; ends: Time; }
    message AskForTable { begins: Time; ends: Time; }
    message Booked { table: id Table; }
  }

  // Answers the phone and writes bookings in a paper book.
  module FrontDesk {
    knows: Bookings;
    writes: Table, Booking;
    receives: AskForTable;
    sends: Booked;
  }
  // Takes bookings online.
  module Website {
    knows: Bookings;
    writes: Booking;
    receives: AskForTable;
    sends: Booked;
  }

  // At the same table, one booking ends before the other begins.
  constraint NotBookedTwice {
    kind: resource;
    formula {
      forall a in Booking:
        forall b in Booking where b != a and b.table == a.table: a.ends <= b.begins or b.ends <= a.begins
    }
  }
}
```

```pulse
scenario BothWantTheWindow {
  run until 1h;
  Table Window;
  Guest Ann;
  Guest Ben;

  story AnnCalls at 10min {
    Ann -> AskForTable(19h, 21h) -> FrontDesk
    new Booking AnnBooking { table: Window; begins: 19h; ends: 21h; }
    FrontDesk -> Booked(Window) -> Ann
  }
  story BenClicks at 12min {
    Ben -> AskForTable(20h, 22h) -> Website
    new Booking BenBooking { table: Window; begins: 20h; ends: 22h; }
    Website -> Booked(Window) -> Ben
  }
}
```

**What Pulse says before the run:** `Website writes Booking, but FrontDesk already does`.

**What the run says:** `NotBookedTwice` is broken when Ben's booking is made. Nobody did anything wrong: the website was never told about the phone booking. If Ben came at 21:00, both bookings would be fine.

**Ways out:** the front desk enters phone bookings on the website too, or each of them gets its own tables. The constraint stays the same, and the design decides how to keep it.

**What it shows about design:** two modules give away the same thing, and neither sees what the other has promised. Each does its own work correctly, and together they are wrong. Two paper books would fail in the same way as two databases.

[Mistakes](#common-design-mistakes) in this design: **duplication** (two modules decide who gets the table).

<details open><summary>How this example changed</summary>

```pulse
forall p in PhoneBooking: not (exists o in OnlineBooking: o.table == p.table)
```

**The designer said:** you are not checking whether the times overlap. With this rule, Ann on Monday and Ben on Friday would be a double booking. Everybody who has ever booked a table knows that this is fine.

**Then** bookings got a time: they begin and end. That changed the messages too: guests ask for a time, and the restaurant picks the table.

**The next version** had the times, but still two kinds of booking. The rule compared phone bookings with online ones, so two online bookings for the same table and time passed, and no run reported it:

```pulse
forall p in PhoneBooking:
  forall o in OnlineBooking where o.table == p.table: p.ends <= o.begins or o.ends <= p.begins
```

**Now:** there is one `Booking`, however it came in, and the rule compares every booking with every other. Only now does Pulse say that two modules write the same thing: the two names had hidden it.

[Mistakes](#common-design-mistakes) in writing the example: **rule without the domain** (a table booked for ever); **duplication** (a booking was two things).

**Take from it:** a constraint needs understanding of the domain. A table is booked for a time, not for ever. The language cannot know that and no run reports it, so think about what the words mean in real life before you write the formula.

</details>

### A parcel locker: closed is not picked up

A parcel locker is a wall of boxes with one screen. Enter your code, and the door of your box opens a little by itself and lights up, while the screen shows on a map where it is. Carl puts Ann's parcel in a box, and she gets a code for it. Two hours later she pulls the door too hard. It bounces back and locks before she can take the parcel out.

```pulse
system ParcelLocker {
  knowledge Lockers {
    // The box in the courier's hands, and later behind a door.
    entity Parcel;
    enum Light { Off, On }
    message Scan { parcel: id Parcel; }
    message EnterCode { code: Number; }
    message ShowOnMap { box: id Box; }
    message SayWrongCode;
    message PopOpen;
    message PullOpen;
    message PullTooHard;
    message PutIn { parcel: id Parcel; }
    message TakeOut;
    message PushShut;
    message ParcelScanned { parcel: id Parcel; }
    message CodeEntered { code: Number; }
    message DoorClosed;
  }

  // One for the whole locker.
  device Screen {
    knows: Lockers;
    state map: id Box? = none;
    in Ready {
      on Scan(parcel) => ParcelScanned(parcel);
      on EnterCode(code) => CodeEntered(code);
    }
    // Until the service says what to show.
    in ParcelScanned(parcel: id Parcel) {
      on ShowOnMap(box) => {
        map = box;
        Ready;
      }
    }
    in CodeEntered(code: Number) {
      on ShowOnMap(box) => {
        map = box;
        Ready;
      }
      on SayWrongCode() => {
        map = none;
        Ready;
      }
    }
  }

  device Box {
    knows: Lockers;
    state inside: id Parcel? = none;
    // Lit while its door is open.
    light: Light = if mode == DoorClosed then Off else On;
    in DoorClosed {
      // The door opens a little by itself.
      on PopOpen() => Ajar;
    }
    in Ajar {
      on PullOpen() => Open;
      on PullTooHard() => BouncingBack;
    }
    in Open {
      on PutIn(parcel) => inside = parcel;
      on TakeOut() => inside = none;
      on PushShut() => DoorClosed;
    }
    // The door bounces back and locks.
    in BouncingBack {
      wait 1s;
      DoorClosed;
    }
  }
  knowledge Deliveries {
    knows: id Parcel, id Box;

    entity Courier;
    entity Customer;
    // What the service has written down about a parcel.
    entity Delivery {
      parcel: id Parcel;
      customer: id Customer;
      box: id Box?;
      code: Number?;
      status: lifecycle;
    }
    lifecycle Delivery {
      OnItsWay -> Waiting on ParcelIsHere;
      Waiting -> PickedUp on ThanksForPickingUp;
    }
    message ParcelIsHere { delivery: id Delivery; box: id Box; code: Number; }
    message ThanksForPickingUp { delivery: id Delivery; }
  }

  // Finds a free box for each parcel, opens it for the right code, and keeps track of which parcels are waiting.
  module LockerService {
    knows: Lockers, Deliveries;
    writes: Delivery;
    receives: ParcelScanned, CodeEntered, DoorClosed;
    sends: PopOpen, ShowOnMap, SayWrongCode, ParcelIsHere, ThanksForPickingUp;
  }

  // A parcel that counts as picked up is no longer in its box.
  constraint PickedUpIsGone {
    kind: obligation;
    formula { forall d in Delivery: if d.status == PickedUp then d.box.inside != d.parcel }
  }
}
```

```pulse
scenario DoorBouncesBack {
  run until 3h;
  Courier Carl;
  Customer Ann;
  Parcel AnnParcel;
  Delivery AnnDelivery { parcel: AnnParcel; customer: Ann; }
  Screen Screen1;
  Box Box6;
  Box Box7;
  Box Box8;

  story Deliver at 5min {
    Carl -> Scan(AnnParcel) -> Screen1
    Screen1 -> ParcelScanned(AnnParcel) -> LockerService
    LockerService -> PopOpen() -> Box7
    LockerService -> ShowOnMap(Box7) -> Screen1
    Carl -> PullOpen() -> Box7
    Carl -> PutIn(AnnParcel) -> Box7
    Carl -> PushShut() -> Box7
    Box7 -> DoorClosed() -> LockerService
    LockerService -> ParcelIsHere(AnnDelivery, Box7, 4821) -> Ann
    change AnnDelivery by LockerService from ParcelIsHere { box; code; }
  }
  story PickUp at 2h {
    Ann -> EnterCode(4821) -> Screen1
    Screen1 -> CodeEntered(4821) -> LockerService
    LockerService -> PopOpen() -> Box7
    LockerService -> ShowOnMap(Box7) -> Screen1
    Ann -> PullTooHard() -> Box7
    Box7 -> DoorClosed() -> LockerService
    LockerService -> ThanksForPickingUp(AnnDelivery) -> Ann
  }
  story TryAgain after PickUp {
    Ann -> EnterCode(4821) -> Screen1
    Screen1 -> CodeEntered(4821) -> LockerService
    LockerService -> SayWrongCode() -> Screen1
  }
}
```

**What the run says:** `PickedUpIsGone` is broken. The locker only notices that the door was closed, and takes that for "picked up". Ann's code no longer works, and her parcel is behind the door. The next courier may even get that box for another parcel.

**The question for the designer:** how does Ann get it back?

- Ask on the screen "did you take it?" before it counts as picked up. Somebody who has it may walk away without answering, and the box stays taken.
- Let the code work for some minutes more, and show "open again" on the screen. The box cannot be used for another parcel until then.
- Put a sensor in the box. It knows, but every box needs one.
- Use doors that do not bounce back. Then it rarely happens, but every locker has to be changed.

**What it shows about design:** the system takes a sign for the fact. "The door was closed" is all it can notice, and "the parcel was taken" is what it writes down. A receptionist who hears the door and crosses Ann off the list makes the same mistake.

[Mistakes](#common-design-mistakes) in this design: **sign taken for the fact** (a closed door is not a parcel taken); **no way back** (the code is dead, and the parcel is behind the door).

<details open><summary>How this example changed</summary>

```pulse
Carl -> BringParcel(Ann) -> LockerService
Door7 -> DoorClosed(Door7) -> LockerService     // never comes: Carl left the door open
```

**The designer asked:** are you using Ann as a parcel? The first version was about a courier, and there was no parcel in it at all.

**The designer said:** the door closes itself, instead of Carl closing it. Carl's part was missing from the story.

**The designer said:** a courier who leaves the door open is not the interesting accident. Closing the door by accident, with the parcel still inside, is more realistic, and then how do you get it back?

**The designer asked:** where is the parcel put in? In the next version it was in the box from the start, as if by magic.

**The designer said:** people do not forget the one parcel they came for. The LLM had let Ann forget it. What really happens: you open such a door too hard, and it bounces back and locks.

**The designer said:** there are many boxes in a locker, and a step is missing. Some lockers have a keypad on every box, others one large screen. Ours has the screen: the door opens a little by itself and lights up, and a map shows where it is. The LLM had one box, and no word on how Ann gives her code or finds the door.

**Now:** the parcel is a thing that is in the box or not, whatever the locker believes. Carl puts it there, and the box and the code come from the message to Ann. What the service believes is written in the delivery, a thing of its own: the first versions had one `Parcel` for both, so the box in Carl's hands had a code and a status.

[Mistakes](#common-design-mistakes) in writing the example: **missing thing** (the parcel); **invented thing** (the parcel was in the box from the start, and nobody put it there).

**Take from it:** read each line as a sentence, because "Carl brings Ann" shows that a thing is missing. Ask how the things really behave, such as a door that bounces. Walk through it as the person who stands there: what do I see, what do I touch, how do I know which door? And ask of everything that is there at the start how it got there.

</details>

## Data flow

Two designs with the same modules can be very different systems. What makes the difference is what flows between them. Each line of a scenario is one step of that flow: sender, message with its values, receiver.

```pulse
Ann -> PlaceOrder(AnnCart) -> Checkout
Checkout -> ReserveItems(AnnOrder) -> Warehouse
Warehouse -> ItemsReserved(AnnOrder) -> Checkout
```

A module can't look into another's data: it asks, or is sent a copy. So the diagram, and what each module has to know, follow from the messages.

**A `story` is one continuous piece of behaviour**, such as storing one part. Its lines follow each other, and it waits where the world has to answer first: here, until the belt says that the part arrived. A larger system, such as a factory, is many stories running side by side on one clock, joined by what starts them:

```pulse
story Store at 5s {
  Warehouse -> Transfer(gate, belt.entry) -> Robot
  belt -> Arrived(belt.end) -> Warehouse
  Warehouse -> PartIsIn(Part1) -> Machining
}
story Mill after Store, PrepareMachine {
  Machining -> Mill(Part1) -> Cnc
}
story CheckStock at 8h every 1h {
  Warehouse -> StockCount(Stock1.left) -> Purchasing
}
```

- `at`: at a moment, and with `every` again and again.
- `after`: when other stories are finished.
- `for`: the same story for each item of a list, or for each pair: `story Store for (part, start) in [(Part1, 5s), (Part2, 35s)] at start { … }`. The run calls them `Store[Part1]` and `Store[Part2]`, and `after Store` waits for both. Inside a story, `for part in [Part1, Part2] { … }` repeats lines, one pass after the other. `for q: Quarter in 12:00..13:00` goes through the quarters of an hour.
- A message from a device: a device says the state it goes into, and the story goes on when it does. If it never comes, the run says who is still waiting, and what the device is doing instead.

**Some steps are the same every time.** Whoever orders, the shop prepares the order in the same way. Written out in every story, the copies drift apart, and nobody sees that they were meant to be the same. A `scene` says it once, and a story plays it by name:

```pulse
scene PrepareOrder(order, packing) {
  new Order order by Checkout from PlaceOrder { cart; }
  Checkout -> HoldItems(order.cart.items) -> Warehouse
  new Packing packing by Warehouse from HoldItems { items; }
  Warehouse -> ItemsHeld(packing) -> Checkout
}

story AnnOrders at 10h {
  Ann -> PlaceOrder(AnnCart) -> Checkout
  play PrepareOrder(AnnOrder, AnnPacking)
}
story BenOrders at 11h {
  Ben -> PlaceOrder(BenCart) -> Checkout
  play PrepareOrder(BenOrder, BenPacking)
}
```

The message that starts it stays in the story, so you still see why it happens. A scene makes no decisions: where things can go another way, it ends, and the story goes on.

## Data formation

The data flow says who tells whom. The **data formation** says how things come to be and how they change: who does it, out of what, and because of which message. In a story that is `new` and `change`:

```pulse
Mia -> AddProduct(80 EUR, "a desk lamp") -> Catalog
new Product Lamp by Catalog from AddProduct { price; description; }

Catalog -> ShowProducts([Lamp]) -> Ann
new Cart AnnCart by Ann { items: [Lamp]; }

Mia -> ChangeProduct(Lamp, 95 EUR, "a desk lamp") -> Catalog
change Lamp by Catalog from ChangeProduct { price; }
```

The line says everything it sets: `{ price; }` takes the price from the message. Some values are worked out instead: `total: EUR = sum(x in items: x.price);` is always the sum of what is in the cart.

### Copies and ids

**Everything is a copy or an id.** When Catalog shows Ann a lamp, she gets a copy: the lamp as it was at that moment. An id says only which lamp, and whoever needs to know more asks Catalog.

**Whoever makes a thing owns it**, and only the owner changes it. Others aren't told of a change by themselves, so their copies get old.

**An old copy is sometimes right.** An order keeps the price Ann agreed to. A cart is different: if the price went up while it was open, the shop has to notice. Pulse reports this as *use after change*: what was copied, who changed it, and who used it.

This looks like bookkeeping, but a scenario with only messages hides a lot. In our shop, a payment appeared out of nowhere, and the warehouse set goods aside for an order nobody had told it about. Saying how each thing came to be brought up two kinds of questions.

### What is it?

These are questions of **ontology**: what exists, and what makes it that thing and not another.

- **Who makes it?** The supplier says that there is a new lamp, but the catalog makes the product.
- **Is it still the same one?** When the price goes up, it's the same lamp, changed. It isn't a second lamp.
- **What does it belong to?** A command is for one battery and one quarter of an hour. Called `NorthAt1245`, it only hints at that. `entity Command[battery: id Battery, quarter: Quarter] { … }` says it: the command is `Command[North, 12:45]`, in stories and in rules, and a rule can compare it with the one before. If the design makes a second one, the run reports it.
- **The thing, or only which one?** A cart that adds up prices needs a copy of the products (`Product`). A payment company needs to know which payment, and nothing about it (`id Payment`).
- **Does it exist by itself?** A cart's total is worked out from its items. It can't be set, only the items can.

### When is it true?

These are questions of **consistency over time**. A value is true at a moment, and things move on.

A shop shows Cara a cart of 80 euros. While Cara thinks about it, the price goes up to 95. Then Cara orders. The order holds a copy of the cart, so it says 80, and the shop has to decide whether it sells at that price. In our shop it doesn't: Checkout asks Catalog how the products are now, and refuses the order with the reason.

- **Use after change**: somebody uses a copy after the original has changed. The design has to choose: keep to what was agreed, refuse it when it is out of date, or hold it for a while.
- **Drift**: a module keeps a record of the world, such as what is on a shelf, and the world moves on without it.

### What Pulse can tell you

Because every change is written down, Pulse works a bit like a compiler for the design. It reports something made from a message its maker never heard, a thing changed by somebody who doesn't own it, a copy of something nobody sent, and a value worked out through an `id`. Use after change is reported much like the Rust language's compiler does for code: where it was copied, where it changed, and where it was used.

None of this is about technology. A paper shop has the same questions: who writes the order down, is this the same order, and does the price on the tag still count?

## Knowledge organization

The data flow says who tells whom, and the data formation how things come to be. The **knowledge organization** says how the understanding of the domain is divided: what somebody has to understand, and what they can do without.

A `knowledge` block is an area of competence, such as warehousing, returns or card payments. It is what you have to understand to do that work, or to deal with whoever does it. The things, states and messages in it are only its words.

| Knowledge | What it understands | Who needs it |
|---|---|---|
| `Warehousing` | how items are held, packed and handed over | Warehouse does it; Checkout, OrderDesk and ReturnsDesk ask for it |
| `Orders` | what the shop has promised to a customer | Checkout and OrderDesk, who share the work; ReturnsDesk |
| `Paying` | asking for money, having it, giving it back | everybody in the shop who deals with money |
| `CardPayment` | how a bank holds money on a card and takes it later | Payments and the payment provider |

### Knowledge and modules

They overlap a lot, and that is normal. Warehousing is a competence, and somebody has to be good at it, so there is a warehouse. But **the module does the work, and the knowledge is what has to be understood.** Checkout is not a warehouse, yet it has to know what it means that items are held.

Look closer where they don't match:

- **Several modules work from the same knowledge**, such as Checkout and OrderDesk with orders. Are they really two modules?
- **A module stands between two.** Payments understands both what the shop asks for and how cards work. Translating is its job.
- **Nobody takes care of it**, such as the names of illnesses. It may be a vocabulary that everybody shares, or a module is missing.
- **A module needs nearly all of it.** Maybe its work is like that, or the knowledge is divided badly.

### How to divide it

1. **Start with the work.** What would a new person have to learn to do it? Packing parcels and getting money from a bank are two different trainings, so they are two blocks.
2. **Split where others need only a part.** A shop needs to know that the money is secured, not how a bank holds it. That is why `Paying` and `CardPayment` are apart. If customers can also pay by invoice one day, orders stay as they are.
3. **Keep together what changes together.** If every new rule about returns changes two blocks, the line between them is in the wrong place.
4. **Listen to the words.** Where the same word means something else, you are in another area. A return is money owed for the returns desk, and a parcel for the courier.
5. **Place the things last.** Each entity, state and message goes where it is understood. A block can be without entities: `Paying` has only messages.

### What rests on what

One block can need another. You can't explain an order without products, so `Orders` knows `Products`. You can explain packing without orders: a warehouse packs a list of items for anybody. The block says it in its first line:

```pulse
knowledge Orders { knows: Products, id Payment; }
knowledge Warehousing { knows: id Product; }
```

- **Often an id is enough.** An order remembers which payment is its own, and needs to know nothing else about it. The payment doesn't know what it is for.
- **Formulas count too.** If the stock is counted from orders, warehousing rests on orders, although no message says so.

Pulse reports what a block uses without saying so. Nothing is passed on: whoever knows `Orders` does not know `Products` through it. Don't just add the missing line, because then the report is gone and the dependency stays. Ask first whether an id is enough, whether something is in the wrong block, or whether the block is really two.

## The elements of the language

Each element makes you answer a question about the real system. An answer you don't have is worth finding out, or marking as an assumption.

| Element | What it is | What to ask about reality | Example |
|---|---|---|---|
| `knowledge` | A subject: the things, states and messages that belong together, and the other subjects it rests on (`knows`). | Do the people who do this work use these words, and mean this by them? Can this be understood without the others? | `knowledge Orders { knows: Products; … }` |
| `entity` | A thing the system deals with, and its data: its record of it. A thing on the floor is an `object`, and the system keeps a record of it. | Is it really one thing, or several under one name? Who writes down each value, and when? | `entity Order { cart: Cart; total: EUR; status: lifecycle; }` |
| `unit` | What a number measures. The model names its own; those of time are there. | What is it counted in, and do both sides mean the same by it? | `unit MWh = MW * h;` |
| `lifecycle` | The states a thing goes through, and which message moves it. | How does it begin, go wrong and end? Can it get stuck? | `lifecycle Order { Placed -> Accepted on OrderConfirmed; }` |
| `message` | What a module, a person or a device can tell another. | Would they really tell them this, and how do they know it themselves? | `message OrderConfirmed { order: id Order; }` |
| `id` | Only which thing it is. Without it, a copy of the thing, as it was when it was sent. | Does this module need what is in it, or only which one it is? | `order: id Order` |
| `new`, `change` | Something comes into being, or becomes different: who does it, because of which message, and which values it sets. `new or change` makes the thing if it is not there, and changes it if it is. | Who does this really, and what told them to? | `change Lamp by Catalog from ChangeProduct { price; }` |
| `module` | A part of the system that takes care of something: the knowledge it works with (`knows`; `id Order` is only which order), the data it is responsible for (`writes`), and the messages it can receive and send (`receives`, `sends`). | Who is really responsible? Do they have what they need at that moment? | `module Checkout { knows: Orders; writes: Order; receives: PlaceOrder; sends: OrderConfirmed; }` |
| `constraint` | A rule that must hold. It is checked, not enforced. | Who loses what when it breaks? Is it a real rule, or one we made up? | `constraint NotOversold { kind: resource; formula { forall s in Stock: s.left >= 0 } }` |
| `issue` | A problem the design is known to have: who reads whose things. What it covers is silenced, and the run lists it under the issue. Its comment says what is wrong. | Is it still true? What would fixing it take? | `issue OrderDeskLooksUpOrders { by: OrderDesk; reads: Order; }` |
| `device` | A machine or a person that moves or changes things in the world, and takes time for it. It stands outside the knowledge blocks, and says what it `knows`. It is always in one of its states (`in`), and does there what the state says: until something holds (`wait until`), or until it is told something. | What can it really do and notice, how long does it take, and what does it do by itself? | `device Battery { state charge: MWh; in Running { until charge <= lowest { charge -= power * dt; } Empty; } … }` |
| `object` | A thing in the world: a panel, a shield, a stack. Only the world and devices touch it. A module knows of it only by what it is told, and keeps a record of its own. | What lies where, and how does the system find out? What does its label say? | `object RealPart { code: id Part; }` |
| `element` | A part of a device that moves and holds things: a gripper, a deck. | What can it hold, and what happens to the thing when it lets go? | `element tool carries RealPart;` |
| `fault` | What physically goes wrong with a device: values change, a part falls. The scenario says when it comes. An `on` for it is the sensor that notices, and a device without one never finds out. | What breaks, and who notices, and how soon? | `fault motorFails {}` |
| `scenario` | One situation: who and what is there, and the stories that happen in it. A variation continues another scenario, also one that is imported from another file, and can say what is different at the start (`start { change Lamp { price: 60; } }`). | Has this happened, or could it? What happened the last time? | `scenario AnnCancels extends AnnBuysALamp { … }` |
| `story` | One continuous piece of behaviour, as data flow. Stories run side by side and start each other. | Who or what really starts this, and what does it wait for? | `story Ship after Pack { … }` |
| `scene` | Lines that several stories have in common, written once. A story plays them by name, with its own things, and they run as if written there. | Is it really the same each time? | `play PrepareOrder(AnnOrder, AnnPacking, AnnPayment)` |

Numbers with units convert by themselves: `power * 15min` is an energy, and `charge / power` a length of time. Pulse reports where they don't fit, such as `MW` added to `MWh`, or sent where `MWh` is expected. `Time` is a moment (`12:45`, `1d + 17:00`), `Duration` a length of time, and `Interval` lasts from one moment until another (`12:53..13:20`, the end not in it). `type Quarter = Interval every 15min;` is one that only starts at a quarter of an hour, so its start is enough: `12:45`. A number written into a field is in the unit of the field (`capacity: 6;`); in a formula it needs its own (`missing <= 0.01 MWh`). `Number` is for counts, and for what you haven't decided yet. Units can be multiples (`unit MW = 1000 kW;`). A price per MWh and one per MW and hour are kept apart: the first is for energy, the second for power kept ready.

A module is described from the outside: `knows` lists the knowledge it works with, and `writes` the data it is responsible for. `receives` and `sends` (optional) list the messages it can be told and can tell. Who is at the other end, and in what order, is in the stories. Pulse reports a message that a story plays and the module does not list, and one that is listed and no scenario plays: when does that happen? How it does its work inside is left out on purpose. The full language is in [`language.md`](plugins/pulse/skills/pulse/references/language.md), and a whole model in [`src/models/shop`](src/models/shop).

A `knowledge` block says in the same way which others it `knows`: see [Knowledge organization](#knowledge-organization).

**Things in the world.** A physical thing is two things in a model: the `object` on the floor, and the system's `entity`, its record of it. The system can't touch the object. It learns of it by what devices and people tell it: a scanned label, an arm that says it has put something down. Where it lies is the world's, and the system's own idea of that is a copy that can be wrong. Devices find things by place, the way a gripper or a light sensor does:

```pulse
object RealPart { code: id Part; }                       // the panel on the floor; its label names the record
entity Part { article: id Article; }                     // the system's record of it

device Arm {
  knows: Moving;
  cycle: Duration;
  element tool carries RealPart;                         // a vacuum gripper takes a part, never a stack
  in Transferring(from: Location, to: Location) {
    move tool to point(from) over cycle / 3;
    let thing = RealPart at from;                        // whatever lies there, the top one; maybe nothing
    if thing != none then { attach thing to tool; }
    move tool to point(to) over cycle / 3;
    if thing != none then { detach thing into to; }
    TransferDone(from, to);
  }
  fault motorFails {}                                    // what happens: the motor stops
  on motorFails() => Failed;                             // its drive notices, and the arm stops where it is
}
```

A scenario puts the object somewhere (`new RealPart LeftPanel in mll { code: Left01; }`), and says when a fault comes (`WarehouseRobot1 does motorFails`). A module that names `LeftPanel`, even by id, is an error: in the real system it would need a camera or a scanner to know it. `object Package = RealPart | Shield | Stack;` names several kinds as one, for a belt that takes whatever is put on it.

**Is the model true?**

A **model** is everything you wrote in Pulse about one system: the modules, knowledge and constraints, and the scenarios.

- Hold every problem a run shows against reality. If it can really happen, it is about the design. If not, the model is wrong.
- Replay something that really went wrong, with its real numbers. If the model doesn't show the problem, something is missing from it.
- Let somebody who does the work read the stories. A run only compares the model with itself; they compare it with their day.

## The runtime

The runtime plays a scenario on its own clock, event by event. Nothing is random, so the same scenario always runs the same way.

**What it does**

- Delivers each message, records its values, and moves the status of the things it is about.
- Simulates devices over time: a belt moves a part, a battery loses charge.
- Runs the stories side by side, and starts the ones that wait for others.

**What it checks on the way**

- Does every constraint still hold?
- Was the sender told what it says, or is it its own?
- Was the thing in a state in which this message makes sense?
- Is any story waiting for something that never comes?
- Did a device change by itself, with nobody waiting to hear of it?
- Has the original changed since somebody got the copy they use?

**What it does not do.** It never decides for a module: the decisions are yours, and you write them in the stories. It never repairs anything either. If the design allows a mistake, the mistake happens and you see it.

**What you get:** everything that happened in order, the state at every moment, the broken constraints, and what each module had to know.

## If you found `.pulse` files in a project

They describe how a system is meant to work. Start with these:

| File | What it tells you |
|---|---|
| `x.pulse` | the modules, what each one takes care of, and the constraints |
| `scenarios/*.pulse` | the scenarios: their stories, message by message |
| `history.md` | why the design looks like this, and which ideas did not work |
| `x.layout.pulse` | only where things are drawn; skip it |

Read the comments in `x.pulse` first, then one scenario from top to bottom. Or watch it in the browser (below), which is easier.

## What to look at in a run

Before it plays anything, Pulse reports **errors**: the model is wrong as written (a name that is not there, a value of the wrong type). Fix them first. Everything else is a **problem** of the design. A run does not judge the design. It shows where to start asking:

- **A broken constraint**: in this scenario the design allows something that must not happen.
- **Somebody else's thing**: a module read or changed what another made. Who should send it, or be asked?
- **A story that does not add up**: a module or a person named or said something nobody told them. Either a message is missing, or the knowledge is in the wrong place.
- **A knowledge block that uses another without saying so**: the two are tied together where nobody decided it.
- **Drift**: a module's own copy of some data no longer matched the original.
- **Possible**: it did not go wrong in this run, but it could have. Somebody agreed to a value that is looked up again later.
- **Still waiting**: somebody waits for an answer that never comes.
- **Known issues**: problems the model declares with `issue`, often in a model of a system as it runs today. What one covers is silenced and listed under it, and a new problem stays visible. An issue that silences nothing is reported: is the problem gone?

These are questions for the people who design the system, not always mistakes. Some scenarios break a constraint on purpose to show what happens. And a run without problems does not prove the design right: it only played the scenarios somebody wrote down.

## Watch it in the browser

You need Node 22.18 or later, and nothing else to install.

```sh
git clone https://github.com/scrimix/pulse
node pulse/scripts/play.mjs pulse/src/models    # or the folder with your own models
```

Open the address it prints, pick a scenario and play it, or step through it with the arrow keys. The diagram, the state of every module and the code can be open side by side, and they all show the same moment. The page follows the files as you change them.

Below them, **Problems** lists what the run found, and a click opens the line it comes from. **Knowledge** shows which module understands what: a column that is nearly full may be a god module.

## Write it in VS Code

The extension for `.pulse` files colours them as the player does and formats them (Format Document). Ctrl+click on a name goes to where it is defined, also in another file: a message, a module, a scene. Ctrl+click on the definition lists everywhere it is used, which quickly shows how much depends on one message.

To install it, open the Extensions panel → ⋯ → Install from VSIX, and pick `plugins/pulse/skills/pulse/assets/pulse-language.vsix` from this repository. With the Claude Code plugin (below), just say "install the Pulse editor extension". Then run **Developer: Reload Window**.

## Design with Claude Code

In a terminal:

```sh
claude plugin marketplace add scrimix/pulse
claude plugin install pulse@pulse
```

Then, in a new Claude session in your project: "help me design how orders and stock work together", or "explain the Pulse model in `design/`". More in [`plugins/pulse/README.md`](plugins/pulse/README.md).

## For agents

- To explain a model, read `x.pulse`, its scenarios and `history.md`, then run it: `node scripts/run-scenario.mjs <scenario file> --all --brief`. Do not guess what a run would show.
- To write or change one, read [`SKILL.md`](plugins/pulse/skills/pulse/SKILL.md) and [`language.md`](plugins/pulse/skills/pulse/references/language.md) first.
- A model describes the intended design. The code may do something else, so check before you claim that it does the same.
- To work on Pulse itself, read [`AGENTS.md`](AGENTS.md).
