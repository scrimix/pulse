# Scenario languages: ordered interactions, waiting, alternatives, interruptions, failures

Context for the reader: Pulse problems are (P1) a device's report written twice (`emit TransferDone` in the device and the story line that waits for it) and (P2) describing failures outside expected behaviour (robot crash, part moved by hand) while keeping scenarios controlled and readable. Each section ends with what the language suggests for P1 and P2.

## MSC (ITU-T Z.120) and UML sequence diagrams: combined fragments, timeouts, existential meaning

### Takeaway
UML/MSC give a small, well-known vocabulary for alternatives and failures inside one chart (`alt`, `opt`, `break`, `neg`, `assert`, `critical`, `ignore/consider`; MSC has timers and inline `alt`/`exc`), but a chart by default means "this can happen" (existential), not "this must happen", and a failure is just another drawn branch; nothing separates the environment from the system.

### Cited Findings
- `alt`: only one operand is chosen, the one whose guard is true; `opt`: the sole operand runs or nothing happens — [Altova UModel manual](https://altova.com/manual/UModel/umodelbasic/umcombined_fragment.html)
- `break`: when executed, abandons the rest of the enclosing sequence; if its guard is false the break operand is ignored — [Microsoft VS 2012 docs](https://learn.microsoft.com/en-us/previous-versions/visualstudio/visual-studio-2012/dd465153(v=vs.110)); [UML spec 14.3.3 excerpt](https://site.uottawa.ca/~tcl/gradtheses/mnojoumian/ThesisFiles/FinalSpec/UML/14.3.3.html)
- `neg`: the traces inside are invalid; all others are considered valid. `assert`: designates the (only) valid sequences, often combined with `consider`/`ignore` — [Altova](https://altova.com/manual/UModel/umodelbasic/umcombined_fragment.html); [IBM interaction operators](https://ibm.com/docs/SSRTLW_9.6.0/com.ibm.xtools.sequence.doc/topics/rinteracoperate.html)
- `critical`: the sequence inside cannot be interleaved by other traces; `ignore`/`consider` list messages the fragment does not / does respond to — [IBM](https://ibm.com/docs/SSRTLW_9.6.0/com.ibm.xtools.sequence.doc/topics/rinteracoperate.html); [Microsoft](https://learn.microsoft.com/en-us/previous-versions/visualstudio/visual-studio-2012/dd465153(v=vs.110))
- Z.120 (1999) has a dedicated timer section (set/reset/timeout, §4.8) and inline expressions including alternative composition (§7.2/§15); Corrigendum 1 (2001) revised timing in inline expressions — [Z.120 TOC](https://www.itu.int/dms_pubrec/itu-t/rec/z/T-REC-Z.120-199911-S!!TOC-HTM-E.htm); [Z.120 Cor.1](https://www.itu.int/ITU-T/2001-2004/com17/languages/Z.120Cor1-1201.pdf)
- Z.120's process-algebra semantics covers single MSCs but one formalisation lacks interpretation for conditions and treats timers as local actions — [Springer paper](https://rd.springer.com/content/pdf/10.1007/978-0-387-35394-4_1.pdf)
- The motivation for LSCs (below) is exactly that MSCs only describe sample (existential) runs; Damm & Harel note "the existential reading is the default" — [Damm & Harel, LSCs](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user56/LSCs.pdf)

Shape (UML textual, PlantUML-like):
```
Warehouse -> Robot1 : Transfer(from,to)
alt done
  Robot1 -> Warehouse : TransferDone
else gripper lost part
  Robot1 -> Warehouse : PartReleased
  break
    Warehouse -> Operator : Alarm
  end
end
```

### Inferences
- P1: a sequence diagram draws the reply once, as an arrow from the device lifeline; the device's own state machine is a separate diagram, and nothing ties them, so UML has P1 too (it is the classic "sequence diagram vs state machine consistency" gap).
- P2: `break` is the nearest construct to "the robot failed, the rest of this story does not happen"; `neg` is the nearest to "this must never happen" (a forbidden scenario), which matches the user's "constraint is meta, not part of scenarios".
- A failure in UML is always drawn inside the chart where it can happen, so readability falls as branches multiply; that is the motivation for keeping failures out of the main line (see Cockburn, BPMN boundary events).

### Gaps
- Did not read the OMG UML 2.5.1 spec text on `break`/`neg` directly; definitions come from vendor docs and a spec excerpt. MSC `exc` (exception) inline expression semantics not confirmed from the standard text.

## Live Sequence Charts (Damm & Harel; Harel & Marelly "Come, Let's Play") and Behavioral Programming (Harel, Marron, Weiss)

### Takeaway
LSCs add modality: universal charts with a prechart ("when this happens…") force a main chart ("…this must follow"), hot = must, cold = may, and hot universal charts express forbidden scenarios. Play-out executes them with an explicit split: the environment makes one step, the system answers with a super-step. Behavioral Programming turns this into code: each scenario (b-thread) at each sync point says what it requests, what it waits for, and what it blocks; external events come from a queue; an `interrupt` set ends a scenario when an event occurs. In both, an event is one shared thing that many scenarios refer to; nobody "emits" it twice.

### Cited Findings
- Universal charts (solid border) restrict all runs; existential charts (dashed) are sample interactions between system and environment — [Damm & Harel](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user56/LSCs.pdf)
- A universal chart can have a prechart: if the prechart is satisfied, the system must satisfy the main chart — [Damm & Harel](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user56/LSCs.pdf); [Modal scenarios](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user56/Modal%20Scenarios.pdf)
- Hot elements are mandatory, cold elements provisional; hot/cold applies to messages, conditions, locations and instances; a hot message must eventually be sent — [Damm & Harel](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user56/LSCs.pdf)
- Universal charts with hot elements (e.g. a hot false condition) specify forbidden scenarios ("anti-scenarios") — [Harel & Marelly / LSC papers](https://www.wisdom.weizmann.ac.il/~verify/publications/2002/HM02.pdf)
- Play-out runs in phases: a step = one external event by the environment or user; a super-step = a finite (possibly empty) sequence of system events reacting to it — [Harel, Kugler, Marelly, Pnueli, smart play-out](https://cs.nyu.edu/home/people/in_memoriam/pnueli/HKMP02.pdf); [Come, Let's Play (book)](https://www.wisdom.weizmann.ac.il/~playbook/Updates/ComeLetsPlay.pdf)
- The play-engine tracks environment and system events for all objects at once and causes the events universal charts dictate; naive play-out can walk into violations, smart play-out uses model checking to find a good super-step — [HKMP02](https://cs.nyu.edu/home/people/in_memoriam/pnueli/HKMP02.pdf); [JSM03](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user56/JSM03.pdf)
- BP hot/cold bath: two b-threads request HOT×3 and COLD×3; a third b-thread interleaves with `bp.sync({waitFor:COLD, block:HOT}); bp.sync({waitFor:HOT, block:COLD});` — adding the rule changes no existing scenario — [BPjs example](https://bpjs.readthedocs.io/en/stable/example-hot-cold.html); [bppy](https://bppy.readthedocs.io/en/latest/Examples/hot_cold.html)
- External events wait in a queue; the runtime picks from it only when no internal event is selectable; a host app pushes them with `enqueueExternalEvent` and `setWaitForExternalEvents(true)`; if all b-threads end, queued events are never selected — [BPjs embedding](https://bpjs.readthedocs.io/en/latest/embed-bpjs.html); [bppy external events](https://bppy.readthedocs.io/en/0.0.7/Examples/external_events.html); [BPjs life cycle](https://bpjs.readthedocs.io/en/master/b-program-lifecycle.html)
- Interrupts: `bp.sync({waitFor:bp.Event("Cake Ready"), interrupt:bp.Event("Cake Burnt")})` — if an interrupting event is selected the b-thread ends; `bp.setInterruptHandler` runs a handler (can log and enqueue external events, cannot sync). Interrupts add no power over waitFor+check but state intent — [BPjs interrupts](https://bpjs.readthedocs.io/en/master/BPjsTutorial/interrupts.html)

Shape (BPjs):
```js
bp.registerBThread("transfer", function () {
  bp.sync({ request: Transfer(a, b) });                 // system asks
  bp.sync({ waitFor: TransferDone(a, b),                // waits for device
            interrupt: RobotFailed });                  // failure ends this story
});
bp.registerBThread("robot1", function () {              // the device model
  bp.sync({ waitFor: Transfer(ANY) });
  bp.sync({ request: TransferDone(...) });              // device produces it once
});
// environment (test, user, fault injector): bprog.enqueueExternalEvent(RobotFailed)
```

### Inferences
- P1: in BP the event is a value; the device b-thread `request`s it and the story `waitFor`s it. That is the same two mentions as Pulse (`emit` in device + waiting line), but the two mentions have different roles (produce vs. consume) and the waiting one can use an event set (`ANY`, a predicate). The duplication users dislike disappears if the story line is read as "wait for an event matching…" rather than restating its fields; or, dually, if the device's `emit` is dropped and the story line *is* the request of the device (LSC style: one chart says Robot1 sends TransferDone, the device has no separate script).
- P2: BP/LSC give three distinct tools: (a) the environment injects an event that no scenario requested (external queue, play-out "step"); (b) `interrupt` ends a running story on that event, optionally with a handler; (c) forbidden behaviour is a separate blocking/anti-scenario, not part of the stories — matching the user's view that constraints are meta and must not change what happens. Note: in BP `block` *does* change what happens (it enforces); Pulse's "check, never enforce" would correspond to LSC anti-scenarios used as monitors, not to `block`.
- The step/super-step split is a direct answer to "what the environment does by itself vs. what the system does".

### Gaps
- CACM 2012 "Behavioral Programming" page returned 403; semantics taken from BPjs/bppy docs and LSC papers. Did not read Come, Let's Play chapters on "external objects" and timing (Timed LSCs paper exists: [TimedLSCs](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user56/TimedLSCs.pdf)).

## BPMN: boundary events, interrupting/non-interrupting, error, escalation, timer, compensation, message flows

### Takeaway
BPMN keeps the happy path clean and hangs exceptions on the edge of an activity as boundary events: "while this task runs, if X arrives, go there". Interrupting events cancel the task; non-interrupting ones start a parallel branch. Waiting for another participant is a message catch event connected by a message flow from another pool — the sender is drawn once, in its own pool.

### Cited Findings
- An interrupting boundary catch event cancels the activity it is attached to; a non-interrupting one does not, and creates a token copy that follows the boundary flow — [Red Hat PAM BPMN events](https://access.redhat.com/documentation/en-us/red_hat_process_automation_manager/7.6/html/process_designer_business_process_model_and_notation_bpmn2_reference_guide/bpmn-events-con)
- Error boundary events are always interrupting; timer boundary events can be either — [Red Hat](https://access.redhat.com/documentation/en-us/red_hat_process_automation_manager/7.6/html/process_designer_business_process_model_and_notation_bpmn2_reference_guide/bpmn-events-con); [OMG issue BPMN21-236](https://issues.omg.org/issues/BPMN21-236)
- Escalation boundary: interrupting cancels the activity, non-interrupting runs the boundary flow in parallel; the spec's list of non-interrupting events is inconsistent about escalation — [UiPath Maestro](https://docs.uipath.com/maestro/automation-cloud/latest/user-guide/events-in-bpmn-modeling-perspective.md); [OMG issue](https://issues.omg.org/issues/BPMN21-236)
- A catching message event listens for a message with the defined properties — [Red Hat](https://access.redhat.com/documentation/en-us/red_hat_process_automation_manager/7.6/html/process_designer_business_process_model_and_notation_bpmn2_reference_guide/bpmn-events-con)
- Compensation boundary events attach to activities in a transaction sub-process; the transaction can end in compensation or cancel — [Red Hat](https://access.redhat.com/documentation/en-us/red_hat_process_automation_manager/7.6/html/process_designer_business_process_model_and_notation_bpmn2_reference_guide/bpmn-events-con)
- IoT-aware BPMN extensions are surveyed in [Modeling IoT-aware Business Processes (arXiv 1811.00652)](https://arxiv.org/pdf/1811.00652)

Shape (text rendering):
```
[Warehouse] task "Transfer part" --(message flow Transfer)--> pool Robot1
   boundary (message, interrupting)  RobotFailed  -> task "Recover slot"
   boundary (timer, non-interrupting) 2 min       -> task "Notify operator"
   catch message TransferDone  (message flow from pool Robot1) -> next task
```

### Inferences
- P1: BPMN avoids duplication by drawing the message once as a message flow between pools; the receiving process only has a catch event naming the message. A device pool may be a "black box" (collapsed pool) — its behaviour is not described at all, only the messages crossing its boundary. That suggests: either a device is a black box and the story line is the only place the report appears, or the device is modelled and the story only names the report.
- P2: boundary events are the clearest precedent for "a failure outside expected transitions, attached to the step it disrupts, without cluttering the main line", and the interrupting/non-interrupting distinction maps onto "this story stops" vs. "something else starts alongside". Compensation gives a vocabulary for undoing already-done work after a failure.

### Gaps
- Did not read the OMG BPMN 2.0.2 spec text directly; vendor docs used. Black-box pools are from general BPMN knowledge, not verified in a source here.

## Use cases: Cockburn's main success scenario and extensions

### Takeaway
Write the main success scenario (3–9 steps) first; then brainstorm every extension condition per step; then write handling. Extensions are numbered by the step they branch from (e.g. `3a`), state the condition as something *detected*, and end by rejoining, by another success exit, or by failure — where the minimal guarantees still hold.

### Cited Findings
- Precision levels: main success scenario, then extension conditions, then extension handling — [Cockburn reading (Duke)](https://courses.cs.duke.edu/compsci308/spring23/readings/cockburn_use_cases.pdf)
- 3 to 9 steps in the MSS — [Duke reading](https://courses.cs.duke.edu/compsci308/spring23/readings/cockburn_use_cases.pdf)
- Brainstorm and exhaustively list extension conditions; nearly every step can fail — [Duke](https://courses.cs.duke.edu/compsci308/spring23/readings/cockburn_use_cases.pdf); [UW CSE403 slides](https://courses.cs.washington.edu/courses/cse403/13au/lectures/04-usecases.ppt.pdf)
- Guideline: the condition says what was detected; rollup failures; extract complex extension flows into sub use cases, merge trivial ones — [Cockburn book draft](https://kurzy.kpi.fei.tuke.sk/zsi/resources/CockburnBookDraft.pdf); [Pearson sample](https://ptgmedia.pearsoncmg.com/images/9780201702255/samplepages/0201702258.pdf)
- Template: each extension is listed by the step it alters with a condition and action/sub use case; it ends back in the MSS, at a separate success exit, or in failure — [Cockburn template (Otago)](https://www.cs.otago.ac.nz/coursework/cosc461/uctempla.htm)
- On unrecoverable failure the use case still delivers the minimal guarantees, not the success guarantees — [Duke](https://courses.cs.duke.edu/compsci308/spring23/readings/cockburn_use_cases.pdf)

Shape:
```
Main success scenario
 3. Warehouse tells Robot1 to transfer the part.
 4. Robot1 reports the transfer done.
Extensions
 4a. Robot1 reports the part released unexpectedly:
     4a1. Warehouse marks the slot unknown and alarms the operator. Use case fails.
 *a. At any time, an operator moves a part by hand: ...
```

### Inferences
- P2: Cockburn's `*a` ("at any time") extensions are exactly "failures outside expected transitions"; `3a` extensions attach to a step, like BPMN boundary events. The guideline "condition = what the system detected" fits Pulse's "devices speak of places, not identity": the extension starts from what a device or person reports, not from the hidden truth.
- P1: use cases have only one place for the report (the step), because the actor is not modelled.

### Gaps
- Could not extract text from the Bentley template PDF; exact Cockburn guideline numbers beyond Guideline 11 not verified.

## ASAM OpenSCENARIO 1.x (XML) and 2.x (DSL): storyboard, story, act, maneuver, event, triggers

### Takeaway
OpenSCENARIO 1.x is the closest structural relative of Pulse stories: Storyboard → Story → Act → ManeuverGroup (actors) → Maneuver → Event → Action, each started/stopped by triggers (OR of AND condition groups, with edges and delays) on entity state, simulation time, other storyboard elements' states, or user-defined/external values. 2.x replaces triggers with `serial`/`parallel`/`one_of`, `wait <condition>`, `until`, and `on <event>`. Other actors' behaviour is scripted in the same storyboard; failures are injected as actions/events triggered by conditions.

### Cited Findings
- Storyboard holds Init, StartTrigger, StopTrigger and nests Story/Act/Maneuver/Event/Action; an Act's start trigger gates its ManeuverGroups; an Act without one starts when the Storyboard runs; an Event without a start trigger inherits its Act's — [OSC 1.3 storyboard execution](https://openscenario.asam.net/ASAM_OpenSCENARIO_XML/v1.3.0/08_runtime_scenario/08_04_storyboard_element_execution.html); [OSC 1.3 Act](https://openscenario.asam.net/ASAM_OpenSCENARIO_XML/v1.3.0/10_scenario_creation/10_05_act.html)
- Event priority `overwrite` stops other running events in the same maneuver; `skip` does not start if something is active — [OSC 1.3 execution](https://openscenario.asam.net/ASAM_OpenSCENARIO_XML/v1.3.0/08_runtime_scenario/08_04_storyboard_element_execution.html)
- Conditions are ByEntityCondition (entity states, relative to others or road) or ByValueCondition (scenario states, times, signals, and external conditions visible only to the user implementation); class index includes StoryboardElementStateCondition, UserDefinedValueCondition, ParameterCondition, SimulationTimeCondition — [OSC 1.3 conditions & triggers](https://openscenario.asam.net/ASAM_OpenSCENARIO_XML/v1.3.0/07_components_scenario/07_06_conditions_triggers.html)
- Edges `rising`/`falling`/`risingOrFalling`/`none`; delay evaluates the condition at td−Δt; AND within group, OR across groups; a trigger with no groups is always false — [same](https://openscenario.asam.net/ASAM_OpenSCENARIO_XML/v1.3.0/07_components_scenario/07_06_conditions_triggers.html)
- A storyboard without a stop trigger never stops; openPASS requires one — [openPASS docs](https://eclipse.dev/openpass/content/html/user_guide/configs/scenario.html)
- 2.0 composition operators `serial`, `parallel` (and `one_of`) — [OSC DSL 2.0 semantics](https://openscenario.asam.net/ASAM_OpenSCENARIO_DSL/v2.0.0/language-reference/Semantics.html); `one_of` described by CARLA as "at least one of a set of scenarios must hold" (not ASAM wording) — [scenario_execution](https://intellabs.github.io/scenario_execution/openscenario2.html)
- 1.x→2.0 mapping: each trigger becomes a boolean expression used by `on`, `wait` or `until`. Snippets — [OSC 2.0 migration: triggers](https://www.asam.net/static_downloads/public/asam-openscenario/2.0.0/migration/mg_conditions.html):
```
serial:
    wait car.object_distance(ego, direction: longitudinal, mode: bounding_box) < 10 m
    car.drive() with:
        speed(0kph, at:end)

on car1.object_distance(ego, direction: longitudinal, mode: bounding_box) < 10 m:
    call log_info("Too near.")          # only instant actions in an on-handler

car_2.drive() until (@maneuver_group_1.end)   # wait on another element's end
wait external_value() > 4.0                    # external value, declared `external cpp(...)`
```
- An ASAM issue proposed an `actor.wait()` action for strict composition (open as of 2022) — [ASAM issue 356](https://code.asam.net/simulation/openscenario/2.x/-/issues/356)

### Inferences
- Vocabulary clash: OpenSCENARIO's "story"/"storyboard" are containers of acts for actors; a Pulse story is closer to an OSC Act or a 2.0 `serial` block. Worth noting in docs if Pulse keeps the word.
- P1: OSC never has a device "emit"; the scenario waits on *observable state* (`wait <condition>`, `@element.end`). The world (vehicles, signals) is in the simulator; the scenario only states conditions on it. This suggests the story line could wait on the device's action ending (`@Robot1.Transfer.end`) or on a state, rather than restating the message.
- P2: failures/other actors are just more Acts/Events in the storyboard, started by a trigger (time, distance, another element's end, an external value). `until` and `overwrite` priority are the interruption tools. The separation is: ego = system under test (driven by the stack), other actors = scripted environment. That matches Pulse's modules vs. world split; a failure is a scripted environment act triggered by a condition, kept in its own story.

### Gaps
- Did not verify `one_of` in the ASAM 2.x text, nor how 2.x expresses "fault/malfunction" of an actor (no dedicated failure construct found).

## BDD/Gherkin, SysML v2, Event-B/TLA+, industrial virtual commissioning

### Takeaway
Gherkin and SysML v2 were not sourced in this pass. Formal methods validate scenarios as traces replayed against a model (ProB, TLA+ trace validation) — the scenario is a constraint on runs, not behaviour. Virtual commissioning injects faults into the plant/device model at runtime and checks that PLC error handling reacts, typically derived from timing sequence diagrams plus failure mode analysis; expected reaction is per fault class.

### Cited Findings
- ProB replays traces matching operation names, parameters and values, and relaxes constraints when exact replay fails; interactive trace replay added in ProB 1.15.0 (2025) for repairing traces after model changes — [Trace refinement paper](https://arxiv.org/pdf/2207.14043); [ProB docs](https://prob.hhu.de/w/); [Leuschel slides TLA+ conf 2024](https://conf.tlapl.us/2024-fm/slides-leuschel.pdf)
- TLA+ trace validation: does a recorded implementation trace correspond to a behaviour the spec allows; reduced to model checking with the trace as a constraint — [Merz slides 2025](https://www.uni-muenster.de/IFIP-WG22/Web/meeting/Aachen25/merz-slides.pdf)
- Virtual commissioning fault injection: automatic test case generation that simulates device defects at runtime to check behaviour in erroneous situations — [TUM (mediatum)](https://mediatum.ub.tum.de/node?id=1169807); test cases from timing sequence diagrams combined with failure mode analysis, checking error-handling routines — [IFAC 2014](https://skoge.folk.ntnu.no/prost/proceedings/ifac2014/media/files/1238.pdf)
- VC can test incidents like cable breaks or sensor failures; even an inductive sensor can behave differently than its error-free model; safe-state reaction is determined by fault class, not specified per fault — [Production Engineering 2022](https://link.springer.com/10.1007/s11740-022-01160-9)
- Fraunhofer FERAL does systematic fault injection at communication-protocol level — [Fraunhofer](https://publica.fraunhofer.de/signposting/describedby/56d42e5f-fc1d-4dea-9422-b2daa7db6ff8); Siemens PLCSIM Advanced frames "How does my automation code react in case of failure?" — [Siemens webinar](https://assets.new.siemens.com/siemens/assets/api/uuid:fc0c3abf-2c04-42c5-bda9-d8e44ef7f2b9/siemens-simulation-with-plcsim-webinar-11june2020.pdf)

### Inferences
- P2: industrial practice separates (a) the device/plant model, (b) a fault catalogue (failure modes per device: cable break, stuck sensor, dropped part) and (c) the expected reaction per fault class. That suggests Pulse failures as named device failure modes injected by a scenario line ("at t, Robot1 fails: PartDropped"), with the system's reaction written in stories that start on what the device then reports — not new transitions inside the happy path. "Per fault class" fits PackML-like states (Aborted/Held/Stopped) as the target of many failures.
- Trace validation suggests a role for "expected" scenarios: a scenario can be a trace the design must allow, checked rather than enforced — consistent with the user's "constraint is meta".

### Gaps
- No sources fetched for Gherkin/Cucumber (Given/When/Then, Background, Scenario Outline, Rule) or SysML v2 (interactions, `event occurrence`, `succession`, `accept`/`send` actions, use cases with `include`). From general knowledge (unverified here): Gherkin puts environment events in `When` and has no notion of waiting or devices; SysML v2 action language has `send … to …` and `accept …` and models a device's behaviour separately from the use case.
- Could not find a step-by-step published PLC sensor-failure test scenario.

## Split between environment/devices and system under design; waiting without duplication (cross-cutting)

### Takeaway
Four patterns recur: (1) **one event, two roles** — produced in one place, waited for elsewhere by name/pattern (BP request/waitFor, BPMN message flow + catch event); (2) **black-box environment** — the device is not modelled, the scenario line itself is the device's report (use cases, BPMN collapsed pool, LSC environment step); (3) **wait on observable state or completion** — not on a restated message (OSC `wait cond`, `@element.end`); (4) **failures as injected environment events plus interrupt/boundary handling**, with forbidden behaviour as separate monitors (BP external queue + `interrupt`, LSC anti-scenarios, BPMN interrupting boundary, Cockburn `*a`, VC fault injection).

### Cited Findings
- Play-out's step (environment) / super-step (system) split — [HKMP02](https://cs.nyu.edu/home/people/in_memoriam/pnueli/HKMP02.pdf)
- BP external event queue lower priority than internal events — [BPjs embedding](https://bpjs.readthedocs.io/en/latest/embed-bpjs.html)
- BPjs interrupt ends a scenario on a selected event — [BPjs interrupts](https://bpjs.readthedocs.io/en/master/BPjsTutorial/interrupts.html)
- OSC ByValueCondition includes external conditions only the user implementation sees — [OSC 1.3](https://openscenario.asam.net/ASAM_OpenSCENARIO_XML/v1.3.0/07_components_scenario/07_06_conditions_triggers.html)
- BPMN interrupting vs non-interrupting boundary events — [Red Hat](https://access.redhat.com/documentation/en-us/red_hat_process_automation_manager/7.6/html/process_designer_business_process_model_and_notation_bpmn2_reference_guide/bpmn-events-con)

### Inferences (options for Pulse, not decisions)
- P1 option A (BPMN/OSC style): the device declares the timed action and what it reports when done; the story line waits by name/pattern (`await Robot1.TransferDone`) without restating fields; or waits on the action's end.
- P1 option B (LSC/use-case style): drop `emit` from devices; the story line `Robot1 -> TransferDone -> Warehouse` is the only statement and the device only contributes timing/modes. This is what the user's remark "only furniture model uses emits and it duplicates messages anyway" points to.
- P2: a failure is an injected world event (`Robot1 fails PartDropped at 12:03`, or a person moving a part), written in its own story; stories that are running when it happens are interrupted (BPMN interrupting boundary / BP `interrupt` / Cockburn extension at a step), and recovery is a story that starts on what the devices then report. Forbidden outcomes stay as checked constraints (LSC anti-scenario as monitor), never as blocking — note BP's `block` enforces and would contradict "the simulation checks constraints and never enforces them".

### Gaps
- No source compares these languages head-to-head on the "event stated twice" problem; the P1 analysis is inference.
