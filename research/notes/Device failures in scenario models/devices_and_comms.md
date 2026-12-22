# How languages and tools combine device behaviour, communication and scenarios

Scope: where existing approaches put (1) what a device reports, (2) who hears it, (3) what the scenario or test does next, how they inject failures, and how they stay deterministic. Pulse context: devices have timed actions, modes with continuous change, and transitions. Today a device message is written twice (`emit` in the action, and again in the story line that waits for it), and failures outside the expected transitions are hard to write.

## IEC 61499 function blocks: event and data wiring kept apart from behaviour (ECC)

### Takeaway
A 61499 block declares its event and data ports once, in its interface. Wiring is a separate network of event connections and data connections. Behaviour is a state chart (the ECC) whose state actions name at most one algorithm and at most one output event. The sender never names a receiver. That is close to the designer's Qt-like `link(event, queue, method)`.

### Cited Findings
- A function block type has an interface and an implementation. The interface holds event inputs and outputs as well as data inputs and outputs. "WITH constraints" associate events with data. — [Wikipedia: IEC 61499](https://en.wikipedia.org/wiki/IEC_61499)
- In a Basic FB, behaviour is an Execution Control Chart (ECC), which resembles a UML state diagram. Each state can have several actions, and each action references zero or one algorithm and zero or one event. — [Wikipedia: IEC 61499](https://en.wikipedia.org/wiki/IEC_61499)
- A Composite FB is defined by a network of function blocks. A Service Interface FB hides its code, and its function is described only by service sequences (sequence diagrams of the exchange between the application and a resource or device). — [Wikipedia: IEC 61499](https://en.wikipedia.org/wiki/IEC_61499)
- Adapter interfaces bundle several event and data connections into one connection. — [Wikipedia: IEC 61499](https://en.wikipedia.org/wiki/IEC_61499)
- 61499 replaces the cyclic execution of 61131 with an event-driven model, which allows the execution order to be stated explicitly. Periodic execution is modelled with an E_CYCLE block. — [Wikipedia: IEC 61499](https://en.wikipedia.org/wiki/IEC_61499)
- An ECC transition condition can combine an event input with a Boolean guard over data, for example `EI [Input_Var=0]`. If an event has no WITH association with a variable, that variable is not refreshed when the event fires, so a downstream block misses the new value. — [AIC3 IEC 61499 curriculum, Module 3 slides](https://aic3lab.github.io/IEC61499-Curriculum/assets/files/Module3-8ea624a61df925faced4b09149344d28.pdf)
- Part 3 of the standard (tutorial information) is listed as withdrawn. — [Wikipedia: IEC 61499](https://en.wikipedia.org/wiki/IEC_61499)

Structure, schematically (taken from the facts above; this is not literal 4diac XML):
```
FB Gripper
  EVENT_INPUT  PLACE  WITH target
  EVENT_OUTPUT DONE   WITH slot ; FAULT WITH code
  ECC: START --PLACE--> Moving [alg: move]  --DONE_internal--> Idle [event: DONE]
Application network:
  EventConnection  Gripper.DONE -> Controller.PART_PLACED
  DataConnection   Gripper.slot -> Controller.slot
```

### Inferences
- The device's report is declared once, as an event output in the interface, and fired from an ECC action. Who hears it lives only in the connection network. A connection can then be checked against the interface, so both sides never restate the event.
- The service sequences of an SIFB are close to Pulse's stories: the block's inside is hidden, and only the exchange of messages with its environment is described. They are a precedent for "the scenario plays, the module has no behaviour".
- WITH ("this event carries this data") is a direct analogue of a Pulse message carrying copies.

### Gaps
- I could not reach the 4diac Basic FB help page (it redirected to a 404), so no verbatim ECC syntax is quoted.
- Not researched: execution-semantics differences between 61499 runtimes, which are known to differ in the literature (e.g. sequential versus cyclic execution in FORTE and other runtimes).

## IEC 61131-3 SFC: steps, transitions, action qualifiers, and fault branches

### Takeaway
SFC says what happens on entering, staying in, and leaving a step through action qualifiers (N, S, R, P, L, D, SD, DS, SL), some of them timed. Fault handling is mostly per-step supervision (a timeout or condition on a step that raises an error and waits for acknowledgement) plus interlocks, kept apart from the normal transitions.

### Cited Findings
- N: the action runs while the step is active. S: it starts on step activation and keeps running after the step ends, until it is reset. R: it deactivates a stored action. — [Beckhoff TwinCAT: Qualifiers for actions in SFC](https://infosys.beckhoff.com/content/1033/tc3_plc_intro/2528356235.html); [Schneider Machine Expert](https://product-help.schneider-electric.com/Machine%20Expert/V2.1/en/SoMProg/SoMProg/D-SE-0083504.html)
- L: runs until the step ends or a time span has passed. D: starts after a delay, but only if the step is still active. SD: starts after the delay even if the step has ended, and latches until reset. DS: delayed, then stored, only if the step is still active. SL: stored and time-limited. L, D, SD, DS and SL take a TIME constant (e.g. `L T#10s`). — [Beckhoff](https://infosys.beckhoff.com/content/1033/tc3_plc_intro/2528356235.html)
- Vendors differ on P. CODESYS runs the action exactly twice, once on step activation and once on deactivation. Rockwell adds P1 (rising edge only). — [ABB/CODESYS SFC qualifiers](https://help.plc.abb.com/_cds_sfc_qualifiers_actions.html); [Rockwell Studio 5000: Action](https://www.rockwellautomation.com/en-us/docs/studio-5000-logix-designer/38-01/contents-ditamap/instruction-set/sfc-instructions/action.html)
- A deactivated action runs one more time, so in TwinCAT such an action runs at least twice. — [Beckhoff](https://infosys.beckhoff.com/content/1033/tc3_plc_intro/2528356235.html)
- Siemens S7-GRAPH reports interlock errors and supervision (monitoring) errors separately, each with entering and leaving events. An unsatisfied interlock is a fault but does not block advancing to the next step. Errors can require operator acknowledgement (FB parameter ACK_EF, enabled by EN_ACKREQ). — [Siemens SCE S7-GRAPH training](https://www.automation.siemens.com/sce-static/learning-training-documents/classic/programming-languages/c01-s7graph-en2.pdf); [Siemens forum](https://support.industry.siemens.com/tf/zh/en/posts/95604)
- A third-party source (unofficial) says supervision errors stay latched after the condition clears, until ACK_EF sees a rising edge. — [industrialmonitordirect blog](https://industrialmonitordirect.com/blogs/knowledgebase/s7-graph-supervision-stuck-red-after-condition-clears)
- In S7-GRAPH a desired step can be activated manually only after the current active step is deactivated; there are manual, automatic and stepping modes. — [Siemens SCE S7-GRAPH training](https://www.automation.siemens.com/sce-static/learning-training-documents/classic/programming-languages/c01-s7graph-en2.pdf)

### Inferences
- The SFC split matches what Pulse needs. A step is "the device is doing X". The qualifiers are entry, exit and timed effects. Supervision is "if this step takes longer than T, or condition C holds, that is a fault", attached to the step and not drawn as an extra transition. It describes a failure outside the expected transitions without enumerating every abnormal path.
- Supervision that latches and waits for acknowledgement is a common PLC idiom: the chain stops in its step with an error flag, and does not jump to a fault step. For a sketch, "stuck in step, error raised, waits for ack" may be enough, and it matches Pulse's existing "story is stuck" report.

### Gaps
- No primary source found for "step chain with explicit fault branch" design guidelines (e.g. jump to a fault step and back), only the supervision/interlock mechanism.

## Hybrid systems: Lingua Franca, Modelica state machines, Stateflow/Simulink, Ptolemy II

### Takeaway
Reactor and synchronous languages get determinism by declaring, per reaction, its triggers, what it reads, and its effects (ports and actions it may write), by running everything in logical time, and by breaking ties in declaration order. Lingua Franca separates logical actions (internal timing) from physical actions (the only door for outside-world events). Modelica's clocked state machines declare per transition whether it is immediate or delayed and whether it resets the target state.

### Cited Findings
- Lingua Franca reaction form: `reaction [<name>] (triggers) [<uses>] [-> <effects>] {= ... =}`. Triggers can be inputs, outputs of contained reactors, timers, actions, `startup`, `shutdown` or `reset`. Effects list the outputs or actions the reaction may write. — [LF docs: Reactions](https://www.lf-lang.org/docs/writing-reactors/reactions)
- Example:
  ```
  timer t1(100 msec, 100 msec)
  reaction(t1) -> y {= self->s += 1; lf_set(y, self->s); =}
  ```
  — [LF docs: Reactions](https://www.lf-lang.org/docs/writing-reactors/reactions)
- Reactions of one reactor are mutually exclusive and run in tag order. Declaration order breaks ties among reactions enabled at the same moment, which makes the output deterministic. — [LF docs: Reactions](https://www.lf-lang.org/docs/writing-reactors/reactions)
- Actions are declared as `logical action <name>(<min_delay>, <min_spacing>, <policy>)` or `physical action ...`. A logical action scheduled at logical time t with delay d fires at t+d, and only reactions of its own reactor may schedule it. A physical action takes its timestamp from the physical clock and is "the mechanism for obtaining input from the outside world". Code outside the program, such as a thread or callback, can schedule it. A zero delay means one microstep later. — [LF docs: Actions](https://www.lf-lang.org/docs/writing-reactors/actions)
- Modelica clocked state machines: a transition has the options `immediate` (default true: fires on the current condition; false: on `previous(condition)`), `reset` (default true: the target state's state machines restart and variables return to their start values) and `synchronize` (default false). They are based on Lucid Synchrone's clock calculus. — [Modelica spec, ch. 17 State Machines](https://specification.modelica.org/master/state-machines.html); [Elmqvist et al. 2012 slides](https://chess.eecs.berkeley.edu/pubs/956/dreams-elmqvist-nov-2012.pdf)
- Elmqvist, Mattsson and Otter (2014) proposed generalising these clocked machines to continuous time, re-initialising a state block on re-entry when the reset flag is set. — [Modelica Conference 2014 paper](https://2014.international.conference.modelica.org/proceedings/html/submissions/ECP14096183_ElmqvistMattssonOtter.pdf)
- The Modelica Standard Library's StateGraph is not based on the language-level state machines. — [Wolfram SystemModeler docs: ModelicaReference.StateMachines](https://reference.wolfram.com/system-modeler/libraries/ModelicaReference/ModelicaReference.StateMachines.html)

### Inferences
- LF's "effects" list is the precise version of "what a device says": a reaction must declare the ports it may send on, and the compiler rejects writing to an undeclared one. A Pulse device action could declare `reports TransferDone` (an effect), while the story line only waits for or reacts to it, so the message is written once.
- LF's physical action fits failure injection: an event from outside the model's own logic gets a timestamp and enters the deterministic order. A scenario-level "the gripper releases unexpectedly at t" is a physical action that the scenario, not the device logic, schedules.
- Modelica's `reset` flag says whether re-entering a mode keeps or loses its state, a choice Pulse modes also have to make (e.g. on resuming after a failure).

### Gaps
- Stateflow/Simulink (zero-crossing events, during/entry/exit actions) and Ptolemy II modal models / models of computation were not fetched within the call budget. No sourced claims are made about them here.
- Lohstroh/Lee papers on reactor determinism (e.g. "Reactors: a deterministic model for composable reactive systems") were not fetched.

## Discrete-event simulation and virtual commissioning: how failures and test scenarios are specified

### Takeaway
DEVS formalises a device as a state with a lifetime (time advance), external transitions (on input), internal transitions (on timeout), and an output emitted just before the internal transition. Coupling lists say who hears what, and a Select function breaks ties. Commercial and DES tools model failures as a separate interrupting state, with time-to-failure and repair distributions or schedules, plus a policy for the work that was interrupted. Virtual commissioning adds "fault frameworks" that force sensor values and record regression scenarios, but error modelling there is acknowledged to be underdeveloped.

### Cited Findings
- Atomic DEVS: M = <X, Y, S, s0, ta, δext, δint, λ>. ta is a state's lifespan. δext: Q×X→S applies when an input arrives. δint: S→S applies when the elapsed time reaches the lifespan. λ: S→Y produces an output when the lifespan ends. — [Wikipedia: DEVS](https://en.wikipedia.org/wiki/DEVS)
- Coupled DEVS: N = <X, Y, D, {Mi}, Cxx, Cyx, Cyy, Select>. Cxx holds external input couplings, Cyx internal couplings (component outputs to component inputs), Cyy external output couplings. Select: 2^D→D "defines how to select the event from the set of simultaneous events". The simulator computes y←λ(s), sends it, then applies δint. — [Wikipedia: DEVS](https://en.wikipedia.org/wiki/DEVS)
- MathWorks SimEvents machine-failure example: a separate `breakdownGenerator` chart sends a `breakdown` message at random times (Gaussian, mean = MTTF). The machine's `operatingStates` chart has the states `operationAction`, `maintenanceAction` and `breakdownAction`. A repair takes a serviceman from a pool for a Gaussian time (MTTR) and then sends `repairDone`. A setting "Resume operation post repair" decides whether the interrupted part is resumed or discarded as waste. Overlapping maintenance and breakdown add extra time. — [MathWorks: Modeling Machine Failure](https://www.mathworks.com/help/simevents/ug/machine-failure-demo.html)
- AnyLogic's Downtime block has the types maintenance (can be scheduled), failure/repair (not scheduled), and custom interruptions. A schedule in on/off mode puts the resource down during the "on" periods. A downtime task is delayed while the resource does higher-priority work. — [AnyLogic help: Downtime](https://anylogic.help/9/libraries/process-modeling/downtime.html)
- The AnyLogic turbine tutorial models failure in a statechart instead: a transition from Operating to Failure triggered by a rate of 1/MTTF, and back on a "repaired" message. (From the search snippet; the page itself returned 403.) — [AnyLogic turbine tutorial](https://anylogic.help/tutorials/turbine-maintenance/5-turbine-agent-behavior.html)
- Virtual commissioning: a Production Engineering paper argues that VC models often ignore errors, and that even a benign inductive sensor can produce meaningful model/reality differences. Prior work mentions testing cable breaks or sensor failures without giving methods. — [Springer, Production Engineering, s11740-022-01160-9](https://link.springer.com/10.1007/s11740-022-01160-9)
- Rockwell's "Fault Framework" slides: add faults to any model, force sensor feedback values, record regression tests, and add assertions. — [Rockwell Fault Framework (ROKLive 2024)](https://rockwellautomation.com/content/dam/rockwell-automation/documents/pdf/events/roklive-emea-2024/digital-engineering-summit/fault-framework.pdf)
- MathWorks describes a Simulink/Simscape plant model with fault injection for stress-testing PLC logic, the PLC code running unchanged in co-simulation. — [MathWorks webinar slides](https://in.mathworks.com/content/dam/mathworks/mathworks-dot-com/company/events/webinar-cta/5226350-presentation.pdf)

### Inferences
- DEVS is the closest formal match to Pulse devices. A timed action is a state with ta. "Emits TransferDone when done" is λ at the end of the lifespan. Who hears it is only in the couplings (Cyx), never in the atomic model. Select is the deterministic tie-break that Pulse already needs for simultaneous messages.
- The DES tools agree that a failure is (a) a separate cause, a generator or schedule outside the machine's normal logic, (b) an interrupting state, and (c) a policy for the interrupted work (resume or scrap). For a low-effort sketch, a scenario-scheduled failure ("at t, arm fails during Transfer") is the right first step. MTBF/MTTR distributions are production-simulator fidelity, and they also cost reproducibility unless seeded.
- The VC fault frameworks (force a sensor value, record a scenario, add assertions) are close to what a Pulse scenario would do to inject a failure: the test drives the world, not the controller.

### Gaps
- Siemens Plant Simulation's failure profiles (availability %, MTTR, failure zones based on simulation time, operating time or processing time) were not found in primary documentation. The search returned only general reliability material, so nothing is claimed about them.
- FlexSim MTBF/MTTR objects were not researched.

## Actor models and supervision (Erlang/OTP)

### Takeaway
In OTP, failure is a first-class signal. A crashed process does not repair itself: its supervisor hears it, and the recovery is declared separately as a policy (which children restart, when, how often), not as transitions inside the worker.

### Cited Findings
- A child spec is a map: `#{id => ch3, start => {ch3, start_link, []}, shutdown => brutal_kill}`, with optional `restart`, `significant`, `shutdown`, `type` and `modules`. Children start in list order and stop in reverse order. — [Erlang/OTP Supervisor Behaviour](https://www.erlang.org/doc/system/sup_princ.html)
- Strategies (`SupFlags = #{strategy => ...}`, default one_for_one): one_for_one restarts only the failed child. one_for_all terminates and restarts all the children. rest_for_one restarts the failed child and those started after it. — [Erlang/OTP](https://www.erlang.org/doc/system/sup_princ.html)
- Restart intensity `#{intensity => MaxR, period => MaxT}` (defaults 1 and 5 s): with more than MaxR restarts within MaxT seconds, the supervisor kills its children and itself, and the failure escalates to its parent. — [Erlang/OTP](https://www.erlang.org/doc/system/sup_princ.html)
- Restart types: permanent (always restarted), transient (only after an abnormal exit, i.e. one other than `normal`, `shutdown` or `{shutdown, Term}`), temporary (never). — [Erlang/OTP](https://www.erlang.org/doc/system/sup_princ.html)

### Inferences
- The split carries over to Pulse. A device need not model every failure path. It can simply "fail" (enter a failed state with a reason), and who hears and what happens next belong elsewhere: in OTP, a supervisor policy; in Pulse, the story that waits on the device. This matches the user's point that failures fall outside expected transitions.
- The order of children (rest_for_one) encodes dependency, which is a way of saying "who depends on whom" without wiring each message.
- Caveat: OTP is a runtime recovery mechanism. Pulse modules have no behaviour of their own, so the recovery policy would be played by scenarios and not be executable logic. What carries over is the idea (a failure is a message to a declared listener), not the mechanism.

### Gaps
- Akka typed supervision (SupervisorStrategy.restart/stop/resume, DeathWatch `Terminated` signal) was not fetched.

## Digital-twin publication: PackML and OPC UA state machines, alarms and conditions

### Takeaway
PackML gives one fixed machine state model with acting ("-ing") states, entered by commands and left on StateComplete, and wait states. Abort is reachable from any state on command or machine fault. Held (an internal cause) is kept apart from Suspended (an external cause such as starvation or blockage). OPC UA separates transient events from stateful Conditions and Alarms (ActiveState, Acked/Confirmed, Shelved, Suppressed) and publishes both through event notification.

### Cited Findings
- PackML states: acting states Aborting, Clearing, Stopping, Holding, Starting, Suspending, Unsuspending, Resetting and Completing are entered on command and end with StateComplete. Wait states are Aborted, Stopped, Idle, Held, Suspended and Completed. Execute is entered on Starting's StateComplete and needs a command (Complete, in the 2022 revision) to leave. — [Beckhoff SPT: PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html)
- Abort is given by code, e.g. on an E-stop. Hold and Stop are issued by the operator. Suspend is issued when an upstream or downstream dependency is not met. A typical sequence: power on in Aborted, then Clear to Stopped, Reset to Idle, Start to Execute. The same page gives a conflicting example ("If faulted, Clear to get to Idle"). — [Beckhoff SPT](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html)
- The ABORTING state can be entered at any time, in response to the Abort command or on a machine fault. Held is for internal conditions (a consumable running short), Suspended for external ones (an upstream machine failing to deliver). — [PLCopen: mapping of OMAC state diagram](https://www.plcopen.org/sites/default/files/downloads/mapping_of_omac_state_diagram_v8.pdf); [Beckhoff SPT training](https://beckhoff-usa-community.github.io/SPT-Libraries/SPT%20Training/PackMLModeAndStates.html)
- Up to 17 states per mode, and a mode can use a valid subset. Standard modes are Production, Maintenance and Manual (plus Invalid), and custom modes are allowed. A mode can change only in Aborted or Stopped. Every mode must support at least Aborted, Stopped, Idle and Execute. — [Beckhoff SPT](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html); [Schneider PackML library: Operation modes](https://product-help.schneider-electric.com/Machine%20Expert/V1.1/en/PackMLli/PackMLli/PackMLLb_Overview/PackMLLb_Overview-3.htm)
- OPC UA has a companion spec that maps PackML (PackMLMachineStateMachineType) onto OPC UA state machines. — [OPC 30050 PackML, 6.3.7](https://reference.opcfoundation.org/specs/OPC-30050/6.3.7)
- OPC UA Part 9: "Unlike the BaseEventType, Conditions are not transient." Retain = True marks a Condition as "in a state that is interesting". Events are generated for retained Conditions plus the transition to Retain = False. Disabling a Condition stops its notifications. ConditionRefresh replays all retained Conditions between RefreshStart and RefreshEnd, so a client can resynchronise. A previous state that still needs operator attention is kept as a ConditionBranch. — [OPC UA Part 9, 5.5](https://reference.opcfoundation.org/Core/Part9/v105/docs/5.5)
- AlarmConditionType extends AcknowledgeableConditionType with ActiveState ("the situation the Condition is representing currently exists"), InputNode (the Variable whose value drives the alarm), SuppressedState (automatic, e.g. when machinery is shut down) and ShelvingState (operator hides nuisance alarms). A latched alarm stays retained until it is confirmed, acknowledged and reset. — [OPC UA Part 9, 5.8.2](https://reference.opcfoundation.org/Core/Part9/v105/docs/5.8.2)

### Inferences
- PackML gives Pulse a ready vocabulary for failures outside expected transitions. "Abort from any state on a fault" is a single declared escape, not an edge per state. Aborted → Clear → Stopped → Reset → Idle is the recovery path. Held/Suspended separates "my fault" from "a neighbour's fault", which bears directly on knowledge asymmetry (does the cell know why it is waiting?).
- OPC UA's split between a transient event ("TransferDone happened") and a stateful condition ("the gripper is in fault, not yet acknowledged") is a useful distinction for Pulse. Device messages are events. A failure is a condition that persists until somebody acknowledges or clears it, and a run could report conditions that nobody ever acknowledged.
- The InputNode idea ("this alarm is derived from that variable") suggests failures can be declared as conditions over device state (e.g. `gripper.holding and not expected`), not only as messages.

### Gaps
- AckedState/ConfirmedState details (Part 9 §5.7) and the event-notifier hierarchy (§6.2) were not read in full.
- Asset Administration Shell (how submodels publish states and events) was not researched.
- The authoritative PackML transition table (ANSI/ISA TR88.00.02) is paywalled. The secondary sources conflict on the Clear target (Stopped or Idle).

## Lessons: where each approach puts "what the device says", "who hears it", and "what happens next"

### Takeaway
Almost every approach declares a device's outputs once, in its interface or effects, keeps the receivers in a separate wiring or coupling layer, and keeps the reaction to failures in a third place (a supervisor, a mode-level abort, an alarm handler, a test script). Duplication goes away when the device says what it can report, the wiring or story says who listens, and the scenario never restates what the device emits.

### Cited Findings
- 61499: the event output is in the interface and fired by an ECC action. Receivers are set by event connections. The next step is the receiver's ECC. — [Wikipedia: IEC 61499](https://en.wikipedia.org/wiki/IEC_61499)
- DEVS: the output λ is in the atomic model. Receivers are in the couplings Cxx, Cyx and Cyy. The next step is the receiver's δext. Ties are broken by Select. — [Wikipedia: DEVS](https://en.wikipedia.org/wiki/DEVS)
- Lingua Franca: outputs are reaction effects, receivers are connections, and outside events enter through physical actions. Order is set by tags plus declaration order. — [LF Reactions](https://www.lf-lang.org/docs/writing-reactors/reactions); [LF Actions](https://www.lf-lang.org/docs/writing-reactors/actions)
- OTP: the failure is an exit signal. The supervisor is the receiver, by tree position. The next step is the declared restart strategy. — [Erlang/OTP](https://www.erlang.org/doc/system/sup_princ.html)
- SimEvents/AnyLogic: the failure comes from a separate generator or schedule. The machine chart is the receiver. The next step is a breakdown state plus a resume-or-scrap policy. — [MathWorks](https://www.mathworks.com/help/simevents/ug/machine-failure-demo.html); [AnyLogic Downtime](https://anylogic.help/9/libraries/process-modeling/downtime.html)
- PackML/OPC UA: the device publishes its state and conditions. Clients subscribe. The next step is a command (Clear, Reset), often from an operator. — [Beckhoff SPT](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html); [OPC UA Part 9](https://reference.opcfoundation.org/Core/Part9/v105/docs/5.5)

### Inferences (options for Pulse; for the designer to judge)
- **Write the message once.** Either (a) the device action declares what it reports (`move ... reports TransferDone`, like LF effects or DEVS λ), and the story line `arm -> TransferDone -> Controller` is checked against it, or (b) only the story says it, and the device's action ends silently with the run binding the story's waiting line to the end of the action. (a) matches every surveyed tool. (b) is lighter for a sketch, but the device then no longer says what it can report.
- **Who hears it stays in the story**, not in a link table. Unlike 61499 or DEVS couplings, Pulse describes a scenario and not a runtime (the designer's own point). Stories already act as the coupling layer, so Qt-like links would duplicate them.
- **Failures as injected outside events.** Following LF physical actions, SimEvents breakdown generators and VC fault frameworks, a scenario can schedule a failure on a device (`at 12 s: arm fails with GripperReleased`). The device then enters a declared failed or aborted mode (one PackML-style escape from any mode, not an edge per mode). The run shows which stories are left waiting, which uses Pulse's existing "story stuck" report.
- **Supervision instead of fault branches.** Following S7-GRAPH, a step or action can carry a time limit or condition, and if it is broken the device raises a fault. That covers "the system put a part where one already was" without the designer foreseeing the exact path.
- **Events and conditions.** Following OPC UA, separate a one-off message (TransferDone) from a fault that lasts until it is cleared or acknowledged. A run could report a condition nobody cleared, as it reports stuck stories.
- **Determinism.** Every surveyed formalism fixes simultaneous events with an explicit rule (DEVS Select, LF declaration order plus microsteps, the SFC scan cycle). Scheduled failures keep runs reproducible. Random MTBF/MTTR needs a seed and is production-simulator fidelity, not early-sketch fidelity.
- **Sketch versus production.** A sketch needs a scheduled failure, a failed mode, a waiting story, and Held-versus-Suspended wording. A production simulator adds MTBF/MTTR distributions, resume or scrap of interrupted work, repair resources, alarm acknowledge/shelve/suppress, and restart intensity.

### Gaps
- No sourced example was found of a language that combines scenario scripting (story lines) with device failure injection in one notation. Test scripts in VC tools are tool-specific and mostly undocumented publicly.
- Not covered: UML/SysML sequence diagrams with exception fragments (`break`), scenario languages such as Live Sequence Charts or Behavioral Programming, and Gherkin-style test scenarios for PLCs. They are likely relevant to the "scenario, not runtime" question and could be researched next.
