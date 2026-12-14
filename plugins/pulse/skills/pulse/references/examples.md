# Worked examples

These are four models from the Pulse repository (`src/models/`), each picked because it stresses a different kind of design problem. They show the grain to aim for: small systems, one clean scenario, and variations that each provoke one finding.

## Furniture line (manufacturing): interactions on a shared floor
Parts are stored, milled and stacked in order; robots, belts, CNC lines, a chariot and gantries move them. Modules: SetCatalog, Palletization, Warehouse, Machining, Shipping.
- A part ends up on the other side of the plant than its cargo. The first model called that a failure, since no robot reaches all the way; the designer corrected it: the robots hand it over on the central belt, which is slow, not wrong (`PartIsOnTheOtherSide`). Check a missing map edge before calling it a fact.
- Warehouse does not see its shelves; it keeps a record from what belts and robots tell it (`mirrors part.location`). An operator takes a reserved part: the warehouse notices, nobody tells Machining, and the cargo starts incomplete (`PartIsGone`). Two parts are swapped: the warehouse notices that both are back, not which is where. Both fail in the CNC line, go back, and are stored as the part they are not, ready for the next cargo (`PartsAreSwapped`). A failed job stops nothing; a broken robot stops the plant, and after the restart nobody finishes the move it was in (`RobotFails`). When the rest of a stack does not hold without a skipped part, the cargo is split, and what is stacked leaves on its own (`CargoIsSplit`).
- Palletization had to understand every topic, from articles to shields. Giving each stage (store, mill, stack, prepare the shield) to one module took it from seven topics to five.
- Teaches: map, devices, stories that wait for what a device says, `after`, copies, a device acting unasked.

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
- Each failure changes one thing: a decision, its timing, somebody who is not told, or something done by hand.
- Name each variation after what it shows (`ParcelIsLost`, `CooksDuringDelivery`), and say the expected finding in its doc comment.
- What the model looked like before a fix belongs in its `history.md`.
