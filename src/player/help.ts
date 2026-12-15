// The help: what Pulse is and how to design with it, a page at a time. README.md says the same; change both.
// Not how the buttons work, and not what the open model is about.

export const HELP: { title: string; page: string }[] = [
  {
    title: 'What is Pulse?',
    page: `<p><b>A place to design systems: a whiteboard whose sketches can run.</b></p>
<p>You describe the system in the Pulse language: its parts, what each one takes care of and has to know, and what must always hold. No databases, protocols or code, only how the system works.</p>
<p>The heart of it is the <b>data flow</b>: who tells whom what, who looks up whose data, and in which order. That is what defines a system, because each part can only act on what has reached it. You write the data flow in <b>scenarios</b>, with real values, and the runtime plays them.</p>
<p>Watching it run shows how you really understand the system: what is clear, what was only assumed, who has to know too much, and what doesn't fit together. You change the description and play it again, until the design makes sense to you and to the people you share it with.</p>`,
  },
  {
    title: 'Data flow',
    page: `<p>Two designs with the same parts can be very different systems. What makes the difference is what flows between them. Each line of a scenario is one step of that flow: sender, message with its values, receiver.</p>
<pre>Ann -&gt; PlaceOrder(AnnCart) -&gt; Checkout
Checkout -&gt; ReserveItems(AnnOrder) -&gt; Warehouse
Warehouse -&gt; ItemsReserved(AnnOrder) -&gt; Checkout</pre>
<p>Data also flows when a part looks something up in another's records (<i>reads</i>). The diagram, and what each part has to know, follow from these flows.</p>
<p><b>A story is one continuous piece of behaviour</b>, such as storing one part. Its lines follow each other, and it waits where the world has to answer first: here, until the belt says that the part arrived. A larger system, such as a factory, is many stories running side by side on one clock, joined by what starts them:</p>
<pre>story Store at 5s {
  Warehouse -&gt; transfer(gate, belt.entry) -&gt; Robot
  belt -&gt; Arrived(belt.end) -&gt; Warehouse
  Warehouse -&gt; PartIsIn(Part1) -&gt; Machining
}
story Mill after Store, PrepareMachine {
  Machining -&gt; mill(Part1) -&gt; Cnc
}
story CheckStock at 8h every 1h {
  Warehouse -&gt; StockCount(Stock1.left) -&gt; Purchasing
}</pre>
<ul><li><i>at</i>: at a moment, and with <i>every</i> again and again.</li><li><i>after</i>: when other stories are finished.</li><li>A message from a device: the story goes on when it comes. If it never comes, the run says who is still waiting.</li></ul>`,
  },
  {
    title: 'Language',
    page: `<p>Each element makes you answer a question about the real system.</p>
<table>
<tr><th>knowledge</th><td>A subject: the things, states and messages that belong together. <em>Do the people who do this work use these words, and mean this by them?</em><code>knowledge Orders { … }</code></td></tr>
<tr><th>entity</th><td>A thing the system deals with, and its data. <em>Is it really one thing, or several under one name? Who writes down each value, and when?</em><code>entity Order { cart: Cart; total: Number; status: lifecycle; }</code></td></tr>
<tr><th>lifecycle</th><td>The states a thing goes through, and which message moves it. <em>How does it begin, go wrong and end? Can it get stuck?</em><code>lifecycle Order { Placed -&gt; Accepted on OrderConfirmed; }</code></td></tr>
<tr><th>message</th><td>What one part can tell another. <em>Would they really tell them this, and how do they know it themselves?</em><code>message OrderConfirmed { order: id Order; }</code></td></tr>
<tr><th>module</th><td>A part that takes care of something: what it understands (knows), is responsible for (writes) and looks up (reads). <em>Who is really responsible? Do they have what they need at that moment?</em><code>module Checkout { knows: Orders; writes: Order; reads: Product; }</code></td></tr>
<tr><th>constraint</th><td>A rule that must hold. It is checked, not enforced. <em>Who loses what when it breaks? Is it a real rule, or one we made up?</em><code>constraint NotOversold { kind: resource; formula { forall s in Stock: s.left &gt;= 0 } }</code></td></tr>
<tr><th>device</th><td>A machine or a person that moves or changes things in the world, and takes time for it. <em>What can it really do and notice, and how long does it take?</em><code>device Battery { capacity: Number; state charge: Number; }</code></td></tr>
<tr><th>scenario</th><td>One situation: who and what is there, and the stories that happen in it. A variation continues another scenario. <em>Has this happened, or could it? What happened the last time?</em><code>scenario AnnCancels extends AnnBuysALamp { … }</code></td></tr>
<tr><th>story</th><td>One continuous piece of behaviour, as data flow. Stories run side by side and start each other. <em>Who or what really starts this, and what does it wait for?</em><code>story Ship after Pack { … }</code></td></tr>
</table>
<h3>Is the model true?</h3>
<ul><li>Hold every finding against reality. If it can really happen, it is about the design. If not, the model is wrong.</li><li>Replay something that really went wrong, with its real numbers. If the model doesn't show the problem, something is missing from it.</li><li>Let somebody who does the work read the stories. A run only compares the model with itself; they compare it with their day.</li></ul>`,
  },
  {
    title: 'Runtime',
    page: `<p>The runtime plays a scenario on its own clock, event by event. Nothing is random, so the same scenario always runs the same way.</p>
<p><b>What it does</b></p>
<ul><li>Delivers each message, records its values, and moves the status of the things it is about.</li><li>Simulates devices over time: a belt moves a part, a battery loses charge.</li><li>Runs the stories side by side, and starts the ones that wait for others.</li></ul>
<p><b>What it checks on the way</b></p>
<ul><li>Does every constraint still hold?</li><li>Was the sender told what it says, or can it look it up?</li><li>Was the thing in a state in which this message makes sense?</li><li>Is any story waiting for something that never comes?</li></ul>
<p><b>What it does not do.</b> It never decides for a module: the decisions are yours, and you write them in the stories. It never repairs anything either. If the design allows a mistake, the mistake happens and you see it.</p>
<p><b>What you get:</b> everything that happened in order, the state at every moment, the broken rules, and what each part had to know.</p>`,
  },
  {
    title: 'Design guidelines',
    page: `<h3>The shape</h3>
<p>Any system can be drawn as one black box with an input and an output, or as thousands of pieces. A useful design has just the right amount of complexity: something like 5-10 modules exchanging meaningful information.</p>
<p>A module can be a user, a service, a file, or a part that isn't a separate entity but is necessary semantically. If joining two modules hides nothing you care about, join them. If an important exchange happens inside one module, split it.</p>
<p><b>Modules are never implemented.</b> Describe a module from the outside: what it takes care of, what it knows, and what it exchanges with others. Its decisions are played in scenarios. If you had to write the algorithms, the sketch would have no point.</p>
<h3>The goal</h3>
<p>The goal is <b>knowledge asymmetry</b>. A god module that knows everything is bad, but so are tens of modules that all share the same knowledge.</p>
<p>Scenarios show the data flow, and with it how the modules depend on each other. Each message reveals what its receiver must know to understand it. To see what a module really knows, read the messages it receives.</p>
<h3>The correctness</h3>
<p>Pulse does not guarantee correctness. It gives you a formal, constrained way to define a system and run it in the abstract. Correctness also depends on how well the design matches reality, so do the research: similar existing systems, your current codebase, the people who do the work. The design has to be real but simplified: distilled requirements.</p>
<p>Constraints state precisely what must hold, without saying how to maintain it. One constraint, like "robots never overlap in space", can dictate the whole design.</p>
<h3>The noise</h3>
<p>Architecture is not the technology stack. The database, programming language and protocol can all be swapped, so leave them out. Retrying an HTTP request is noise. Retrying a payment without starting the checkout again is a system requirement.</p>
<h3>The iteration</h3>
<p><b>Start with an LLM, but don't trust its first design.</b> LLMs fail in typical ways. They produce a lot of plausible words that mean nothing for the system. They also miss things you have already told them. Tell one not to split modules by technology, and it may still give you "browser" and "server". That split describes 90% of all systems, so it says nothing about yours.</p>
<p><b>Complexify.</b> Keep adding examples and system requirements. Each one makes the design more real. See where it breaks.</p>
<p><b>Look at the knowledge.</b> Check how much each module knows. Sometimes one module is too big. Sometimes a module is disconnected from everything: nobody tells it anything, and it tells nobody.</p>
<p><b>The corrections are the result.</b> Trying to write a system down brings up what you know about it and what you assumed wrongly. Keep the corrections in <i>history.md</i>: what was assumed, how it really is, and what changed.</p>`,
  },
];
