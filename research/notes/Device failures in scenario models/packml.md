# PackML (ISA-TR88.00.02), ISA-88 phase states and SFC practice: how machine failures and abnormal states are described

Scope note: the TR88 documents themselves are sold by ISA and were not readable. The most authoritative free text I reached is the OPC UA PackML companion spec (OPC 30050), which models the "PackML state model Version 2015". Vendor material (Beckhoff, SEW, Schneider) and trade press fill in the rest. The ANSI ISA-88 preview and an ISA-88 blog (etechgroup) refused the fetch (403).

## 1. The full PackML state model: states, acting vs wait, commands, and where Stop and Abort apply

### Takeaway
PackML has 17 states in three nested layers. The outer layer is Aborting, Aborted and Clearing. Inside it is a "Cleared" area: Stopping and Stopped, plus the running group. The innermost group runs Resetting → Idle → Starting → Execute, with the Hold, Suspend and Complete loops. **Abort works from every state except Aborting and Aborted. Stop works from every state inside Cleared except Stopping and Stopped.** Each state is either *acting* (it does something, then ends itself with "State Complete") or *wait* (it stays until a command comes). The model takes failures in through these two super-state exits. It does not add a transition for each failure.

### Cited Findings
- **Nesting as OPC UA models it** — [OPC 30050 full spec](https://reference.opcfoundation.org/specs/OPC-30050/full):
  - `PackMLBaseStateMachineType` holds Aborting, Aborted and Cleared. Its transitions are ClearedToAborting (cause: **Abort**), AbortingToAborted (state complete) and AbortedToCleared (cause: **Clear**).
  - Inside Cleared, `PackMLMachineStateMachineType` holds Stopped, Stopping, Clearing and Running. Its transitions are StoppedToRunning (**Reset**), RunningToStopping (**Stop**), StoppingToStopped and ClearingToStopped.
  - Inside Running, `PackMLExecuteStateMachineType` holds Resetting, Idle, Starting, Execute, Suspending, Suspended, Unsuspending, Holding, Held, Unholding, Completing and Complete. Its transitions include IdleToStarting (**Start**), ExecuteToSuspending (**Suspend**), SuspendedToUnsuspending (**Unsuspend**), ExecuteToHolding (**Hold**), HeldToUnholding (**Unhold**), ExecuteToCompleting (**ToComplete**) and CompleteToResetting (**Reset**).
  - The structure itself carries the Abort and Stop rule. Abort leaves the whole "Cleared" super-state, so it applies from any state in it. Stop leaves the whole "Running" super-state.
- The OPC spec also marks some Hold transitions as *extensions beyond ISA-TR88*: Hold from Starting, Suspending, Suspended, Unsuspending and Unholding. Its overview page says "the dashed lines for the Hold transitions are optional extensions of the state model." So *which states Hold is reachable from* differs between TR88 and OPC 30050 — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full), [OPC 30050 §6.3.5](https://reference.opcfoundation.org/specs/OPC-30050/6.3.5).
- **State definitions and numeric values** (OPC 30050) — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full):

  | State | Value | Definition |
  |---|---|---|
  | Clearing | 1 | Clears the faults present in Aborted |
  | Stopped | 2 | "powered and stationary after completing the STOPPING state" |
  | Starting | 3 | Finishes setup before Execute |
  | Idle | 4 | Error-free, waiting to start |
  | Suspended | 5 | Paused, waiting for external conditions to clear |
  | Execute | 6 | Doing the selected mode's activity |
  | Stopping | 7 | Brings the machine to a controlled stop |
  | Aborting | 8 | Rapid safe stop; can be entered at any time, or on a fault |
  | Aborted | 9 | Keeps the status relevant to the Abort condition |
  | Holding | 10 | Pausing because of internal conditions |
  | Held | 11 | Paused, waiting for internal conditions to clear |
  | Unholding | 12 | Resuming after the internal conditions clear |
  | Suspending | 13 | Pausing because of external conditions (blocked or starved) |
  | Unsuspending | 14 | Resuming after the external conditions clear |
  | Resetting | 15 | Clears errors and stop causes, then goes to Idle |
  | Completing | 16 | Shuts down after the mode's target is reached |
  | Complete | 17 | The mode's process has reached its defined end |
  | Running / Cleared | 18 / 19 | OPC-only grouping states (super-states), not TR88 states |

- **Acting vs wait** — [Beckhoff SPT training](https://beckhoff-usa-community.github.io/SPT-Libraries/SPT%20Training/PackMLModeAndStates.html):
  - Wait states: Stopped, Idle, Suspended, Aborted, Held, Complete. They need a command (from the operator or the machine's logic) to leave.
  - Acting states: Clearing, Starting, Execute, Stopping, Aborting, Holding, Unholding, Suspending, Unsuspending, Resetting, Completing. They end themselves with a **StateComplete** that the machine issues internally when its logic finishes.
  - Execute is the exception among the acting states. It does not use StateComplete: a Complete command moves it to Completing (for example, "after a part count is reached or when the operator ends a batch").
- **Initial state:** "The initial state for the system is Aborted." The alternative is Cleared, starting in Stopped — [OPC 30050 §6.3.5](https://reference.opcfoundation.org/specs/OPC-30050/6.3.5). Beckhoff says a machine powers on into Aborting, then Aborted. Clear leads to Stopped, Reset to Idle and Start to Execute — [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
- **Abort from any state; Stop from any state except during Abort.** "When the Abort command is given the state machine will move from its current state to the Abort state." Stop "can be issued at any time except during Abort" — [Beckhoff SPT training](https://beckhoff-usa-community.github.io/SPT-Libraries/SPT%20Training/PackMLModeAndStates.html).
- **Minimum states:** every mode must support Aborted, Stopped, Idle and Execute — [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html). The 2022 edition added "a minimum set of PackTags [and] a minimum set of states" — [Control Engineering, updated PackML standard](https://www.controleng.com/updated-packml-standard-released/) (seen in search results; the page was not fetched).
- **OPC UA commands are methods:** Abort, Clear, Stop, Reset, ToComplete, Start, Unhold, Suspend, Hold, Unsuspend, SetUnitMode, SetProduct, SetMachSpeed, RemoteCommand, SetInterlock and SetParameter — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).

### Inferences
- The classic TR88 diagram reads the same way. A large box around everything except Aborting, Aborted and Clearing carries the Abort arrow. An inner box around everything except Stopping, Stopped, Clearing, Aborting and Aborted carries the Stop arrow. I could only confirm this from the OPC nesting and the Beckhoff text, not from the TR88 figure itself.
- For Pulse, the key idea is that failures enter through **super-state exits** ("from any state in this group"), not through a transition per state. Leaving a failure always takes a *command* (Clear, Reset), never just time passing. Aborted is a *wait* state: someone must decide to clear it.

### Gaps
- I could not read the TR88 figure itself, so I could not verify edge cases. One: whether Stop applies from Clearing (in OPC, Clearing sits inside MachineState next to Stopped, which suggests yes). Two: whether Abort applies from Stopped (Beckhoff's "any state" suggests yes).

## 2. Hold vs Suspend vs Stop vs Abort: who triggers each, with examples

### Takeaway
The standard's wording is: Hold = an **internal** machine condition, Suspend = an **external** condition (upstream starved or downstream blocked), Stop = a **controlled, requested** stop, Abort = a **rapid safe stop on a fault or E-stop**. Sources disagree on *who* triggers Hold and Suspend. One reading says the operator triggers Hold and the machine logic triggers Suspend. The OPC spec says an operator, a supervisory system or the machine's own sensors can trigger either.

### Cited Findings
- OPC 30050 defines Holding as pausing "due to internal conditions" and Suspending as pausing "due to external conditions (blocked or starved)" — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- Suspend is used when outside conditions call for a pause, "such as faults to upstream or downstream equipment". A supervisory system or the machine's own sensors can make that decision. EquipmentBlocked: "processing is suspended because downstream equipment is unable to receive material". EquipmentStarved: "…because upstream equipment is unable to send material" — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- Beckhoff's training reading:
  - Suspend: "used when the machine stops itself based on the defined conditions" (example: material end). The machine returns to Execute on an operator command or by its own logic.
  - Hold: the operator, for operator reasons (stepping away, fixing an issue before it escalates). Only the operator's Unhold leaves Held.
  - Source: [Beckhoff SPT training](https://beckhoff-usa-community.github.io/SPT-Libraries/SPT%20Training/PackMLModeAndStates.html).
- Beckhoff's overview reading:
  - Hold and Stop come from the operator, and the code gives Abort (a fault, an E-stop). Suspend is for an upstream or downstream dependency that is not met.
  - "Abort and Stop mean different things to the line controller": after an Abort, the line controller may need to abort machines upstream and downstream; after a Stop, it may only put them into Stop or Suspend.
  - A requested stop must be told apart from an error or unrequested stop.
  - Source: [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
- Practical examples from Beckhoff:
  - Held, for a labeller that runs out of material and can restart without resetting.
  - Suspend, for a low-power state the machine enters and leaves without operator input.
  - Hold "only if an operator must refill or replace something".
  - Source: [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
- **Fault propagation inside a machine:**
  - "When a fault occurs the equipment module will handle the fault according to how it is programmed to do so". Typically it commands *itself* into Aborted, and the Machine Module detects this and responds. Other modules may need to Suspend or fault because of dependencies — [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
  - A machine can therefore send itself a command (Abort, Suspend). Commands are not only external.
- **Versions:** an ISA front-matter description lists among the changes "improved definition of the SUSPENDING and HOLDING states, the concept of allowable transition states between modes, the renaming of Producing Mode to Production Mode, the addition of Blocked and Starved PackTags, stop reasons, and warnings" — [ISA TR88.00.02 TOC (search snippet)](https://www.isa.org/getmedia/d185b772-9266-43a4-8f43-31b623c6eb23/tr_880002_toc.pdf).
  - The search summary attributed this to the 2022 revision. The PDF returned 404 when fetched, so I could not confirm whether it describes the 2015 or the 2022 changes. **Unconfirmed.**

### Inferences
- In PackML the difference between the four is not "how bad". It is **whose problem it is and what the line must do next**:
  - Hold: my problem; I resume myself once it is fixed, keeping my place.
  - Suspend: a neighbour's problem; I resume on my own when it goes away.
  - Stop: a deliberate end; reset needed.
  - Abort: an unexpected fault; neighbours may need to abort too; Clear, then Reset.
- This maps onto Pulse's question: a failure outside the expected transitions is an **Abort-class event**. The "why" travels separately, as a StopReason (see §4).

### Gaps
- I did not reach TR88's normative wording on who may issue Hold. The two Beckhoff pages disagree with each other in emphasis.

## 3. Unit/control modes (Production, Maintenance, Manual) and how modes relate to states

### Takeaway
A mode is **a subset of the same state model**: which states and commands are enabled. It is not a different state machine. Modes change only in certain wait states.

### Cited Findings
- A unit control mode is "an ordered subset of states and commands that determines the strategy carried out by the Unit process." Examples: Producing, Maintenance, Manual, Clean, Calibration. In producing mode there is a SUSPENDED state, which is not available in maintenance mode; COMPLETE is not available in maintenance mode either — [OPC 30050 §4.2](https://reference.opcfoundation.org/specs/OPC-30050/4.2).
- The enumeration is Invalid = 0, Produce = 1 ("routine production"), Maintenance = 2 ("the ability to run a machine independent of other machine in a production line"), Manual = 3 (direct control of individual machine elements). Vendor modes start at 4 — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- Up to 32 modes; 0–3 are protected; 4–31 are custom (Clean in Place, Run Out, Semi-Auto, Dry Cycle, Homing, Pre-Heat, Test…). Each mode configures its disabled states and the states in which a mode change is allowed. "When changing modes, both modes (from and to) must have the state enabled." Mode changes happen in wait states such as Idle or Stopped — [Beckhoff SPT training](https://beckhoff-usa-community.github.io/SPT-Libraries/SPT%20Training/PackMLModeAndStates.html).
- Beckhoff lists Stopped, Aborted, Completed and Held as mode-change states, but then says "only Aborted and Stopped allow for a mode change". The page contradicts itself — [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
- The 2022 edition (per the ISA front matter) renamed Producing → Production and added "allowable transition states between modes" — [ISA TR88 TOC snippet](https://www.isa.org/getmedia/d185b772-9266-43a4-8f43-31b623c6eb23/tr_880002_toc.pdf) (unconfirmed, see §2).

### Inferences
- PackML's "mode" (who is in control and to what end) and "state" (where the machine is in its cycle) are two separate axes. Pulse's current `mode` keyword is closer to PackML's *state*. Borrowing PackML would mean naming these two ideas differently.

### Gaps
- No primary text on what exactly differs in Manual mode.

## 4. How alarms and faults are reported (PackTags) and how a machine tells the line or MES why it stopped

### Takeaway
PackTags fall into three groups:
- **Command**: what the line or MES asks for.
- **Status**: what the machine is doing (current state and mode, Blocked/Starved, counts, speed).
- **Admin**: data for analysis (alarms, warnings, **StopReason**, time per state per mode, defect counts).

The "why" is a separate record. **StopReason = the first event captured during an abort, held, suspended or stop event.** It carries an ID, a value, a message, a category and timestamps.

### Cited Findings
- `PackMLAlarmDataType` fields: ID (Int32, a unique number for each alarm, stop or warning type), Value (Int32, a message number tied to the ID), Message (String), Category (Int32, user-defined, e.g. "electrical, mechanical, process limit"), DateTime, AckDateTime, and Trigger (Boolean, true while the alarm is active) — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- "The stop reason is the first event captured during an abort, held, suspended or stop event." It is a single structure; it changed from an array in OPC v1.00 to match TR88. Warning is an "Array of warning information Events". Alarm is an array of alarm events — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- Status tags in OPC 30050: UnitModeRequested, UnitModeChangeInProcess, StateRequested, StateChangeInProcess, UnitModeCurrent, Parameter, RemoteParameter, Product, MaterialInterlock, ProdProcessedCount, ProdDefectiveCount, ProdConsumedCount, CurMachSpeed, EquipmentBlocked, EquipmentStarved, ModeCurrentTime and StateCurrentTime (seconds in each state for each mode) — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- OPC UA *Events* are preferred for alarms but carry overhead, so the event-based definition is deferred, and alarms go through tags for now — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- TR88 itself names the tags with prefixes: Command.*, Status.*, Admin.* (e.g. Admin.StopReason, Admin.Alarm, Admin.Warning).
  - Beckhoff's function block handles "the entry, acknowledgement and deletion of Alarms, Warnings and StopReasons of the Admin-PackTags" — [Beckhoff TC3 PackML v2](https://infosys.beckhoff.com/content/1033/tcplclib_tc3_packml_v2/6298477963.html).
  - Clearing a StopReason sets Trigger to FALSE, but the entry stays in the array until the next one pushes it out — [Beckhoff TC3 PackML v3](https://infosys.beckhoff.com/content/1033/tcplclib_tc3_packml_v3/16003809931.html).
  - Schneider shows Admin.StopReason in a visualization frame — [Schneider Machine Expert](https://product-help.schneider-electric.com/Machine%20Expert/V1.1/en/PackMLli/PackMLli/PackMLLb_VisFrames/PackMLLb_VisFrames-12.htm).
  - Schneider's library follows TR88.00.02-2022 names — [Schneider General Information](https://product-help.schneider-electric.com/Machine%20Expert/V2.2/en/PackMLli/PackMLli/D-SE-0077928.html).
- Mandatory core (practitioner claim): "5 mandatory control tags… 4 mandatory status… 3 mandatory administration tags" — [Packaging World, In defense of PackML](https://www.packworld.com/machinery/controls-automation/news/13343172/in-defense-of-packml) (search snippet; not fetched).
- PackTags exist for machine-to-machine talk (the example is a filler telling a capper), for OEE and for MES — [Wikipedia: PackML](https://en.wikipedia.org/wiki/PackML) (orientation only).

### Inferences
- PackML keeps **state** (where the machine is) apart from **reason** (an ID/category/message record, first-out). A line reacts to the state; the reason is for people and for analysis. A model can then say "robot → Aborted, StopReason = gripper released part unexpectedly" without a transition for every cause.
- "First out" matters: one fault cascades into many alarms, and StopReason keeps only the *first*, the root cause.

### Gaps
- I could not verify the exact TR88 PackTag names (`Command.CntrlCmd`, `Status.StateCurrent`, `Admin.StopReason.ID`) from a primary source; OPC 30050 uses different names. Nor could I verify a field-by-field difference between 2015 and 2022.

## 5. Unanticipated faults: the generic "abort from any state" pattern, and recovery (Clear, Reset)

### Takeaway
Yes. Abort is exactly that pattern: any fault, anticipated or not, at any moment, goes to Aborting → Aborted. Recovery has two explicit steps:
- **Clear** (Aborted → Clearing → Stopped): faults are removed, normally after acknowledgement or an operator fix.
- **Reset** (Stopped → Resetting → Idle): the machine is made ready again.

Then Start. Hold and Unhold are the "recover without losing your place" path for faults that are known in advance.

### Cited Findings
- Aborting is a rapid safe stop that can be entered at any time or on a fault; Aborted keeps the status of the Abort condition; Clearing "clears faults present in Aborted"; Resetting clears errors and stop causes, then goes to Idle — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- An equipment module that faults commands itself into Aborted, and the parent machine module notices and responds — [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
- The power-on sequence goes through Aborted as well (a machine boots "faulted until proven clear") — [OPC 30050 §6.3.5](https://reference.opcfoundation.org/specs/OPC-30050/6.3.5); [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
- SFC/PLCopen practice: a PLCopen mapping of the OMAC diagram to SFC describes *centralized* error handling (every error goes to one error step) and *decentralized* handling (each step has its own error loop). "All states can also be left via the Stop loops… or the Abort loop (in case of an error)" — [PLCopen mapping of OMAC state diagram (search snippet; PDF returned 404)](https://www.plcopen.org/sites/default/files/downloads/mapping_of_omac_state_diagram_v8.pdf).

### Inferences
- The pattern to borrow: an **implicit, always-available exit** to a fault state, with the reason as data, and recovery as explicit commands that take a decision (by an operator or a supervisor). This keeps "failure outside expected transitions" from cluttering the declared transitions.
- What PackML does *not* say: the physical state after an abort (is the part still in the gripper? is the slot damaged?). It records only the machine's control state and the reason. The world state after a failure is left to the people. A Pulse model would have to say that itself.

### Gaps
- No source says how PackML handles *partial* or *degraded* operation (one station of a machine failed), except custom modes or vendor practice.

## 6. ISA-88 (procedural control, exception handling, phase states) and IEC 61131-3 SFC, compared with PackML

### Takeaway
PackML's state model comes from ISA-88's procedural-element state model, but the two differ:
- ISA-88 has Pause/Paused/Resume (short stops) and Hold/Held/Restart (long stops). It has **no Suspend** (external starved or blocked) and no Clearing; Reset goes straight from Aborted/Stopped/Complete to Idle.
- PackML added Suspend for line-coupled machines and split recovery into Clear and Reset.

ISA-88 calls its state model an *example*. "Exception handling" in ISA-88 is a broad category of control functions (interlocks, synchronization, monitoring, arbitration) whose responses propagate up the procedural hierarchy. IEC 61131-3 SFC has no built-in exception concept: practitioners use Stop/Abort loops, central or per-step error steps, a parallel E-stop monitor branch, and step watchdog timers.

### Cited Findings
- **ISA-88 procedural states** — [PACFramework (pupenasan), ISA-88 procedures](https://pupenasan.github.io/PACFramework/proc/README_EN.html):
  - States and their exits:
    - IDLE: START leaves it.
    - RUNNING, then COMPLETE: RESET returns to IDLE. COMPLETING is "a state not originally defined in ISA-88".
    - PAUSING/PAUSED: RESUME.
    - HOLDING/HELD: RESTART, through RESTARTING.
    - STOPPING/STOPPED: RESET.
    - ABORTING/ABORTED: RESET.
  - Commands valid from:
    - HOLD: from RUNNING, PAUSING, PAUSED or RESTARTING.
    - STOP: from RUNNING, PAUSING, PAUSED, HOLDING, HELD or RESTARTING.
    - ABORT: from any state except IDLE, COMPLETE, ABORTING and ABORTED.
    - RESET: to IDLE from COMPLETE, STOPPED or ABORTED.
  - The page says "the state machine for procedures can be defined arbitrarily". The 2010 edition gave two example state machines.
  - It calls the standard's use of STOP "ambiguous". The framework uses Stop for abnormal stops only.
  - Examples: Pause for a short material shortage; Abort for a valve limit switch failure; Hold for long stops.
- ISA-88 state categories: quiescent (Held, Paused), final (Aborted, Stopped, Complete), initial (Idle), transient (Starting, Restarting, Running, Aborting, Holding, Pausing). Aborted, like Complete and Stopped, needs a RESET. HOLD is valid from any state in the run group — [etechgroup, Understanding S88 states (search snippet; page 403)](https://etechgroup.com/blog/general/part-3-of-3-understanding-s88-states).
- Division of responsibility in batch: the batch engine is "the master of what to do (Commands)", and the PLC is "the master of its own condition (State)". When a step is aborted, "the parent batch is not aborted, and later steps still run". The batch record shows Aborted as that step's terminal state — [Sepasoft batch command life cycle](https://docs.sepasoft.com/articles/user-manual/batch-command-life-cycle/).
- Rockwell PhaseManager writes one routine for each acting state (Stopping, Starting, Running, Holding, Aborting, Restarting) — [Rockwell FactoryTalk Batch, phase logic](https://www.rockwellautomation.com/en-us/docs/factorytalk-batch/17-00/factorytalk-batch-online-help-ditamap/-phm-/benefits-of-using--phm--and-cip-instead-of-opc/improved-implementation-of-phase-logic-routines.html) (search snippet).
- ISA-88 exception handling:
  - An exception is "an event that occurs outside of the normal or desired behavior". The response "propagates up the control activity model". Conditions should be sorted by type and priority. The category covers interlocks, unit-to-unit synchronization, continuous monitoring and arbitration — [Yokogawa white paper on modular procedural automation](https://www.yokogawa.com/us/library/resources/white-papers/yokogawas-modular-procedural-automation-is-a-knowledge-preservation-tool-for-the-process-industries) (search snippet).
  - ISA-88.01 introduces "Allocation and Arbitration, Modes and States, and Exception Handling" as general concepts — [ANSI preview (search snippet; 403 on fetch)](https://webstore.ansi.org/preview-pages/ISA/preview_ANSI+ISA+S88.01-1995.pdf).
- **SFC practice:**
  - A parallel branch holds an E-STOP monitor step. Rockwell's SFP (pause) and SFR (reset) instructions are used. The hardwired safety circuit is *monitored* by the PLC, not controlled by it — [Industrial Monitor Direct (third-party blog)](https://industrialmonitordirect.com/blogs/knowledgebase/handling-e-stops-in-rslogix-5000-sfc-programs-best-practices).
  - Step-range clear (SCLR) is used for E-stop and mode-change resets, CSTP deactivates one step, and per-step watchdog timers raise an alarm when a step overruns — [FPWIN guide (third-party)](https://industrialmonitordirect.com/blogs/knowledgebase/programming-sfc-in-panasonic-fpwin-step-ladder-guide).
  - E-stop itself belongs to ISO 13850 / ISO 13849-1 / IEC 62061, not to IEC 61131-3 (same source). These are secondary sources.

### Inferences
- Lineage: ISA-88 (batch, recipes) → TR88.00.02 / PackML (discrete machines on a line). PackML added Suspend *because* machines on a line starve and block each other, and Clearing *because* a fault must be cleared before a stop can be reset.
- A **step watchdog** (a step overruns → alarm) is the SFC counterpart of Pulse's "a story is stuck when the expected message never comes". A timeout is how a controller learns of an unexpected failure.
- ISA-88 treats exception handling as **a kind of control logic placed at a level of the hierarchy**, not as a state. This fits the designer's point that a failure is outside the expected transitions while recovery is still designed behaviour.

### Gaps
- I could not read the ISA-88.01 normative state transition matrix or the Part 5 (TR88.00.02 origin) text; the ISA-88 claims rest on secondary sources.

## 7. Criticisms and limitations, and how PackML is implemented in practice

### Takeaway
The main complaint is "too many states, too many tags" for simple machines. The counter-argument is that only a small core is mandatory, and practitioners warn that *removing* Stop vs Abort breaks line coordination. Implementations are vendor templates (the P&G/Rockwell implementation guide, Siemens, Beckhoff, Schneider, Bosch, Mitsubishi), the OPC UA companion spec, and even ROS and MATLAB Stateflow versions.

### Cited Findings
- On state count, Beckhoff writes:
  - "too many states" is a common objection, and "more states are not necessary, but fewer states is problematic".
  - Before 2022, Idle/Execute without Completed was problematic because Execute auto-completed and nothing clearly signalled that a cycle had finished.
  - Advice: start from the full model and remove what has no function. Drop Completing/Complete if one item at a time; drop Suspend if the machine can wait in Execute.
  - Use a separate mode for calibration so production code cannot run during it.
  - Source: [Beckhoff PackML Overview](https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html).
- In the trade press, "too many states, too many tags" is answered by "a lot of tags that can be implemented but… very few that must be integrated". Another critic says PackML leaves "too much room for interpretation in order to be truly precise". OMAC/ARC concede that "one issue with PackML that surfaces frequently revolves around implementation" — [Packaging World, In defense of PackML](https://www.packworld.com/machinery/controls-automation/news/13343172/in-defense-of-packml); [Packaging World, Packagers seek progress through machine standards](https://www.packworld.com/machinery/controls-automation/article/13344934/packagers-seek-progress-through-machine-standards) (search snippets; these are opinion, not evidence).
- PackML v2 was memory-intensive, carried unused code, and had an incomplete state/mode model for some machines; v3 combined PackML and PackTags. The P&G implementation guide is ladder-based and Rockwell-oriented, and Siemens, Bosch, Mitsubishi and Beckhoff have their own templates. The 2008 TR88.00.02 harmonized OMAC PackML with Make2Pack/ISA-88 Part 5 work — [Wikipedia: PackML](https://en.wikipedia.org/wiki/PackML).
- OPC 30050 (OPC UA PackML) models the 2015 state model, *adds* optional Hold transitions, starts in Aborted, and delivers alarms as tags; OPC UA events are deferred — [OPC 30050 full](https://reference.opcfoundation.org/specs/OPC-30050/full).
- Other implementations: ROS `packml_sm` — [ROS docs](https://docs.ros.org/en/kinetic/api/packml_sm/html/classpackml__sm_1_1PackmlStateMachine.html); MATLAB Stateflow example — [MathWorks](https://www.mathworks.com/help/stateflow/ug/flexible-manufacturing-with-packml.html); an ISA-88 state machine on GitHub — [aljoshakoecher/ISA88-StateMachine](https://github.com/aljoshakoecher/ISA88-StateMachine) (listed in search results, not read).

### Inferences
- What to borrow for Pulse:
  - The fixed vocabulary of *categories* of stop: Hold (internal), Suspend (external, starved or blocked), Stop (requested), Abort (fault).
  - The super-state exits that are always available.
  - StopReason as first-out data apart from state.
  - Explicit Clear and Reset as recovery commands.
- What not to borrow: all 17 states as mandatory. Practitioners prune them, and the acting/wait doubling (Holding/Held) would mean a lot of notation for a sketching language. One option: make "-ing" states implicit as durations of a transition.
- PackML describes only the *controller's* view of the machine. It is silent on what the physical world looks like after a failure (part dropped, slot occupied), which is exactly the knowledge-asymmetry question Pulse cares about (a `replica of` drifting from the world).

### Gaps
- I found no academic critique of PackML's semantics, only trade-press opinion.
- Nothing read on PackML in robotics cells in particular.
- The differences between 2015 and 2022 are only partly known (the minimum sets and the Completed handling are confirmed; the rest is from a front-matter snippet whose edition is unconfirmed).
