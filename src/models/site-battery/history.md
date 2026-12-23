# Site battery: how the design evolved

Only the current sketch is kept as files.

## Sketch 1: one battery, one evening, one frequency drop (2026-12-23)

Made to try a device's states (initiative 05, task 5.1) on the second case the designer named: a battery that discharges, reaches its limit, goes into another state and says so. The arm (`src/models/arm-cell`) tried them first.

**What the LLM got wrong on the way:**
- It sketched `idle Empty says Empty`; a device says the state it is in, as the arm had settled.
- It wrote the change over time as `charge -= power per h until …`, which is MW an hour, not MWh.
- A setpoint of 0 while discharging left the battery in Discharging for ever.
- It wrote the setpoint's handling in every state; the designer asked for a named block (`follow`, `run`).
- It proposed `every dt { … }` with `when … do` exits, `move power to … at ramp` and `changes at -power`; the designer: the change is math, and those do not read like code.
- It stopped the battery at its lowest charge at its ramp, as the reserve model does; real batteries stop at once, by the battery management, and the ramp is a setting for following a setpoint.
- It put the bounds for the frequency in the `Balance` message; the battery knows only general limits, and the reserve is the controller's knowledge.
- Its `run` went to Empty at once when told to charge an empty battery; it ends at the lowest charge only while giving.

**Decided by the designer:** the battery follows the frequency by itself; the controller only sets its limits and asks it to balance. `run` and `follow` keep their names.

**Assumed, for the designer to check:** it ramps at 0.2 MW/s both ways; from Discharging it goes to Charging when told a power below zero, while its power still ramps down through zero; it does nothing with a setpoint to give while it is Empty. It follows the frequency proportionally (all of its limit at 0.2 Hz off 50 Hz, as in the European frequency reserve), without the band of 10 mHz where it does nothing. The factory's controller is a module: it is designed, and the stories play it.

**Questions this run asks:** does the controller know the battery's charge before the evening, or only hear Empty? While the battery balances, the controller hears nothing: who sees that its charge drifts? What does the factory take from the grid when the battery is Empty before the peak is over?

**Not modelled yet:** what the factory takes and what the connection allows; charging in the night; the charge kept in the middle between frequency drops; a frequency that changes as a curve; the battery's readings.

## Corrected: a calculated target, a range for the limits (2026-12-23)

**Designer:** "you are giving a computed value into a function? how does that work at all?? and also, where is the power bounds message. and also, why … you are not using range type", then "setpoint seems to not get checked against limits??", and of the state field: "you use state for two different things".

**Wrong:** `run(balancing)` and `run(setpoint)` passed formulas that were worked out again every moment, which no code does. The limits were two numbers, `least` and `most`, told in a message nobody could find, and a setpoint was not held to them. The field that says the state was called `state`, the word that already marks a field that changes.

**Fix:** `Limits { power: Range<MW>; }` sets `limits`; `target` is a calculated field, the frequency's answer while Balancing and the setpoint otherwise, held inside the limits and the rating; `run()` takes no arguments. The field is `mode`.

## Corrected: each state says what it does (2026-12-23)

**Designer:** "these four are basically duplicates in body … either we did place too much in run or they conceptually do the same??", then "the modes do differ but in ifs and stuff", and of the limits: "there are charge limits and power limits", and "balance is a separate request band".

**Wrong:** Standby, Discharging, Charging and Balancing each only called `run();`. What made them differ was hidden in two `if`s: one in `target` (`if mode == Balancing`), and one at the end of `run` (Empty or Full). The told `Limits` were the power limit and the frequency's band at once, so a setpoint could never go past the band.

**Fix:** each state says what its power goes toward and when it ends: Discharging `until drained { approach(setpoint); } Empty;`, Charging until `filled`, then Full; Balancing `until drained or filled { approach(balancing); }`; Standby until its power is zero. `approach(goal)` is one `dt` of the inverter: toward the goal, at most at its ramp, inside its `rating`. `drained` and `filled` name the charge limits. The band comes with the request: `Balance(-2 MW..2 MW)`. Empty and Full set the power to zero. `target` and `run` are gone. The runs give the same times.

## Corrected: a charge limit is a limit, not a state (2026-12-23)

**Designer:** told to discharge while it still charges near full, "it can go into full", and "if it reaches max capacity, the only way to reduce it is to discharge anyway. so it will temporarily enter full state and then it would need discharge anyway."

**Wrong:** the LLM said Discharging would run past capacity, and offered that as a finding for the constraint to report. Balancing ended in Empty or Full, from which only a new setpoint brought it back, though a balancing battery at full still gives when the frequency drops.

**Fix:** as a battery management system's charge and discharge limits do, the charge limits block one direction of the power: `canGive` is zero when it is drained, `canTake` when it is filled, and `approach` cuts the power to them at once. Empty and Full stay for a setpoint that drains or fills it, and the controller hears them. Balancing holds at a limit (`loop`, first written `until false`; the designer had it renamed). The run finds the moment the cut comes, to a microsecond.

**Assumed, for the designer to check:** the cut comes at once at the limit, without a taper before it; 

**Designer**, the same day: "you allow to go from balancing to setpoint, but dont allow to go from setpoint to balance? I don't see this as a consistent rule." Only Standby took `Balance`. Now `Setpoint` and `Balance` are taken in every state (`on` on the device); Empty and Full keep their own `on Setpoint`, which takes only the way back. The four `on Setpoint` lines that were the same are one.

## Questioned: a told power limit (2026-12-23)

The names now say which limit is which: `capacity` and `chargeLimits` for the charge, `rating` for the power, `band` for the frequency. A fourth, `powerLimits`, told by `PowerLimits`, started at the rating and was told in no scenario, so every run had it equal to the rating. **Designer:** "band can be used to control limits", and "I question its existence and there isnt clear answer". It is removed.

**Open:** whether a real controller limits the battery's power below its rating, and why: the factory's connection during the peak, heat, or the grid operator's curtailment. If one does, a scenario should show it, and the limit comes back.
