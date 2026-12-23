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
