# Worked examples

These are four models from the Pulse repository (`src/models/`), each picked because it stresses a different kind of design problem. They show the grain to aim for: small systems, one clean scenario, and variations that each provoke one finding.

## Furniture line (manufacturing): interactions on a shared floor
Parts are stored, milled and stacked in order; robots, belts, CNC lines, a chariot and gantries move them. Modules: SetCatalog, Palletization, Warehouse, Machining, Shipping.
- Machining picks a CNC lane without knowing where Warehouse stored the part, and the robot serving that rack cannot reach the lane (`ArmReach`, plus `MovesAlongEdges`: no edge in the map). Neither decision is wrong on its own.
- Warehouse sees only signals and keeps its own stock (`mirrors key.location`). An operator moving a part by hand makes it decide on drift, and the robot picks from an empty slot.
- Teaches: map, devices, signals, copies, lifecycles (`Cargo.status`), knowledge restricted by area.

## Offboarding (IT security): copies that lag
HR decides who leaves, Identity disables accounts, and Wiki and Payroll each keep a session, a copy of "may this account be served". No layout and nothing moves.
- Push (Wiki is told) versus pull (Payroll asks at token refresh every 15 minutes): Payroll's copy drifts from 160 s to 900 s, and it serves the leaver past the 5-minute policy.
- A lost push leaves a copy wrong forever. Reading HR's record directly is outside Wiki's declared knowledge, and it creates a second source of truth.
- Teaches: systems with no floor, `mirrors` on a module-owned fact, policies as constraints over audit records, people as `world:` steps.

## Battery fleet (energy): commitments on a shared, depleting resource
An aggregator sells home batteries' flexibility to the grid operator on meter readings 30 minutes apart, while each home's energy manager uses the same battery for the house.
- An activation is split on a 1700 s old copy. The battery runs empty mid-window and the fleet delivers half (`ActivationDelivered`, an obligation over `sum(map(b in Battery: b.power))`).
- A fresher reading fixes the case and not the cause. Telling the home what was sold (a reserve) fixes the cause.
- Teaches: continuous quantities (`move soc to … over …`), devices that stop on their own, layouts that are only an installed base with areas as sites.

## Medication (healthcare): one allergy list or two
A hospital whose pharmacy runs its own system. Ward (doctors and nurses on the EHR) keeps the chart, the orders and the administration record; Pharmacy verifies orders from a work queue against its own patient profile, fed by an interface, and dispenses. Allergies are checked when the doctor orders, when the pharmacist verifies, and by the bedside barcode check.
- An allergy reported while the order waits in the queue is caught: the pharmacist decides on the profile as it is when verifying.
- With the interface down, the pharmacist verifies on a stale profile (a decision on drift) and the bedside check holds the dose. Safe, but nobody asks for another drug.
- An allergy typed as free text is matched by no check, and the allergen is given (`NoReportedAllergenGiven`). The fix only works if someone codes the note: otherwise every later order is stopped too.
- Teaches: model the real checks and where each one reads; the world's fact (what the patient said) versus the record (what was coded); lifecycles split by owner; held doses as records.

## Choosing scenarios
- The clean scenario proves the design can work at all. Keep it clean.
- Each variation changes one thing: a decision (`without` plus a new step), timing, or a disturbance (`world:`).
- Name each variation after what it shows (`RevocationLost`, `HomeDuringActivation`), and say the expected finding in its doc comment.
- A design fix is a variation too (`AllergyPushed`, `ReserveAtHome`): the sketch history stays runnable.
