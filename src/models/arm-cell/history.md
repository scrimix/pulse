# Arm cell: how the design evolved

Only the current sketch is kept as files.

## Sketch 1: one arm, one part (2026-12-23)

Made to try a device's states and a story that says what the device is doing (initiative 05, task 5.1), on the smallest case: the warehouse tells an arm to pick a part from a conveyor and place it on a rack slot. The designer's sketch of the story:

```
Warehouse -> Pick(at: conv_section_1) -> RobotArm
RobotArm does Picking
RobotArm -> Picked -> Warehouse
Warehouse -> Place(at: slot_r2s4) -> RobotArm
RobotArm does Placing
```

**What the LLM got wrong on the way:**
- It kept the language's modes and transitions, and left the states empty (`mode Holding;`). The designer: do not shape the design by what is there; write every state out.
- It had `idle` and `doing` states, and `says Placed` on Home. Home is also where the arm starts and where it goes after a reset, so Placed there was wrong; a state with steps takes time, one without waits, and needs no word for it.
- It had the story say how the picking ended (`Arm1 does Picking, ends Aborted`). The message on the next line says that already.
- It had the arm say `Picked`. The arm says the state it is in: `Holding`.

**Assumed, for the designer to check:** the arm feels a part's weight when it closes the gripper, and aborts on one heavier than its max load; it stops where it is, with nothing in it, until a person resets it. One move of the gripper takes 3 s. The arm also aborts when nothing lies where it was sent.

**Questions this run asks:** does the warehouse know what a part weighs before it sends an arm for it? Who resets an aborted arm, and does the warehouse hear of it?

**Not modelled yet:** a part that slips while the arm holds it; an abort while placing, with the part still in the gripper; the reset; a slot that is not empty; two arms.

## Sketch 2: the part and the record of it (2026-12-23)

The designer: the arm has no idea it holds a `Part`, and knows nothing of its size or weight. `entity Part located { weight }` was the part on the floor and the warehouse's record of it in one. Now `object RealPart` lies on the floor, with a QR code that names its record (`code: id Part`), and `entity Part` is the warehouse's record, with what it believes: the weight and the spot. A planner (Anna) tells the warehouse of the part before it comes; Olaf puts it on the conveyor; a camera over the conveyor reads the code and says `PartArrived(part)`; the warehouse tells the arm where to pick and what the part weighs (`Pick(at, weight)`), and the arm refuses before it moves when that is more than it can lift. A spot is the warehouse's name for an area of the floor; the layout says which (`size`), and the arm goes to the spot's point.

**What the LLM got wrong on the way:**
- It wrote `take from at;`, a step with no subject and no relation between the record and the part. The designer: "pseudo garbage. take what. you need a subject".
- It typed what an arm holds as `Entity`, every kind of thing, records too. The designer: "so confusing". Now an arm `carries RealPart`.
- It put the part on the arm (`part.location = self`), with the gripper only a point where the arm carries things. The designer: "I imagine gripper as arms head. saying part is in arm isn't right to me … arm has a base and a gripper". Now the gripper is an element of the arm, relative to its base, and the part is attached to it (`attach part to gripper;`). Before that, the LLM offered a `head` keyword, and a holder named by the device's `carries … at gripper`, which made one name a point in one line and a holder in the next. The arm's `reach` was lost when the cell was rewritten, and is back as `WithinReach`.
- It argued against `detach part into spot`, the designer's form from the start, as a second fact of where the part lies, and built a part that stays where it lay when attached, hanging off the gripper. The designer: "its very unclear from the outside what will happen with the objects location". Now attach and detach are rules of the run: the gripper takes a part only where it is, and puts it down where it is, into the spot it is told.
- It took a spot for a place on the floor, where a part lies. The designer: "in our system we have nodes that represent certain positions, but they are logistical". A part lies at a point; which spot that is follows from the layout, and a part between spots is in none.
- It named the object `Panel`. The designer: "it is part. but it's real": `RealPart`.

**Assumed, for the designer to check:** the arm is told the weight and refuses a part that is too heavy before it moves; it no longer feels the weight in the gripper (sketch 1). The camera sees the whole conveyor spot, and says the code once for each part that comes into view. The warehouse writes the new spot itself, after the arm says Home.

**Not modelled yet:** phantom stock (a part leaves a slot unseen, and the record still says it is there); a wrong weight on record (the arm lifts more than it can, which `ArmLiftsWhatItCan` reports); a label the camera cannot read; the record's `replica of` the part, which measures both.

**Added (2026-12-23): the stop button, and what a person does with a stopped arm.** The designer: "a person also could abort the device before it hits an obstacle … there is a button on the device somewhere. or internet button". Olaf presses it while the arm carries the part to the slot (`arm-is-stopped.pulse`): the arm stops where it has got to, with the part. Aborted is a state where it waits, and what a person can do with a stopped arm is what it takes there: a reset, and a release onto a spot that Olaf names by command. Either way the part goes to the stash, never back into the warehouse (the designer: "you then have to say which part is rotated as"), and Olaf tells the warehouse with its "remove part" button. Home is now Idle (the designer: "home could be Idle"), since `base` is the arm's point.

**What the LLM got wrong on the way:** it took the release for letting go into a person's hands; the designer: "Olaf says where to release (a specific conveyor section) via some command protocol". Then it took release onto the conveyor for a way to put the part back, and dropped the release; the designer: "the release process is a valuable language test! I think we need both".

**Assumed, for the designer to check:** the warehouse hears nothing from a stopped arm (the designer: "in this aborted state warehouse doesn't receive anything"), not even that it stopped; on "remove part" it writes that the part is on no spot, and keeps the record.

**Questions this run asks:** what happens to the record of a removed part: is the part planned again?

The camera sees the released part on Conveyor1 and goes into PartArrived, which no story line says, so the warehouse hears nothing; the designer: so it is in the real cell too. **Not modelled yet:** the PLC's error signal, on which the whole process stops until the error is fixed.

**Added (2026-12-23): the pipe cracks.** The designer: "holding might fail as well … the pipes that suck air crack". The cause, the effect and the detection are apart (`the-pipe-cracks.pulse`): the scenario says when the pipe cracks (`Arm1 does pipeCracks`), the arm declares what that does (`fault pipeCracks`: the suction goes, and the part falls where the gripper is), and its vacuum switch is an `on pipeCracks()`. The pipe cracks while the arm carries the part to the slot. With the switch the arm stops where it is, over the part, and Olaf picks the part up and takes it out. Without it the arm opens an empty gripper over the slot, which the run reports, and the warehouse writes that the part is on R2S4: phantom stock.

The LLM first put the detection in the arm's states (`until vacuumLost {}`), so the arm found out only between its moves, at the slot. The designer: "I thought that fault is a mode just like others and it can transition into it from holding?? like on pipeCracks => Aborted". Agreed as two things: the fault is what physically happens, and the `on` is the sensor that triggers.

**Assumed, for the designer to check:** the switch stops the arm at once, in any state, also in Idle with nothing in the gripper; the warehouse hears nothing of it, as of a stop; the pipe is not repaired in the run.

**Questions this run asks:** does the cell's arm have a vacuum switch? Who finds the part on the floor, when the arm does not?

**Not modelled yet:** a motor that fails mid-move; the vacuum switch telling the arm that a pick took nothing (it is told by the world today, `RealPart at spot`); the drift of the warehouse's record from the part, which needs the record's `replica of` it.

**Changed (2026-12-23): the devices stand in the system, and say what they know** (initiative 07, 7.1). Inside the knowledge blocks, whoever knew Arms knew the arm's insides, and the camera was checked for nothing. Now the camera knows parts only by their codes (`knows: Cameras, id Part, id Spot;`), the arm knows the floor's spots, and the blocks keep only what is said between parties. Olaf and the planner say what they know too (the designer: "person knows can stay"). `Storing` became `Parts` and `Floor`, so the arm knows nothing of parts.

**What the LLM got wrong on the way:** it made `Part` the warehouse's own entity, to have an example of a module's own; the designer: "That's a horrible example. Part belongs to global system". Then it kept `Storing`, which named the warehouse's activity and held the part's record, the floor's spots and the warehouse's button together, so it read as the warehouse's knowledge and the arm had to know records to be sent to a spot; the designer: "Storing is also horrible!! Think man".
