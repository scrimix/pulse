# Worked examples

These are four models from the Pulse repository (`src/models/`), each picked because it stresses a different kind of design problem. They show the grain to aim for: small systems, one clean scenario, and variations that each provoke one finding.

## Furniture line (manufacturing): interactions on a shared floor
Parts are stored, milled and stacked in order; robots, belts, CNC lines, a chariot and gantries move them. Modules: SetCatalog, Palletization, Warehouse, Machining, Shipping.
- A part ends up on the other side of the plant than its cargo. The first model called that a failure, since no robot reaches all the way; the designer corrected it: the robots hand it over on the central belt, which is slow, not wrong (`PartIsOnTheOtherSide`). Check a missing map edge before calling it a fact.
- Warehouse does not see its shelves; it keeps a record from what belts and robots tell it (`mirrors part.location`). An operator takes a reserved part: the warehouse notices, nobody tells Machining, and the cargo starts incomplete (`PartIsGone`). Two parts are swapped: the warehouse notices that both are back, not which is where. Both fail in the CNC line, go back, and are stored as the part they are not, ready for the next cargo (`PartsAreSwapped`). A failed job stops nothing; a broken robot stops the plant, and after the restart nobody finishes the move it was in (`RobotFails`). When the rest of a stack does not hold without a skipped part, the cargo is split, and what is stacked leaves on its own (`CargoIsSplit`).
- Palletization had to understand every topic, from articles to shields. Giving each stage (store, mill, stack, prepare the shield) to one module took it from seven topics to five.
- Teaches: map, devices, stories that wait for what a device says, `after`, copies, a device acting unasked.

## Battery trading (energy): one cable, promised twice
A 4 MW solar park and a 3 MW battery share a 5 MW grid connection. A trader sells what they give, and a dispatcher runs them: reserve sold to the grid balancer the morning before, energy in the day-ahead auction, more on the day itself. For each delivery period of 15 minutes the trader has a `Position`, the balancer a `Delivery`; the dispatcher tells the trader what can still be sold (`Availability`) and the site what to send (`Schedule`), and each call of reserve is an `Activation`.
- The sun is stronger than forecast. The scenario says what the trader offers, and a constraint compares it with what the dispatcher said is available. In a test the trader offers more than the cable has room for: `OfferedSaleIsAvailable` fails at the offer, hours before the meter shows that a called delivery falls short (`PromisedIsDelivered`).
- A part of the battery breaks. The site tells the dispatcher (`canGive: Number from PowerIsLimited mirrors battery.canGive`), who warns the balancer in time, so no energy is missing, only reserve. In a test nobody says so, and two called deliveries fall short.
- The balancer may call all that was offered, deliverable or not, but no more (`CalledIsOffered`).
- What is sold rests on the charge expected after each period, corrected by every reading: less noon sun than planned shows at once which period is sold without energy (`ChargeIsPromisedOnce`).
- One module that sold and ran the park was split in two: selling works by prices a day ahead, dispatch by the minute. The price is that what is available can be old when the trader sells it (a test).
- Teaches: giving a decision as a specific value and its limits as constraints, since a value worked out from its limits cannot break them; checking a promise when it is made and again when it is due, periods of time without a time entity (each owner has its own thing for a period), a story that repeats (`every 15min until …`), a schedule that a controller carries out, a meter that judges. Its `history.md` tells of the versions that ran well and were not how trading works.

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
- Name each variation after what it shows (`ParcelIsLost`, `PartIsGone`), and say the expected finding in its doc comment.
- What the model looked like before a fix belongs in its `history.md`.
