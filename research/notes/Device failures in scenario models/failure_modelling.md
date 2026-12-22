# How modelling languages describe failures apart from nominal behaviour

Scope: error models, fault injection, failure propagation. Written for Pulse: devices with modes and named transitions, modules exchanging messages with them, scenarios that say what happens, constraints that are checked and never enforced.

Note on sources: about 20 tool calls. Several primary PDFs (the SEI EMV2 semantics paper, the Avizienis course copies) came back as unreadable binary, and the machine has no PDF text tool, so some syntax below is reconstructed from snippets in search results. Anything I wrote from general knowledge, with no source fetched, is marked **[unsourced]** and should be checked before anyone relies on it.

## AADL Error Model Annex v2 (EMV2)

### Takeaway
EMV2 puts failure in a separate annex attached to the nominal architecture. It has four layers that can each be added on their own, so a model can start with only "this port can emit omission" and get state machines later:
1. Error types (a library of what can go wrong).
2. Error propagations on ports.
3. Reusable error-behaviour state machines (events, states, transitions).
4. Component error behaviour, which ties incoming propagations and internal events to states and outgoing propagations.

This is the closest existing model of "failures outside the expected transitions, and how they spread".

### Cited Findings
- EMV2 builds on AADL's components and ports to define error propagations and error state machines. A state machine declares events, states and transitions. A minimal community example has an error event `Failure`, an initial state `Operational`, a state `Failed`, and `BadValueTransition : Operational -[Failure]-> Failed;` — [search summary of gist juli1/6295598](https://gist.github.com/juli1/6295598)
- The same gist defines custom error types that extend the standard library: `No_Flow_Cmd` extends `ServiceOmission`; `Bad_Flow_Cmd` and `Bad_Data` extend `BadValue`. A second machine has states `nominal`, `bad_data` and `failed`, with nine error events labelling the transitions between them — [gist juli1/6295598](https://gist.github.com/juli1/6295598)
- Propagations are declared in an `error propagations` section, for example `sensor: out propagation {ServiceOmission};`. A separate `component error behavior` section says whether an incoming propagation changes the component's error state, for example from operational to degraded or fail-stop — [aadl-modeling list, "error propagation", 2017](https://lists.sei.cmu.edu/pipermail/aadl-modeling/2017-February/000010.html) (via search snippet; the page itself timed out)
- Partial models are allowed. Fault behaviour can be specified purely through error propagations and error flows (source, sink, path), with component error behaviour added later. A consistency check reports propagations that no component error behaviour handles — [aadl-modeling list, "doubts about error sink", 2017](https://lists.sei.cmu.edu/pipermail/aadl-modeling/2017-April/000014.html)
- The state machine brought in by `use behavior` includes an error event that stands for the component's own failure. If a component cannot fail, its probability can be set to 0. `use behavior` can be left out when the component has no failure of its own, unless an incoming propagation should change its state for good. The thread's sensor example declares an out propagation of a bad value, a fail-stop behaviour and an error source flow, and maps the fail-stop state to the outgoing propagation; the receiver declares an error sink — [aadl-modeling list](https://lists.sei.cmu.edu/pipermail/aadl-modeling/2017-April/000014.html)
- The standard error library has four families:
  - Service errors: omission and commission of items or services, early or late start and termination.
  - Value errors: out of range, out of bounds, out of order, stuck value, implausibly large change.
  - Timing errors: high rate, low rate, jitter, early service, delayed service.
  - Replication errors: symmetric or asymmetric across replicas.

  Error types "flow through Petri-net-like specifications of component error behavior". The library can be extended with domain-specific types, and the case study adds the error model in a second phase on top of a functional and hardware model — [SEI blog, The AADL Error Library: 4 Families of System Errors](https://sei.cmu.edu/blog/the-aadl-error-library-4-families-of-system-errors)
- EMV2 introduces error types to characterise exceptional conditions and their propagation. It covers how components detect, report and manage anomalous conditions, with recovery and repair shown as error behaviour states — [SEI, Architecture Fault Modeling and Analysis with the Error Model Annex v2 (CMU/SEI-2016-TR-009)](https://www.sei.cmu.edu/library/architecture-fault-modeling-and-analysis-with-the-error-model-annex-version-2/)
- The spec's syntax chapter has separate sections for the error behaviour state machine, error propagation and component error behaviour (§10.4 ff.) — [DTIC copy of EMV2 spec](https://apps.dtic.mil/sti/pdfs/AD1044923.pdf) (via search snippet)
- Fault trees are generated from EMV2 models, and the SEI gives the annex a formal semantics — [SEI, A Semantics of AADL EMV2 and its application to model-based fault tree generation](https://sei.cmu.edu/library/a-semantics-of-aadl-emv2-and-its-application-to-model-based-fault-tree-generation/)
- Tool pitfall: a transition whose target state has the same name as its source made OSATE's fault tree analysis overflow the stack — [osate2 issue 2546](https://github.com/osate/osate2/issues/2546)

### Inferences
- The overall shape of an EMV2 annex, reconstructed from the fragments above plus general knowledge **[unsourced as a whole; check against SEI-2016-TR-009]**:
  ```
  device Gripper
    features  grip_cmd: in event data port;  released: out event port;
    annex EMV2 {**
      use types ErrorLibrary;
      use behavior ErrorLibrary::FailStop;            -- states Operational, FailStop; event Failure
      error propagations
        grip_cmd: in propagation {ItemCommission};    -- a command that should not have come
        released: out propagation {ItemCommission};   -- "released" when nothing was meant to be
      flows
        f1: error path grip_cmd{ItemCommission} -> released{ItemCommission};
      end propagations;
      component error behavior
        transitions
          t1: Operational -[grip_cmd{ItemCommission}]-> FailStop;
        propagations
          FailStop -[]-> released{ServiceOmission};
        detections
          FailStop -[]-> self.fault_signal!;
      end component;
    **};
  end Gripper;
  ```
- What Pulse can take from EMV2:
  1. Failures live beside nominal behaviour, not inside it (an annex per component).
  2. A small shared vocabulary of failure kinds: omission, commission, wrong value, early or late. This fits "messages sent and not sent" in Pulse very well.
  3. Propagation is declared on the interface (ports), so "the software sent a wrong command" (commission or bad value on the module's output) becomes "the robot crashed" (the robot moves to a failed state on that incoming error) without the robot's nominal transitions mentioning it.
  4. `detections` keeps apart "the failure happened" from "someone was told".
- Weakness for a sketch canvas: heavy ceremony (types, machine, propagations, flows, component behaviour). EMV2 is aimed at static analysis such as fault trees and FMEA, not at playing a scenario. It does not say *when* a failure happens in a story; probabilities stand in for that.

### Gaps
- No verbatim full EMV2 example could be fetched: the SEI PDFs came back as binary and the list archive timed out. The block above needs checking against CMU/SEI-2016-TR-009.

## AltaRica 3.0 and HiP-HOPS (model-based safety assessment)

### Takeaway
AltaRica describes a component as a guarded transition system in which failure is just another event, with a guard, an action and a delay distribution. Failures propagate through assertions (flow equations), which compute outputs from state: when a part is failed, its output is false. HiP-HOPS goes further from simulation. It annotates each component with Boolean expressions that say how each output deviation (omission, commission, wrong value, early or late) arises from internal failure modes or input deviations, then synthesises fault trees and FMEA.

### Cited Findings
- AltaRica 3.0 rests on Guarded Transition Systems. A transition is labelled with an event, has a guard (pre-condition) and an action (effect) — [Prosvirnova et al., AltaRica 3.0 (DCDS 2013)](https://hal.archives-ouvertes.fr/hal-01789435/file/PBB13_DCDS2013_AltaRica3_0.pdf) (via search snippet)
- Pump example: the event `failure` can occur only in state `WORKING` and moves the pump to `FAILED`. Events are declared with delays, e.g. `event failure (delay = exponential(lambda));` — [search snippets of AltaRica 3.0 papers](https://www.lix.polytechnique.fr/~prosvirnova/PBRK13_INDIN_AltaRica3_0.pdf)
- A two-pump model writes `p1.failure: (p1.state==WORKING) -> p1.state := FAILED;` — [Prosvirnova & Rauzy, FT compiler (ESREL 2013)](https://www.lix.polytechnique.fr/~prosvirnova/PR13_ESREL2013_FTCompiler.pdf) (via search snippet)
- A non-repairable component: `failure: s=working → s := failed` plus the assertion `out := (s=failed)`. The assertion is how state propagates to the outputs — [Rauzy 2015, semantics of dynamic fault trees](https://hal.archives-ouvertes.fr/hal-02493885/file/Rauzy2015-SemanticsDynamicFaultTree.pdf) (via search snippet)
- The older AltaRica dialect declares `stuck : failure`, i.e. events tagged as failures. Transitions are a Boolean guard plus the event name — [AltaRica tutorial, LaBRI](https://altarica.labri.fr/wp/?p=360) (via search snippet)
- HiP-HOPS annotates each component with failure expressions for how deviations at its outputs arise from internal failures or input deviations. The deviation classes are omission, commission, incorrect output, and too late or too early. Expressions combine with AND and OR. Example: `O-Out = A.Fail OR O-A.In`, where the class comes before the dash and the port after it. A commission example is `Commission-outflow = Commission-power` — [search summary of Papadopoulos et al., IFAC 2005](https://skoge.folk.ntnu.no/prost/proceedings/ifac2005/Fullpapers/03938.pdf); [Hull repository, generalizable safety annotations](https://hull-repository.worktribe.com/output/461930/generalizable-safety-annotations-for-specification-of-failure-patterns)
- Model-based safety assessment platforms (xSAP) use a customisable library of fault modes to *extend a nominal model automatically* ("model extension") — [xSAP Safety Analysis Platform, arXiv 1504.07513](https://arxiv.org/pdf/1504.07513)

### Inferences
- AltaRica comes closest to Pulse's `transition A -> B when …`. The failure transition has the same form as a nominal one, only tagged as a failure and given a delay or chance. In Pulse that would be a `failure` (or `fault`) transition, enabled from a set of modes, fired by the scenario or by a condition.
- HiP-HOPS's "output deviation = f(internal failure, input deviation)" maps directly onto messages. It turns "the software sent `place` to an occupied slot" (commission or wrong value at the module's output) into "the robot crashed" (the robot's internal failure as its consequence). It is cheap to write per component: one line for each output deviation.
- xSAP's "fault extension" (nominal model + fault library = extended model) is the industrial version of keeping failures out of the nominal transitions.

### Gaps
- No full AltaRica 3.0 class or block syntax was fetched (`class … end`, `assertion`, `observer` keywords). The snippets mix dialects.

## SysML / SysML v2 / Capella

### Takeaway
In SysML and Capella, failure is mostly *annotation for analysis*, not executable behaviour: a safety profile adds failure-mode, FMEA and fault-tree elements that refer to blocks, and Capella extracts FMEA rows. Executable failure behaviour is borrowed from AltaRica or from xSAP-style extension.

### Cited Findings
- The SysML v1 Safety and Reliability Analysis profile (Cameo/No Magic, later an OMG effort) extends SysML with safety information, FTA, FMEA and assurance cases on top of existing SysML constructs. It encourages reusable libraries of safety elements, and its authors note it "rhymes" with the SysML v2 efforts — [3DS/No Magic, INCOSE IS 2019](https://www.3ds.com/fileadmin/PRODUCTS-SERVICES/CATIA/NoMagic/pdf/INCOSE-IS-2019.pdf); [Integrating Safety and Reliability Analysis into MBSE](https://www.3ds.com/fileadmin/PRODUCTS-SERVICES/CATIA/NoMagic/pdf/Integrating-Safety-and-Reliability-Analysis-into-MBSE.pdf)
- Capella: FMEA details are extracted from models with the `capellambse` Python library into a design FMEA report in Excel — [INCOSE MBSE25 paper 25](https://www.incose.org/wp-content/uploads/2026/07/MBSE25-Final-Paper-25-with-Cover-Page.pdf). A Capella Days 2023 talk models component failures, the exchange scenarios they affect, and their consequences as "situations" — [CapellaDays 2023, p2m Berlin / ManTech](https://mbse-capella.org/resources/pdf/capelladays2023/CapellaDays2023_p2mBerlin_Mantech.pdf)
- SysML internal block diagrams combined with AltaRica generate FMEA from component connections and failure-mode propagation — [arXiv 2005.01993](https://arxiv.org/pdf/2005.01993v1)

### Inferences
- The Capella idea is the useful one for Pulse: an FMEA row is "component failure → *which exchange scenarios it affects* → consequence". Pulse already has scenarios, so a failure could name the stories it disrupts.

### Gaps
- I found no published SysML v2 failure-mode library and have no SysML v2 textual syntax for one. The OMG SysML v2 model-library repository should be checked directly.

## Statecharts / UML / SCXML state machines

### Takeaway
The standard pattern puts all nominal states inside one superstate (say "Operational"). A transition from the superstate to "Fault" then leaves *any* nested state, and recovery returns either to a reset state or through a history pseudostate to where it was. SCXML adds one more mechanism: errors raised while running become a platform event `error.execution` that ordinary transitions can catch.

### Cited Findings
- In SCXML-style charts (python-statemachine `StateChart`), exceptions in actions are caught and queued as the internal event `error.execution`. A transition such as `error_execution = operational.to(broken)` moves the machine to an error state; the exception is passed to callbacks as `error`; an error inside the handler is logged and ignored — [python-statemachine docs, Error handling](https://python-statemachine.readthedocs.io/en/latest/error_handling.html)
- In a hierarchical chart, an exception event goes up the state hierarchy until a superstate handles it; if none can, an error event is thrown — [USPTO 7500209, stage evaluation of a state machine](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7500209)
- Binder's state-based testing fault model has *sneak paths* (an illegal event is accepted) as well as missing and incorrect transitions. It recommends that illegal events keep the last good state, reset to a valid state, or fail safely — [York U. slides after Binder](https://www.eecs.yorku.ca/course_archive/2009-10/W/4313/slides/13b-StateErrorIdentification.pdf)

### Inferences
- For Pulse: "a fault reachable from any mode" is a superstate transition, `transition * -> Faulted on crash`, with no need to list every mode. Recovery with history (`Faulted -> previous`) matches PackML-style "Aborted → Clearing → Stopped" better than returning to the previous mode, since physical recovery usually goes through a reset.
- Binder's "sneak path" is exactly the robot case: the robot gets `place(slot)` when its nominal machine (slot occupied) should not accept it. A language can report "message arrived that no transition expects" as a problem, or turn it into a failure transition when the designer says so.

### Gaps
- No primary source fetched for UML or Harel history-state semantics in fault recovery. Shallow and deep history are well known but not cited here.

## Fault injection in simulation (Simulink, Modelica, FMI, virtual commissioning) and chaos engineering

### Takeaway
In engineering simulation, a fault is a named piece of behaviour attached to a model element and kept out of the design model (Simulink keeps it in a separate fault model file). It is switched on by a *trigger*: at a time, on a condition, by hand, or by a physical parameter. Chaos and Jepsen practice does the same in software. A separate "nemesis" actor with its own schedule injects partitions, kills, pauses and clock skew, and the checker judges the outcome against a model of correct behaviour. Virtual-commissioning literature says error-free plant models are a known gap.

### Cited Findings
- Simulink Fault Analyzer: a fault is enabled on a model element and chosen as the active fault, but it stays dormant until its *trigger* fires. Trigger types:
  - Timed ("Trigger fault at time").
  - Conditional, optionally "Trigger stays on once activated".
  - Manual, from the Fault Dashboard (R2024a).
  - Behavioral, from a fault parameter; Simscape blocks only.

  Only one fault can be active per model element — [MathWorks, Define trigger conditions](https://www.mathworks.com/help/fault-analyzer/gs/define-trigger-conditions.html); [Define and Model Faults](https://www.mathworks.com/help/fault-analyzer/gs/define-and-model-faults.html); [Fault Injection with Simulink Fault Analyzer](https://it.mathworks.com/help/fault-analyzer/gs/fault-injection-fault-analyzer.html)
- Jepsen: the *nemesis* is a special client, not bound to any node, that injects failures. Its operations come from the same generator as the client workload but on a separate schedule (`gen/nemesis` with a `cycle` of sleep, `:start`, sleep, `:stop`). `partition-random-halves` splits the cluster on `:start` and heals it on `:stop`. Client operations that time out are recorded as "may or may not have taken effect", and a linearizability checker (Knossos) judges the history. The tutorial found a stale read and fixed it with a quorum read — [Jepsen tutorial 05, nemesis](https://github.com/jepsen-io/jepsen/blob/master/doc/tutorial/05-nemesis.md)
- Jepsen's combined nemesis packages cover `:partition :packet :kill :pause :clock :file-corruption`, plus a `bitflip` nemesis; partition specs include random halves, a single isolated node and a majorities ring — [jepsen.nemesis.combined API](https://jepsen-io.github.io/jepsen/jepsen.nemesis.combined.html); [jepsen.nemesis API](https://jepsen-io.github.io/jepsen/jepsen.nemesis.html)
- Virtual commissioning: Kuhn & May argue that error models should be added to *error-free* virtual plant models to narrow the reality gap, and that even an inductive sensor shows significant differences. Earlier work (Barth et al.) tested cable breaks and sensor failures without giving specifics. Schneider et al. define safe states and test conditions only for failures above a risk-priority threshold — [KIT, Kuhn & May](https://publikationen.bibliothek.kit.edu/1000151280/149465927); see also [Springer, error implementation in virtual commissioning](https://link.springer.com/10.1007/s11740-022-01160-9)
- Siemens drives virtual plant models with the same PLC programs as the physical machine (hardware or software in the loop) — [Siemens Tecnomatix blog, virtual commissioning with the digital twin](https://blogs.sw.siemens.com/tecnomatix/virtual-commissioning-with-the-digital-twin/)
- A Datadog engineering post combines formal modelling, lightweight simulation and chaos testing in designing distributed systems — [Datadog engineering blog](https://datadoghq.com/blog/engineering/formal-modeling-and-simulation)

### Inferences
- The shared pattern, with a direct Pulse mapping:
  1. The failure is declared on the device: what it does when it fails.
  2. The *trigger* lives elsewhere: in the scenario (time, condition, by hand) or in a separate "nemesis" actor.
  3. Correctness is judged by a checker (Pulse's constraints) that never changes what happens. Jepsen's split between a nemesis schedule and a checker against a model is almost exactly Pulse's split between scenario and constraint.
- Jepsen's "an operation that timed out may or may not have taken effect" is the precise form of the communication bug in the robot story: the software does not know whether `place` happened, and its replica drifts.
- Simulink's "one active fault per element" and "trigger stays on" are small but useful semantic choices to copy (permanent versus transient).

### Gaps
- Modelica fault libraries (e.g. FaultTolerant/"Modelica fault injection" work) and FMI-based fault injection: not researched, no sources found within the call budget.
- Netflix Chaos Monkey and the principles of chaos engineering: not fetched. The well-known points (steady-state hypothesis, injecting real-world events, running in production) are **[unsourced]** here.

## Formal methods: TLA+, Alloy, Event-B, Promela

### Takeaway
Formal specs model failure as *ordinary actions of the environment* that are enabled at any time, often with a bound. Examples: `Crash(n)` sets `up[n] = FALSE`, `Recover(n)` sets it back, and message loss or duplication are actions on the network variable. Fairness is applied to the nominal actions and *not* to the failure actions, so failures may happen but are never obliged to. Message links come in a hierarchy (perfect, fair-loss, stubborn), and that choice is itself the failure model.

### Cited Findings
- A TLA+ library of communication primitives defines crash (a component stops or loses its state *undetectably*, unlike fail-stop) and send and receive omission (which can look like a crash when all messages are dropped). It models perfect, fair-loss and stubborn links, and adds crash and omission faults by *translating the specification* — [SBC WTF paper on TLA+ communication primitives](https://sol.sbc.org.br/index.php/wtf/article/download/35652/35439) (via search snippet)
- Chain-replication TLA+ model: any node can crash by setting its `up` variable to FALSE and recover by setting it to TRUE, with the number of crashes capped. A one-message mailbox produced a counterexample in which a message arriving before the previous one was read was lost — [Murat Demirbas, TLA+ project2 solution (2016)](https://muratbuffalo.blogspot.com/2016/12/tla-project2-solution-2016.html)
- Microsoft CCF's "smart casual verification" models the expected failures (node crashes, message loss) together with timeouts and message reordering — [arXiv 2406.17455, Smart Casual Verification of CCF](https://arxiv.org/html/2406.17455v1); [NSDI 25](https://www.usenix.org/system/files/nsdi25-howard.pdf)
- TLA+ has been used to model a production incident afterwards, beyond the incident report — [USENIX ;login:, Going beyond an incident report with TLA+](https://www.usenix.org/publications/loginonline/going-beyond-incident-report-tla)

### Inferences
- The usual TLA+ shape **[unsourced; standard idiom]**:
  ```
  Crash(n)    == /\ up[n] /\ crashes < MaxCrashes
                 /\ up' = [up EXCEPT ![n] = FALSE] /\ crashes' = crashes + 1 /\ UNCHANGED msgs
  LoseMsg(m)  == /\ m \in msgs /\ msgs' = msgs \ {m} /\ UNCHANGED <<up, crashes>>
  DupMsg(m)   == /\ m \in msgs /\ msgs' = msgs \cup {m}   \* msgs as a bag if duplication matters
  Next == \/ \E n: Step(n) \/ \E n: Crash(n) \/ \E m \in msgs: LoseMsg(m)
  Spec == Init /\ [][Next]_vars /\ \A n: WF_vars(Step(n))   \* no fairness on Crash/LoseMsg
  ```
  In Promela the same is a nondeterministic `if :: … :: crash -> … fi` branch or a lossy channel process. In Event-B it is a separate `crash` event refined in later machines. **[unsourced]**
- Lesson for Pulse: Pulse is deterministic and scenario-driven rather than exhaustive, so "a crash enabled at any time" becomes "the scenario says when it happens". The TLA+ habit worth keeping is that failure is an action of the *environment* (the world), not of the device's nominal logic, and is bounded and named.

### Gaps
- Hillel Wayne's and Lamport's own writing on failure modelling was not found by search. Alloy and Event-B were not looked into specifically.

## Fault / error / failure: the distinctions people make

### Takeaway
Avizienis, Laprie, Randell and Landwehr (2004) give the standard chain: a *fault* (a defect, possibly dormant) is activated into an *error* (a wrong internal state), which spreads and, when it reaches the service interface, becomes a *failure*. A component's failure is a fault for the components that use it. That makes "the software's wrong belief" (an error in the module) → "wrong command" (the module's failure) → "external fault for the robot" → "robot crash" (the robot's failure) one chain, not three unrelated events.

### Cited Findings
- Avizienis, Laprie, Randell, Landwehr, "Basic concepts and taxonomy of dependable and secure computing", IEEE TDSC 1(1), 2004, pp. 11–33. The threats are faults, errors and failures; the means are fault prevention, tolerance, removal and forecasting — [IEEE Xplore 1335465](https://ieeexplore.ieee.org/document/1335465); [UMD DRUM](https://drum.lib.umd.edu/handle/1903/6459)
- Definitions as summarised in Wikipedia's Dependability article, which cites Avizienis et al. for the chain:
  - Fault: "a defect in a system"; it may never cause an error if its triggering inputs never occur.
  - Error: "a discrepancy between the intended behavior … and its actual behavior inside the system boundary".
  - Failure: "an instance in time when a system displays behavior that is contrary to its specification", i.e. errors that reach the boundary.
  - The chain is "Fault leading to Error leading to Failure leading to Error, etc.", so a failure of one service acts as a fault in another.
  - Persistence: transient, intermittent, permanent.

  — [Wikipedia, Dependability](https://en.wikipedia.org/wiki/Dependability)
- The distributed-systems split between crash (undetectable), fail-stop (detectable) and omission faults — [SBC WTF paper](https://sol.sbc.org.br/index.php/wtf/article/download/35652/35439)

### Inferences
- From the 2004 paper but not checked against its text here **[unsourced]**:
  - Fault classes: development versus operational; internal versus external; natural versus human-made; hardware versus software; malicious versus non-malicious; permanent versus transient. *Interaction faults* are external, from outside the boundary.
  - Failure modes are described by domain (content, early or late timing, halt, erratic), detectability (signalled or unsignalled), consistency (consistent versus inconsistent or Byzantine) and severity.
  - A dormant fault becomes active.
- For Pulse, three useful separations:
  1. *Cause* (a fault: burnt motor, comms bug, occupied slot) versus *state* (an error: the robot is jammed, the module's replica is wrong) versus *what others see* (a failure: an omitted `done` message, a `fault` alarm, a crash). Devices say only what crosses the boundary, so a failure is visible only as a message or as silence.
  2. *Signalled* versus *unsignalled*. A gripper that reports "part released" is a signalled failure; a robot that just stops sending is an omission, and Pulse already shows it as a stuck story.
  3. *Anticipated* failures (in the device's interface: fault codes, alarms) versus *unanticipated* ones (the scenario injects them, the model has no transition for them). This anticipated/unanticipated split is a design distinction I could not find a source for, but it matches EMV2 (error types declared on ports) against fault injection (triggered from outside).

### Gaps
- The full text of Avizienis 2004 could not be read: one copy returned 410 and another was an unreadable slide PDF. The class list and failure-mode attributes above need checking against the paper.

## Guidelines: which failures belong in a design model, and how a software belief becomes a physical failure

### Takeaway
The sources agree on a few points:
- Model failures at the *interface*, using a small vocabulary: omission, commission, wrong value, early or late.
- Start with propagation only, and add state machines where they matter.
- Keep fault triggers apart from the design, and judge results with a separate checker.
- Model only failures whose handling the design must decide (above a risk threshold, or ones that change outcomes).

### Cited Findings
- EMV2 practice: begin with propagations and flows, add component behaviour incrementally, and let a consistency check list unhandled propagations — [aadl-modeling list](https://lists.sei.cmu.edu/pipermail/aadl-modeling/2017-April/000014.html). The error model is added in a second phase after the functional and hardware model — [SEI blog](https://sei.cmu.edu/blog/the-aadl-error-library-4-families-of-system-errors)
- HiP-HOPS: one expression per output deviation, built from internal failures and input deviations — [IFAC 2005](https://skoge.folk.ntnu.no/prost/proceedings/ifac2005/Fullpapers/03938.pdf)
- Virtual commissioning: test only failures above a risk-priority threshold, each with a defined safe state (Schneider et al., as cited by Kuhn & May) — [KIT](https://publikationen.bibliothek.kit.edu/1000151280/149465927)
- Capella FMEA: a component failure is linked to the *exchange scenarios it affects* and to consequences — [CapellaDays 2023](https://mbse-capella.org/resources/pdf/capelladays2023/CapellaDays2023_p2mBerlin_Mantech.pdf)
- Jepsen: inject realistic faults (partition, kill, pause, clock); treat indeterminate operations as maybe-applied; judge against a model — [Jepsen tutorial](https://github.com/jepsen-io/jepsen/blob/master/doc/tutorial/05-nemesis.md)

### Inferences (proposals for Pulse, for the designer to judge)
- **Cross-component chain, as in the robot story.**
  1. Fault: a comms bug loses the "slot filled" message, which is an omission on a module input.
  2. Error: the planner's replica believes the slot is empty, and Pulse already measures that drift.
  3. Failure of the planner: it sends `place(slot 3)` to the robot, a wrong value or commission.
  4. External fault for the robot, met in the occupied-slot condition.
  5. The robot's failure: a crash, which other modules see as a `fault` message or as silence, i.e. omission of `done`.

  Every step except the physical outcome already exists in Pulse. What is missing is "what the device does when it meets a condition its nominal transitions do not cover".
- **Language shapes seen in the survey, cheapest first:**
  1. *Scenario injection* (Simulink trigger, Jepsen nemesis): a story line says `Robot1 fails Crashed` at a time or when a condition holds. The device declares only which failure modes it has and what it says when it enters one, e.g. `fault Crashed says alarm(code)`.
  2. *A failure transition from any mode* (statechart superstate, TLA+ environment action): `fault Crashed from *`, with no nominal transition touched, and recovery through an explicit reset mode (PackML-like Aborted → Clearing → Stopped).
  3. *A conditional, device-side failure* (AltaRica guard; EMV2 incoming propagation → transition): `fault Crashed when place arrives and slot.occupied`. The device world says how physics answers a wrong command. This is world behaviour (a physical fact), not a constraint, which keeps Pulse's rule that constraints never change what happens: a constraint can still *report* "placed onto an occupied slot", while the device's fault rule says what physically follows.
  4. *A propagation vocabulary* (EMV2/HiP-HOPS): tag what a failure looks like from outside, e.g. omission of `done`, commission of `released`, a wrong value. This is optional and useful for reports.
- **What to avoid for a sketch canvas:** probability distributions on failure events (AltaRica, EMV2) and exhaustive any-time failures (TLA+) both work against Pulse's deterministic scenarios. Let the story say when.

### Gaps
- No sourced guideline was found that says outright "model the software's wrong belief as the cause of the physical failure". That chain is inferred from Avizienis's recursive fault→error→failure and from HiP-HOPS input-deviation propagation.
- PackML failure states (Aborting, Aborted, Clearing, Held, Suspended) are outside this file's scope and covered elsewhere.
