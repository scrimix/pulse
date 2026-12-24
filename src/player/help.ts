// The help: what Pulse is and how to design with it, a page at a time. README.md says the same; change both.
// Not how the buttons work, and not what the open model is about.

export const HELP: { title: string; page: string }[] = [
  {
    title: 'What is Pulse?',
    page: `<p><b>A place to design systems: a whiteboard whose sketches can run.</b></p>
<p>Pulse is a formal language for brainstorming a system, alone, with others or with an AI assistant. You describe a situation, play it, look at it together and ask: would this really happen? How does she know that? Why does this module need to know about payments? The questions and answers are the design work. The sketch and its run give you something concrete to ask about.</p>
<p>You sketch with a few elements, and without databases, protocols or code:</p>
<ul><li>A <i>module</i> takes care of something and works with some <i>knowledge</i>. It is described from the outside, and its algorithms are never written.</li><li>A <i>scenario</i> plays one situation with real values. Its stories are the <b>data flow</b>: each <i>message</i> that modules, people and devices send each other, in order. That is what defines a system.</li><li>A <i>constraint</i> says what must always hold. It is checked, never enforced: keeping it is up to the design.</li></ul>
<p>While you play with them, watch the <b>knowledge asymmetry</b>: different modules should know different things. When one knows everything, or all know the same, there is something to talk about.</p>
<p><b>Design guidelines</b> explains how to think about a design. <b>Examples</b> shows such sessions: what the LLM drafted, what the designer asked, and how the design changed.</p>
<p>It works for a new system and for rethinking one that exists. The result is a design you understand, not production code.</p>
<h3>Why?</h3>
<p><b>Software development turns vague wishes into precise code.</b> On the way, many people, from clients and domain experts to developers, make hundreds of decisions about the business logic and the design. They can't all be written up front: once the requirements leave no questions open, they are the code.</p>
<p><b>With LLMs the process is the same, but the level of detail changes.</b> People describe more and write less code. "Implement GTA 7" is a perfectly good sentence, and an LLM will turn it into code, making the decisions on the way, often without telling anybody.</p>
<p><b>Today a design lives in markdown files and in code, and its problems show up late.</b> Markdown is too detailed, and nothing compiles it: page 1 says a customer can cancel until the order is shipped, page 14 says a paid order can't be changed, and nothing objects. Code compiles, but it is full of technical detail: the compiler checks that the parts fit together, not that the order makes sense. So the problem appears in production, when a customer cancels and the money doesn't come back.</p>
<p><b>Pulse highlights meaning and compiles design.</b> It is a language for the level between the wish and the code, and shows the key decisions and processes of a system in a very compressed but formal way. Each kind of meaning has its own place: states in a <i>lifecycle</i>, rules in a <i>constraint</i>, who tells whom in a <i>story</i>. So you see how an order gets from <i>Paid</i> to <i>Cancelled</i>, or notice that it can't. Where things you wrote in different places contradict each other, you get something like a compile error, but about the meaning. And the same scenario always plays the same way, so everybody discusses the same thing. <span class="note">It does not check the code against the design yet.</span></p>
<p><b>Pulse is also where you make the architecture better.</b> Split a module, move knowledge, change the messages, and play it again. Trying another architecture takes a few changed lines, not a rewrite.</p>
<p><b>The design has to be in somebody's head.</b> The goal is not a design in files, but one that the designer understands. An LLM writes a whole model in minutes, and one that nobody has gone through is worth little. Go in small steps: read it, ask about it, correct it, and only then add to it.</p>
<p><b>Reality is the true teacher.</b> A design is made of what people know and what they assume, and reality shows which assumptions were wrong. A parcel locker takes a closed door to mean that the parcel was picked up. Anybody can read that in the design, but it isn't obvious why it is a problem, until a customer pulls the door so hard that it bounces back and locks with the parcel inside. Pulse can help you discover such problems, but it can't guarantee by itself that a design is correct.</p>`,
  },
  {
    title: 'Design guidelines',
    page: `<h3>The shape</h3>
<p>Any system can be drawn as one black box with an input and an output, or as thousands of pieces. A useful design has just the right amount of complexity: something like 5-10 modules exchanging meaningful information.</p>
<p>A module can be a user, a service, a file, or a part that isn't a separate entity but is necessary semantically. To find the right size, look at the messages. If the messages between two modules don't matter to the design, make them one module. If something important happens inside a module and no message shows it, split the module.</p>
<h3>The level of detail</h3>
<p>Write down the essential meaning of the system and leave out the implementation. Algorithms, protocols and data formats are abstracted away. What stays is the complexity that belongs to the business itself, and would be there with any technology.</p>
<p>A module is described by what it takes care of, the knowledge it works with and the messages it exchanges. A scenario says what the module decided, not how it got there.</p>
<p>If you had to write the algorithms, the sketch would have no point.</p>
<h3>Knowledge asymmetry</h3>
<p>Every module works with some set of domain concepts: drinks, orders, payments. That set is its knowledge, whether you planned it or not.</p>
<p>The goal is <b>knowledge asymmetry</b>. A god module that knows everything is bad, but so are tens of modules that all share the same knowledge.</p>
<p>Scenarios show the data flow, and with it how the modules depend on each other. Each message reveals what its receiver must know to understand it. To see what a module really knows, read the messages it receives.</p>
<p><b>Knowledge comes along by accident.</b> A module needs one value and gets a whole object, with everything attached to it. Now it depends on concepts it has no use for, and breaks when they change. Joe Armstrong, who created Erlang, said it about object-oriented languages: you wanted a banana, but got a gorilla holding the banana and the entire jungle.</p>
<p><b>The symptom doesn't name the cause.</b> When the knowledge is spread badly, something in the design is wrong, but it may not be clear what. Maybe a module should be split, a message should carry less, or a concept is missing. Working that out is the design work.</p>
<h3>Unexpressed relationships</h3>
<p><b>A relationship that is real in the domain should be written in the model</b>, not left in a name or in the reader's head. A command is for one battery at one moment. If it is only called <i>NorthAt1245</i>, a reader can guess that, but no rule can use it and no run can check it. <i>Command[North, 12:45]</i> says it.</p>
<p>Such a gap is hard to see, because you know the relationship and read it into the words. Look for these signs:</p>
<ul><li><b>A name is made of other names.</b> <i>NorthAt1245</i> is a battery and a moment. What do they have to do with each other?</li><li><b>The place in a list means something.</b> The fifth number is for the fifth quarter of an hour, and only you know that.</li><li><b>The same calculation keeps coming back.</b> Behind <i>start + i * 15min</i> there is a quarter of an hour that nobody has named.</li><li><b>The same steps or values stand in several places.</b> If one changes, does the other have to change too? If so, they are one thing, or one follows from the other. If not, they are only alike, and should stay apart.</li><li><b>You have to explain it.</b> Somebody asks what a line means, and you say "that one belongs to this one". What you just said is missing from the model.</li></ul>
<p><b>To test it, imagine every name replaced by A, B and C.</b> What you can no longer tell was only in the names. Then ask whether the design depends on it. If it does, write it down: as a field, a key, a calculated value, a message or a scene.</p>
<h3>The reality</h3>
<p><b>Make it real.</b> A model has two halves. One is the world: people, machines, weather, deadlines, other companies. The other is your design: who knows what, who decides, who tells whom. Work on both, in any order, and make each more real and more correct as you go. The design shows what you need to find out about the world, and the world shows where the design doesn't hold. It is like a rehearsal of production, where you choose the bad day.</p>
<p>Be most precise where the two touch: what a machine can really do, what is really measured, when it is really too late. A battery sells energy and also helps to keep the grid's frequency. As two contracts they look separate. But the battery has only one power and one meter, so who can say which contract got what? Nobody had to know this problem in advance. It shows once the battery is described as it is.</p>
<p><b>Don't bend the world to save the design.</b> Change the world in the model when you learn that it really works differently, not because the design would fit better. If everything fits at once, ask what you left out or made too convenient.</p>
<h3>The correctness</h3>
<p>Pulse does not guarantee correctness. It gives you a formal, constrained way to define a system and run it in the abstract. Correctness also depends on how well the design matches reality, so do the research: similar existing systems, your current codebase, the people who do the work. The design has to be real but simplified: distilled requirements.</p>
<p>Constraints state precisely what must hold, without saying how to maintain it. One constraint, like "robots never overlap in space", can dictate the whole design. Writing it down does not make it hold: Pulse checks constraints and never enforces them, so something in the design has to keep them.</p>
<p>A scenario is a claim about the system: "this is what happens when two guests want the same table". Play it, and let the people who do the work say where it is wrong. Start with one or two common situations. Once people have gone through them and corrected them, add more, down to the rare ones. Seven scenarios of which one was read bring less than one that everybody understood.</p>
<h3>The noise</h3>
<p>Architecture is not the technology stack. The database, programming language and protocol can all be swapped, so leave them out. Retrying an HTTP request is noise. Retrying a payment without starting the checkout again is a system requirement.</p>
<h3>Before software</h3>
<p>People were running systems long before software: a shop, a post office, a restaurant. Somebody takes the order, somebody keeps the book, and notes go from hand to hand. Those are architectures too, with modules, messages and records. Software took over many of their words: cart, order, receipt, queue, inbox, file.</p>
<p><b>Could people do it with paper?</b> Play the design with people, notes and notebooks. If the problem is still there, it is in the design, and other technology won't remove it. If a module has nothing to do in the paper version, ask what it is for.</p>
<p><b>Virtual exchanges bring new ownership problems.</b> A physical thing is in one place, so it is clear who has it. The last lamp in Ann's cart is no longer on the shelf, and Ben cannot take it. In an online shop her cart is only a list, and Ben can still buy the lamp. Data is not handed over either: it is copied, the sender still has it, and the copies can come to differ. So the design has to say what the physical world settled by itself: who owns it, and from which moment.</p>
<h3>The iteration</h3>
<p><b>Start with an LLM, but don't trust its first design.</b> LLMs fail in typical ways. They produce a lot of plausible words that mean nothing for the system. They also miss things you have already told them. Tell one not to split modules by technology, and it may still give you "browser" and "server". That split describes 90% of all systems, so it says nothing about yours.</p>
<p><b>Complexify.</b> Keep adding examples and system requirements. Each one asks more of the design. See where it breaks.</p>
<p><b>Look at the knowledge.</b> Check how much each module knows. Sometimes one module is too big. Sometimes a module is disconnected from everything: nobody tells it anything, and it tells nobody.</p>
<h3>The history</h3>
<p>Trying to write a system down brings up what you know about it and what you assumed wrongly. Keep the corrections in history.md: what was assumed, how it really is, and what changed.</p>`,
  },
  {
    title: 'Common mistakes',
    page: `<p>Short names for what often goes wrong in a design. The examples refer to them.</p>
<h3>The most common: it doesn't match reality</h3>
<p><b>The design sounds right, and nobody works like that.</b> This happens most when an LLM writes it: a step is invented, somebody is told what they would never be told, or the hard part is skipped. The run is clean, because a run only compares the model with itself. Look up a real system, or ask somebody who does the work what happened the last time. If one step was made up, the ones around it often were as well.</p>
<h3>Who knows and who decides</h3>
<ul><li><b>Duplication</b>: the same data, knowledge, decision or module in two places.</li><li><b>God module</b>: one module knows everything.</li><li><b>Flat knowledge</b>: every module knows everything.</li><li><b>Deciding without knowing</b>: nobody told the module what it needs.</li><li><b>Old copy</b>: the world changed, and the module wasn't told.</li><li><b>Second look</b>: somebody agreed to a value, and it was looked up again after it could have changed.</li><li><b>Module with nothing to do</b>: nothing would go differently without it.</li><li><b>Wrong size</b>: modules so small that their messages don't matter, or so big that they hide what matters.</li><li><b>Split by technology</b>: "browser" and "server" say nothing about this system.</li></ul>
<h3>What things are</h3>
<ul><li><b>Missing thing</b>: something real is not in the model, like a parcel locker without a parcel.</li><li><b>Invented thing</b>: it is in the model, but not in reality, or nobody can say where it came from.</li><li><b>One thing standing for several</b>: different modules write different parts of it.</li><li><b>One word, different rules</b>: a lost parcel isn't a returned one.</li><li><b>Unclear identity</b>: is it still the same thing after it changed?</li><li><b>Missing time or place</b>: a table is booked, but not until when.</li><li><b>Vague name</b>: you have to ask what it means.</li><li><b>Foreign word</b>: the people who do the work don't say it.</li><li><b>Noise</b>: technical detail that isn't part of the business.</li></ul>
<h3>What really happens</h3>
<ul><li><b>Sign taken for the fact</b>: the door closed, so the parcel must be gone.</li><li><b>Assumed behavior</b>: people don't always do the next step.</li><li><b>Right action, wrong moment</b>: too early, too late, or in the wrong situation.</li><li><b>Waiting forever</b>: the answer never comes.</li><li><b>No feedback</b>: whoever acted never learns how it went.</li><li><b>No way back</b>: a wrong state can't be corrected.</li><li><b>Rule without the domain</b>: precise, but wrong in real life.</li></ul>
<h3>Fixing it</h3>
<ul><li><b>Symptom fix</b>: the problem is hidden, not solved.</li><li><b>The fix brings new problems</b>: look at what it added, and play it again.</li></ul>
<h3>Other failures</h3>
<ul><li><b>Single point of failure</b>: one module stops, and everything stops with it.</li><li><b>Failure that spreads</b>: the card company is slow, so the checkout waits, and soon nobody can order.</li><li><b>One cause, many failures</b>: the spare machine is on the same power line, so both stop together.</li><li><b>Loop that feeds itself</b>: two shops each set their price a little above the other's, and both prices keep rising.</li><li><b>Forgotten world</b>: machines wear out, clouds cover the sun, and roads are closed.</li><li><b>Doesn't grow</b>: one person checks every order by hand, which can't work with a hundred times as many.</li><li><b>Measure turned into the goal</b>: support is judged by closed tickets, so tickets are closed and the problems stay.</li><li><b>One part wins, the whole loses</b>: the warehouse packs once a day to save work, and every parcel leaves a day later.</li></ul>
<p>To find more, take each message and ask: what if it doesn't come, comes twice, comes too late, or is wrong?</p>`,
  },
  {
    title: 'Examples',
    page: `<p>Three small systems, each complete enough to run. Each shows one thing you can find by playing a design and asking about it. An LLM wrote them, and the first versions were wrong. What changed, and why, is under each example.</p>
<p>How to read them: <i>knowledge</i> is a subject with its things and messages. A <i>module</i> is a part of the system, with the knowledge it works with (<i>knows</i>), the data it is responsible for (<i>writes</i>), and the messages it can receive and send (<i>receives</i>, <i>sends</i>). A <i>constraint</i> is a rule that must always hold. A <i>scenario</i> plays one situation, and each line in it is a message from a sender to a receiver: <i>Ann -&gt; PlaceOrder(Latte, card) -&gt; Cashier</i>. Lines starting with <i>//</i> are comments.</p>
<h3>A café: what the barista has to know</h3>
<p>Ann buys a latte. The cashier takes the order and the money, and the barista makes the drink.</p>
<pre>system Cafe {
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
}</pre>
<pre>scenario AnnBuysALatte {
  run until 10min;
  Guest Ann;

  story Latte at 1min {
    Ann -&gt; PlaceOrder(Latte, card) -&gt; Cashier
    new Order AnnOrder { drink: Latte; price: 4; paidBy: card; }
    Cashier -&gt; OrderPaid(AnnOrder) -&gt; Barista
    Barista -&gt; DrinkReady(Latte) -&gt; Ann
  }
}</pre>
<p>The definition says that the barista knows only <i>Drinks</i>: it should not have to care about prices and cards. But it receives <i>OrderPaid</i>, and in the story the cashier sends it. That message is defined in <i>Sales</i> and carries the whole order, so whoever receives it has to understand <i>Sales</i>. The definition contradicts itself.</p>
<p><b>What the run says:</b> <samp>Barista must know Sales: OrderPaid</samp></p>
<p><b>A way out:</b> send only what the barista needs. Put a new message in <i>Drinks</i>, and use it in the story instead of <i>OrderPaid</i>:</p>
<pre class="change">message MakeDrink { drink: Drink; }

Cashier -&gt; MakeDrink(AnnOrder.drink) -&gt; Barista</pre>
<p>Now <i>Drinks</i> is enough, as the definition says. The cashier can change how people pay, and the barista never notices.</p>
<p><b>What it shows about design:</b> what you tell somebody decides what they have to understand. No software is needed for that. If the cashier hands over the receipt, the barista has to find the drink among prices and payments. If the cashier writes "latte" on a cup and passes it on, the cup says all there is to know. That is <i>MakeDrink</i>, and many cafés work this way.</p>
<p>Mistakes in this design: <b>flat knowledge</b> (the barista has to understand sales to make a drink).</p>
<details open><summary>How this example changed</summary>
<pre class="change">Ann -&gt; Buy(Latte, card) -&gt; Till
Till -&gt; MakeOrder(AnnOrder) -&gt; Barista</pre>
<p><b>The designer asked:</b> is <i>Buy</i> a request from the customer? Is <i>MakeOrder</i> a kind of confirmation? Nobody could tell whether it meant placing an order or preparing it.</p>
<p><b>The designer asked:</b> why must the barista know <i>Sales</i>? The definition does not show it. The text gave only the result, without the message that causes it. Now a module also lists the messages it receives and sends, so the definition shows it.</p>
<p><b>Now:</b> <i>PlaceOrder</i> is what Ann asks for, and <i>OrderPaid</i> is what has happened. The unfamiliar word "till" became a cashier.</p>
<p>Mistakes in writing the example: <b>vague name</b> (<i>MakeOrder</i>).</p>
<p><b>Take from it:</b> notice vague names. If you have to ask what a message means, the design does not say it yet.</p>
</details>
<h3>A restaurant: two good decisions, one broken constraint</h3>
<p>Ann books the window table by phone, from 19:00 to 21:00. Two minutes later Ben books the same table online, from 20:00 to 22:00.</p>
<pre>system Restaurant {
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
        forall b in Booking where b != a and b.table == a.table: a.ends &lt;= b.begins or b.ends &lt;= a.begins
    }
  }
}</pre>
<pre>scenario BothWantTheWindow {
  run until 1h;
  Table Window;
  Guest Ann;
  Guest Ben;

  story AnnCalls at 10min {
    Ann -&gt; AskForTable(19h, 21h) -&gt; FrontDesk
    new Booking AnnBooking { table: Window; begins: 19h; ends: 21h; }
    FrontDesk -&gt; Booked(Window) -&gt; Ann
  }
  story BenClicks at 12min {
    Ben -&gt; AskForTable(20h, 22h) -&gt; Website
    new Booking BenBooking { table: Window; begins: 20h; ends: 22h; }
    Website -&gt; Booked(Window) -&gt; Ben
  }
}</pre>
<p><b>What Pulse says before the run:</b> <samp>Website writes Booking, but FrontDesk already does</samp></p>
<p><b>What the run says:</b> <i>NotBookedTwice</i> is broken when Ben's booking is made. Nobody did anything wrong: the website was never told about the phone booking. If Ben came at 21:00, both bookings would be fine.</p>
<p><b>Ways out:</b> the front desk enters phone bookings on the website too, or each of them gets its own tables. The constraint stays the same, and the design decides how to keep it.</p>
<p><b>What it shows about design:</b> two modules give away the same thing, and neither sees what the other has promised. Each does its own work correctly, and together they are wrong. Two paper books would fail in the same way as two databases.</p>
<p>Mistakes in this design: <b>duplication</b> (two modules decide who gets the table).</p>
<details open><summary>How this example changed</summary>
<pre class="change">forall p in PhoneBooking: not (exists o in OnlineBooking: o.table == p.table)</pre>
<p><b>The designer said:</b> you are not checking whether the times overlap. With this rule, Ann on Monday and Ben on Friday would be a double booking. Everybody who has ever booked a table knows that this is fine.</p>
<p><b>Then</b> bookings got a time: they begin and end. That changed the messages too: guests ask for a time, and the restaurant picks the table.</p>
<p><b>The next version</b> had the times, but still two kinds of booking. The rule compared phone bookings with online ones, so two online bookings for the same table and time passed, and no run reported it:</p>
<pre class="change">forall p in PhoneBooking:
  forall o in OnlineBooking where o.table == p.table: p.ends &lt;= o.begins or o.ends &lt;= p.begins</pre>
<p><b>Now:</b> there is one <i>Booking</i>, however it came in, and the rule compares every booking with every other. Only now does Pulse say that two modules write the same thing: the two names had hidden it.</p>
<p>Mistakes in writing the example: <b>rule without the domain</b> (a table booked for ever); <b>duplication</b> (a booking was two things).</p>
<p><b>Take from it:</b> a constraint needs understanding of the domain. A table is booked for a time, not for ever. The language cannot know that and no run reports it, so think about what the words mean in real life before you write the formula.</p>
</details>
<h3>A parcel locker: closed is not picked up</h3>
<p>A parcel locker is a wall of boxes with one screen. Enter your code, and the door of your box opens a little by itself and lights up, while the screen shows on a map where it is. Carl puts Ann's parcel in a box, and she gets a code for it. Two hours later she pulls the door too hard. It bounces back and locks before she can take the parcel out.</p>
<pre>system ParcelLocker {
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
      on Scan(parcel) =&gt; ParcelScanned(parcel);
      on EnterCode(code) =&gt; CodeEntered(code);
    }
    // Until the service says what to show.
    in ParcelScanned(parcel: id Parcel) {
      on ShowOnMap(box) =&gt; {
        map = box;
        Ready;
      }
    }
    in CodeEntered(code: Number) {
      on ShowOnMap(box) =&gt; {
        map = box;
        Ready;
      }
      on SayWrongCode() =&gt; {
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
      on PopOpen() =&gt; Ajar;
    }
    in Ajar {
      on PullOpen() =&gt; Open;
      on PullTooHard() =&gt; BouncingBack;
    }
    in Open {
      on PutIn(parcel) =&gt; inside = parcel;
      on TakeOut() =&gt; inside = none;
      on PushShut() =&gt; DoorClosed;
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
      OnItsWay -&gt; Waiting on ParcelIsHere;
      Waiting -&gt; PickedUp on ThanksForPickingUp;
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
}</pre>
<pre>scenario DoorBouncesBack {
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
    Carl -&gt; Scan(AnnParcel) -&gt; Screen1
    Screen1 -&gt; ParcelScanned(AnnParcel) -&gt; LockerService
    LockerService -&gt; PopOpen() -&gt; Box7
    LockerService -&gt; ShowOnMap(Box7) -&gt; Screen1
    Carl -&gt; PullOpen() -&gt; Box7
    Carl -&gt; PutIn(AnnParcel) -&gt; Box7
    Carl -&gt; PushShut() -&gt; Box7
    Box7 -&gt; DoorClosed() -&gt; LockerService
    LockerService -&gt; ParcelIsHere(AnnDelivery, Box7, 4821) -&gt; Ann
    change AnnDelivery by LockerService from ParcelIsHere { box; code; }
  }
  story PickUp at 2h {
    Ann -&gt; EnterCode(4821) -&gt; Screen1
    Screen1 -&gt; CodeEntered(4821) -&gt; LockerService
    LockerService -&gt; PopOpen() -&gt; Box7
    LockerService -&gt; ShowOnMap(Box7) -&gt; Screen1
    Ann -&gt; PullTooHard() -&gt; Box7
    Box7 -&gt; DoorClosed() -&gt; LockerService
    LockerService -&gt; ThanksForPickingUp(AnnDelivery) -&gt; Ann
  }
  story TryAgain after PickUp {
    Ann -&gt; EnterCode(4821) -&gt; Screen1
    Screen1 -&gt; CodeEntered(4821) -&gt; LockerService
    LockerService -&gt; SayWrongCode() -&gt; Screen1
  }
}</pre>
<p><b>What the run says:</b> <i>PickedUpIsGone</i> is broken. The locker only notices that the door was closed, and takes that for "picked up". Ann's code no longer works, and her parcel is behind the door. The next courier may even get that box for another parcel.</p>
<p><b>The question for the designer:</b> how does Ann get it back?</p>
<ul><li>Ask on the screen "did you take it?" before it counts as picked up. Somebody who has it may walk away without answering, and the box stays taken.</li><li>Let the code work for some minutes more, and show "open again" on the screen. The box cannot be used for another parcel until then.</li><li>Put a sensor in the box. It knows, but every box needs one.</li><li>Use doors that do not bounce back. Then it rarely happens, but every locker has to be changed.</li></ul>
<p><b>What it shows about design:</b> the system takes a sign for the fact. "The door was closed" is all it can notice, and "the parcel was taken" is what it writes down. A receptionist who hears the door and crosses Ann off the list makes the same mistake.</p>
<p>Mistakes in this design: <b>sign taken for the fact</b> (a closed door is not a parcel taken); <b>no way back</b> (the code is dead, and the parcel is behind the door).</p>
<details open><summary>How this example changed</summary>
<pre class="change">Carl -&gt; BringParcel(Ann) -&gt; LockerService
Door7 -&gt; DoorClosed(Door7) -&gt; LockerService     // never comes: Carl left the door open</pre>
<p><b>The designer asked:</b> are you using Ann as a parcel? The first version was about a courier, and there was no parcel in it at all.</p>
<p><b>The designer said:</b> the door closes itself, instead of Carl closing it. Carl's part was missing from the story.</p>
<p><b>The designer said:</b> a courier who leaves the door open is not the interesting accident. Closing the door by accident, with the parcel still inside, is more realistic, and then how do you get it back?</p>
<p><b>The designer asked:</b> where is the parcel put in? In the next version it was in the box from the start, as if by magic.</p>
<p><b>The designer said:</b> people do not forget the one parcel they came for. The LLM had let Ann forget it. What really happens: you open such a door too hard, and it bounces back and locks.</p>
<p><b>The designer said:</b> there are many boxes in a locker, and a step is missing. Some lockers have a keypad on every box, others one large screen. Ours has the screen: the door opens a little by itself and lights up, and a map shows where it is. The LLM had one box, and no word on how Ann gives her code or finds the door.</p>
<p><b>Now:</b> the parcel is a thing that is in the box or not, whatever the locker believes. Carl puts it there, and the box and the code come from the message to Ann. What the service believes is written in the delivery, a thing of its own: the first versions had one <i>Parcel</i> for both, so the box in Carl's hands had a code and a status.</p>
<p>Mistakes in writing the example: <b>missing thing</b> (the parcel); <b>invented thing</b> (the parcel was in the box from the start, and nobody put it there).</p>
<p><b>Take from it:</b> read each line as a sentence, because "Carl brings Ann" shows that a thing is missing. Ask how the things really behave, such as a door that bounces. Walk through it as the person who stands there: what do I see, what do I touch, how do I know which door? And ask of everything that is there at the start how it got there.</p>
</details>`,
  },
  {
    title: 'Data flow',
    page: `<p>Two designs with the same modules can be very different systems. What makes the difference is what flows between them. Each line of a scenario is one step of that flow: sender, message with its values, receiver.</p>
<pre>Ann -&gt; PlaceOrder(AnnCart) -&gt; Checkout
Checkout -&gt; ReserveItems(AnnOrder) -&gt; Warehouse
Warehouse -&gt; ItemsReserved(AnnOrder) -&gt; Checkout</pre>
<p>A module can't look into another's data: it asks, or is sent a copy. So the diagram, and what each module has to know, follow from the messages.</p>
<p><b>A <i>story</i> is one continuous piece of behaviour</b>, such as storing one part. Its lines follow each other, and it waits where the world has to answer first: here, until the belt says that the part arrived. A larger system, such as a factory, is many stories running side by side on one clock, joined by what starts them:</p>
<pre>story Store at 5s {
  Warehouse -&gt; Transfer(gate, belt.entry) -&gt; Robot
  belt -&gt; Arrived(belt.end) -&gt; Warehouse
  Warehouse -&gt; PartIsIn(Part1) -&gt; Machining
}
story Mill after Store, PrepareMachine {
  Machining -&gt; Mill(Part1) -&gt; Cnc
}
story CheckStock at 8h every 1h {
  Warehouse -&gt; StockCount(Stock1.left) -&gt; Purchasing
}</pre>
<ul><li><i>at</i>: at a moment, and with <i>every</i> again and again.</li><li><i>after</i>: when other stories are finished.</li><li><i>for</i>: the same story for each item of a list, or for each pair: <i>story Store for (part, start) in [(Part1, 5s), (Part2, 35s)] at start { … }</i>. Inside a story, <i>for</i> repeats lines, one pass after the other.</li><li>A message from a device: a device says the state it goes into, and the story goes on when it does. If it never comes, the run says who is still waiting, and what the device is doing instead.</li></ul>
<p><b>Some steps are the same every time.</b> Whoever orders, the shop prepares the order in the same way. Written out in every story, the copies drift apart, and nobody sees that they were meant to be the same. A <i>scene</i> says it once, and a story plays it by name:</p>
<pre>scene PrepareOrder(order, packing) {
  new Order order by Checkout from PlaceOrder { cart; }
  Checkout -&gt; HoldItems(order.cart.items) -&gt; Warehouse
  new Packing packing by Warehouse from HoldItems { items; }
  Warehouse -&gt; ItemsHeld(packing) -&gt; Checkout
}

story AnnOrders at 10h {
  Ann -&gt; PlaceOrder(AnnCart) -&gt; Checkout
  play PrepareOrder(AnnOrder, AnnPacking)
}
story BenOrders at 11h {
  Ben -&gt; PlaceOrder(BenCart) -&gt; Checkout
  play PrepareOrder(BenOrder, BenPacking)
}</pre>
<p>The message that starts it stays in the story, so you still see why it happens. A scene makes no decisions: where things can go another way, it ends, and the story goes on.</p>`,
  },
  {
    title: 'Data formation',
    page: `<p>The data flow says who tells whom. The <b>data formation</b> says how things come to be and how they change: who does it, out of what, and because of which message. In a story that is <i>new</i> and <i>change</i>:</p>
<pre>Mia -&gt; AddProduct(80 EUR, "a desk lamp") -&gt; Catalog
new Product Lamp by Catalog from AddProduct { price; description; }

Catalog -&gt; ShowProducts([Lamp]) -&gt; Ann
new Cart AnnCart by Ann { items: [Lamp]; }

Mia -&gt; ChangeProduct(Lamp, 95 EUR, "a desk lamp") -&gt; Catalog
change Lamp by Catalog from ChangeProduct { price; }</pre>
<p>The line says everything it sets: <i>{ price; }</i> takes the price from the message. Some values are worked out instead: <i>total: EUR = sum(x in items: x.price);</i> is always the sum of what is in the cart.</p>
<h3>Copies and ids</h3>
<p><b>Everything is a copy or an id.</b> When Catalog shows Ann a lamp, she gets a copy: the lamp as it was at that moment. An id says only which lamp, and whoever needs to know more asks Catalog.</p>
<p><b>Whoever makes a thing owns it</b>, and only the owner changes it. Others aren't told of a change by themselves, so their copies get old.</p>
<p><b>An old copy is sometimes right.</b> An order keeps the price Ann agreed to. A cart is different: if the price went up while it was open, the shop has to notice. Pulse reports this as <em>use after change</em>: what was copied, who changed it, and who used it.</p>
<p>This looks like bookkeeping, but a scenario with only messages hides a lot. In our shop, a payment appeared out of nowhere, and the warehouse set goods aside for an order nobody had told it about. Saying how each thing came to be brought up two kinds of questions.</p>
<h3>What is it?</h3>
<p>These are questions of <b>ontology</b>: what exists, and what makes it that thing and not another.</p>
<ul><li><b>Who makes it?</b> The supplier says that there is a new lamp, but the catalog makes the product.</li><li><b>Is it still the same one?</b> When the price goes up, it's the same lamp, changed. It isn't a second lamp.</li><li><b>What does it belong to?</b> A command is for one battery and one quarter of an hour. Called <i>NorthAt1245</i>, it only hints at that. <i>entity Command[battery: id Battery, quarter: Quarter] { … }</i> says it: the command is <i>Command[North, 12:45]</i>, in stories and in rules, and a rule can compare it with the one before. If the design makes a second one, the run reports it.</li><li><b>The thing, or only which one?</b> A cart that adds up prices needs a copy of the products (<i>Product</i>). A payment company needs to know which payment, and nothing about it (<i>id Payment</i>).</li><li><b>Does it exist by itself?</b> A cart's total is worked out from its items. It can't be set, only the items can.</li></ul>
<h3>When is it true?</h3>
<p>These are questions of <b>consistency over time</b>. A value is true at a moment, and things move on.</p>
<p>A shop shows Cara a cart of 80 euros. While Cara thinks about it, the price goes up to 95. Then Cara orders. The order holds a copy of the cart, so it says 80, and the shop has to decide whether it sells at that price. In our shop it doesn't: Checkout asks Catalog how the products are now, and refuses the order with the reason.</p>
<ul><li><b>Use after change</b>: somebody uses a copy after the original has changed. The design has to choose: keep to what was agreed, refuse it when it is out of date, or hold it for a while.</li><li><b>Drift</b>: a module keeps a record of the world, such as what is on a shelf, and the world moves on without it.</li></ul>
<h3>What Pulse can tell you</h3>
<p>Because every change is written down, Pulse works a bit like a compiler for the design. It reports something made from a message its maker never heard, a thing changed by somebody who doesn't own it, a copy of something nobody sent, and a value worked out through an <i>id</i>. Use after change is reported much like the Rust language's compiler does for code: where it was copied, where it changed, and where it was used.</p>
<p>None of this is about technology. A paper shop has the same questions: who writes the order down, is this the same order, and does the price on the tag still count?</p>`,
  },
  {
    title: 'Knowledge organization',
    page: `<p>The data flow says who tells whom, and the data formation how things come to be. The <b>knowledge organization</b> says how the understanding of the domain is divided: what somebody has to understand, and what they can do without.</p>
<p>A <i>knowledge</i> block is an area of competence, such as warehousing, returns or card payments. It is what you have to understand to do that work, or to deal with whoever does it. The things, states and messages in it are only its words.</p>
<table>
<tr><th></th><td><b>What it understands</b></td><td><b>Who needs it</b></td></tr>
<tr><th><i>Warehousing</i></th><td>how items are held, packed and handed over</td><td>Warehouse does it; Checkout, OrderDesk and ReturnsDesk ask for it</td></tr>
<tr><th><i>Orders</i></th><td>what the shop has promised to a customer</td><td>Checkout and OrderDesk, who share the work; ReturnsDesk</td></tr>
<tr><th><i>Paying</i></th><td>asking for money, having it, giving it back</td><td>everybody in the shop who deals with money</td></tr>
<tr><th><i>CardPayment</i></th><td>how a bank holds money on a card and takes it later</td><td>Payments and the payment provider</td></tr>
</table>
<h3>Knowledge and modules</h3>
<p>They overlap a lot, and that is normal. Warehousing is a competence, and somebody has to be good at it, so there is a warehouse. But <b>the module does the work, and the knowledge is what has to be understood.</b> Checkout is not a warehouse, yet it has to know what it means that items are held.</p>
<p>Look closer where they don't match:</p>
<ul><li><b>Several modules work from the same knowledge</b>, such as Checkout and OrderDesk with orders. Are they really two modules?</li><li><b>A module stands between two.</b> Payments understands both what the shop asks for and how cards work. Translating is its job.</li><li><b>Nobody takes care of it</b>, such as the names of illnesses. It may be a vocabulary that everybody shares, or a module is missing.</li><li><b>A module needs nearly all of it.</b> Maybe its work is like that, or the knowledge is divided badly.</li></ul>
<h3>How to divide it</h3>
<ol><li><b>Start with the work.</b> What would a new person have to learn to do it? Packing parcels and getting money from a bank are two different trainings, so they are two blocks.</li><li><b>Split where others need only a part.</b> A shop needs to know that the money is secured, not how a bank holds it. That is why <i>Paying</i> and <i>CardPayment</i> are apart. If customers can also pay by invoice one day, orders stay as they are.</li><li><b>Keep together what changes together.</b> If every new rule about returns changes two blocks, the line between them is in the wrong place.</li><li><b>Listen to the words.</b> Where the same word means something else, you are in another area. A return is money owed for the returns desk, and a parcel for the courier.</li><li><b>Place the things last.</b> Each entity, state and message goes where it is understood. A block can be without entities: <i>Paying</i> has only messages.</li></ol>
<h3>What rests on what</h3>
<p>One block can need another. You can't explain an order without products, so <i>Orders</i> knows <i>Products</i>. You can explain packing without orders: a warehouse packs a list of items for anybody. The block says it in its first line:</p>
<pre>knowledge Orders { knows: Products, id Payment; }
knowledge Warehousing { knows: id Product; }</pre>
<ul><li><b>Often an id is enough.</b> An order remembers which payment is its own, and needs to know nothing else about it. The payment doesn't know what it is for.</li><li><b>Formulas count too.</b> If the stock is counted from orders, warehousing rests on orders, although no message says so.</li></ul>
<p>Pulse reports what a block uses without saying so. Nothing is passed on: whoever knows <i>Orders</i> does not know <i>Products</i> through it. Don't just add the missing line, because then the report is gone and the dependency stays. Ask first whether an id is enough, whether something is in the wrong block, or whether the block is really two.</p>`,
  },
  {
    title: 'Language',
    page: `<p>Each element makes you answer a question about the real system.</p>
<table>
<tr><th><i>knowledge</i></th><td>A subject: the things, states and messages that belong together, and the other subjects it rests on (<i>knows</i>). <em>Do the people who do this work use these words, and mean this by them? Can this be understood without the others?</em><code>knowledge Orders { knows: Products; … }</code></td></tr>
<tr><th><i>entity</i></th><td>A thing the system deals with, and its data: its record of it. A thing on the floor is an <i>object</i>, and the system keeps a record of it. <em>Is it really one thing, or several under one name? Who writes down each value, and when?</em><code>entity Order { cart: Cart; total: EUR; status: lifecycle; }</code></td></tr>
<tr><th><i>unit</i></th><td>What a number measures. The model names its own; those of time are there. <em>What is it counted in, and do both sides mean the same by it?</em><code>unit MWh = MW * h;</code></td></tr>
<tr><th><i>lifecycle</i></th><td>The states a thing goes through, and which message moves it. <em>How does it begin, go wrong and end? Can it get stuck?</em><code>lifecycle Order { Placed -&gt; Accepted on OrderConfirmed; }</code></td></tr>
<tr><th><i>message</i></th><td>What a module, a person or a device can tell another. <em>Would they really tell them this, and how do they know it themselves?</em><code>message OrderConfirmed { order: id Order; }</code></td></tr>
<tr><th><i>id</i></th><td>Only which thing it is. Without it, a copy of the thing, as it was when it was sent. <em>Does this module need what is in it, or only which one it is?</em><code>order: id Order</code></td></tr>
<tr><th><i>new</i>, <i>change</i></th><td>Something comes into being, or becomes different: who does it, because of which message, and which values it sets. <i>new or change</i> makes the thing if it is not there, and changes it if it is. <em>Who does this really, and what told them to?</em><code>change Lamp by Catalog from ChangeProduct { price; }</code></td></tr>
<tr><th><i>module</i></th><td>A part of the system that takes care of something: the knowledge it works with (<i>knows</i>; <i>id Order</i> is only which order), the data it is responsible for (<i>writes</i>), and the messages it can receive and send (<i>receives</i>, <i>sends</i>). <em>Who is really responsible? Do they have what they need at that moment?</em><code>module Checkout { knows: Orders; writes: Order; receives: PlaceOrder; sends: OrderConfirmed; }</code></td></tr>
<tr><th><i>constraint</i></th><td>A rule that must hold. It is checked, not enforced. <em>Who loses what when it breaks? Is it a real rule, or one we made up?</em><code>constraint NotOversold { kind: resource; formula { forall s in Stock: s.left &gt;= 0 } }</code></td></tr>
<tr><th><i>issue</i></th><td>A problem the design is known to have: who reads whose things. What it covers is silenced, and the run lists it under the issue. Its comment says what is wrong. <em>Is it still true? What would fixing it take?</em><code>issue OrderDeskLooksUpOrders { by: OrderDesk; reads: Order; }</code></td></tr>
<tr><th><i>device</i></th><td>A machine or a person that moves or changes things in the world, and takes time for it. It stands outside the knowledge blocks, and says what it <i>knows</i>. It is always in one of its states (<i>in</i>), and does there what the state says: until something holds (<i>wait until</i>), or until it is told something. <em>What can it really do and notice, how long does it take, and what does it do by itself?</em><code>device Battery { state charge: MWh; in Running { until charge &lt;= lowest { charge -= power * dt; } Empty; } … }</code></td></tr>
<tr><th><i>object</i></th><td>A thing in the world: a panel, a shield, a stack. Only the world and devices touch it. A module knows of it only by what it is told, and keeps a record of its own. <em>What lies where, and how does the system find out? What does its label say?</em><code>object RealPart { code: id Part; }</code></td></tr>
<tr><th><i>element</i></th><td>A part of a device that moves and holds things: a gripper, a deck. <em>What can it hold, and what happens to the thing when it lets go?</em><code>element tool carries RealPart;</code></td></tr>
<tr><th><i>fault</i></th><td>What physically goes wrong with a device: values change, a part falls. The scenario says when it comes. An <i>on</i> for it is the sensor that notices, and a device without one never finds out. <em>What breaks, and who notices, and how soon?</em><code>fault motorFails {}</code></td></tr>
<tr><th><i>scenario</i></th><td>One situation: who and what is there, and the stories that happen in it. A variation continues another scenario, also one that is imported from another file, and can say what is different at the start (<i>start { change Lamp { price: 60; } }</i>). <em>Has this happened, or could it? What happened the last time?</em><code>scenario AnnCancels extends AnnBuysALamp { … }</code></td></tr>
<tr><th><i>story</i></th><td>One continuous piece of behaviour, as data flow. Stories run side by side and start each other. <em>Who or what really starts this, and what does it wait for?</em><code>story Ship after Pack { … }</code></td></tr>
<tr><th><i>scene</i></th><td>Lines that several stories have in common, written once. A story plays them by name, with its own things, and they run as if written there. <em>Is it really the same each time?</em><code>play PrepareOrder(AnnOrder, AnnPacking, AnnPayment)</code></td></tr>
</table>
<p>Numbers with units convert by themselves: <i>power * 15min</i> is an energy. Pulse reports where they don't fit, such as <i>MW</i> added to <i>MWh</i>. <i>Time</i> is a moment (<i>12:45</i>), <i>Duration</i> a length of time, and <i>Interval</i> lasts from one moment until another (<i>12:53..13:20</i>). <i>type Quarter = Interval every 15min;</i> only starts at a quarter of an hour, so its start is enough. <i>Number</i> is for counts and for what you haven't decided yet.</p>
<p>A <i>knowledge</i> block says in the same way which others it <i>knows</i>: see <b>Knowledge organization</b>.</p>
<p><b>Things in the world.</b> A physical thing is two things in a model: the <i>object</i> on the floor, and the system's <i>entity</i>, its record of it. The system learns of the object only by what devices and people tell it, such as a scanned label. Devices find things by place, as a gripper does: <i>let thing = RealPart at from;</i> is whatever lies there, maybe nothing. A module that names the object itself is an error.</p>
<h3>Is the model true?</h3>
<p>A <b>model</b> is everything you wrote in Pulse about one system: the modules, knowledge and constraints, and the scenarios.</p>
<ul><li>Hold every problem a run shows against reality. If it can really happen, it is about the design. If not, the model is wrong.</li><li>Replay something that really went wrong, with its real numbers. If the model doesn't show the problem, something is missing from it.</li><li>Let somebody who does the work read the stories. A run only compares the model with itself; they compare it with their day.</li></ul>`,
  },
  {
    title: 'Runtime',
    page: `<p>The runtime plays a scenario on its own clock, event by event. Nothing is random, so the same scenario always runs the same way.</p>
<p><b>What it does</b></p>
<ul><li>Delivers each message, records its values, and moves the status of the things it is about.</li><li>Simulates devices over time: a belt moves a part, a battery loses charge.</li><li>Runs the stories side by side, and starts the ones that wait for others.</li></ul>
<p><b>What it checks on the way</b></p>
<ul><li>Does every constraint still hold?</li><li>Was the sender told what it says, or is it its own?</li><li>Was the thing in a state in which this message makes sense?</li><li>Is any story waiting for something that never comes?</li><li>Did a device change by itself, with nobody waiting to hear of it?</li><li>Has the original changed since somebody got the copy they use?</li></ul>
<p><b>What it does not do.</b> It never decides for a module: the decisions are yours, and you write them in the stories. It never repairs anything either. If the design allows a mistake, the mistake happens and you see it.</p>
<p><b>What you get:</b> everything that happened in order, the state at every moment, the broken constraints, and what each module had to know.</p>
<p><b>Errors and problems.</b> An error means the model is wrong as written: fix it first. A problem is the design doing something wrong, for you to judge. What a known <i>issue</i> covers is silenced and listed under it; an issue that silences nothing is a problem.</p>`,
  },
];
