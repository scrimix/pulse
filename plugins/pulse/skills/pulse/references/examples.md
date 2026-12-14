# Worked examples

These are four models from the Pulse repository (`src/models/`), each picked because it stresses a different kind of design problem. They show the grain to aim for: small systems, one clean scenario, and variations that each provoke one finding.

## Furniture line (manufacturing): interactions on a shared floor
Parts are stored, milled and stacked in order; robots, belts, CNC lines, a chariot and gantries move them. Modules: SetCatalog, Palletization, Warehouse, Machining, Shipping.
- Machining picks a CNC lane without knowing where Warehouse stored the part, and the robot serving that rack cannot reach the lane (`ArmReach`, plus `MovesAlongEdges`: no edge in the map). Neither decision is wrong on its own.
- Warehouse sees only signals and keeps its own stock (`mirrors key.location`). An operator moving a part by hand makes it decide on drift, and the robot picks from an empty slot.
- Teaches: map, devices, signals, copies, lifecycles (`Cargo.status`), knowledge restricted by area.

## Battery fleet (energy): commitments on a shared, depleting resource
An aggregator sells the power of home batteries to the grid operator, on meter readings 30 minutes apart, while each home uses the same battery for the house. Told in stories; the batteries are devices that are told what to do (`HomeManager -> supplyHouse(4, 43min) -> BenBattery`).
- Nobody tells Ben's home what was sold (`HomeNotTold`). It cooks with it, the battery runs empty halfway, and the grid gets half (`SoldIsDelivered`). Telling the home fixes the cause; a fresher reading only fixes the case.
- Ben cooks during the delivery (`CooksDuringDelivery`): two modules tell one battery what to do.
- Teaches: devices in stories, continuous quantities (`move charge to … over …`), repeating stories (`every 30min`), a copy that goes stale (`charge: Number from Reading mirrors battery.charge`).

## Family doctor (healthcare): national registers, and what never reaches them
Prescriptions and sick leave as they work in Estonia. The doctor writes prescriptions into the Prescription Centre, where the pharmacy finds them, and sick leaves into the Health Insurance Fund's register, where the employer does. The employer also has an absence list of its own, which the employee fills in.
- One case of three weeks goes through every module (`BenIsIllForThreeWeeks`), instead of a small example for each point.
- The centre warns about ibuprofen on prescription; the same drug bought without one is checked by nobody (`NoDangerousMix`).
- Ben is back at work early and tells only the employer, so the fund pays for worked days (`NoBenefitForWorkedDays`).
- Teaches: looking up instead of telling everybody, a register beside a list kept by hand, calculated fields for who pays which days, a deadline (`BenefitIsPaid`). Its `history.md` keeps the wrong versions and how they were corrected.

## Online shop (retail): who tells whom
Customers order, the shop reserves, takes the money, ships and refunds, with a payment provider and a delivery company of their own. No floor; scenarios are stories (`Ann -> PlaceOrder(AnnCart, annHome) -> Checkout`), one file where everything goes right and four of failures.
- Payments knows an order's id and an amount, so it cannot send an invoice that lists items. Who can send a message shows who must know what.
- An order that keeps only its total cannot explain it after a price change: what is fixed at a moment is copied then.
- A module that only passes on others' data (a website, a notification service) decides nothing, and goes.
- Teaches: `knows` apart from `writes` and `reads`, ids as black boxes, calculated fields (`left` in stock), constraints as obligations about money and goods.

## Choosing scenarios
- The clean scenario proves the design can work at all. Keep it clean.
- Each variation changes one thing: a decision (`without` plus a new step), timing, or a disturbance (`world:`).
- Name each variation after what it shows (`ParcelIsLost`, `CooksDuringDelivery`), and say the expected finding in its doc comment.
- What the model looked like before a fix belongs in its `history.md`.
