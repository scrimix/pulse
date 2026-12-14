# Worked examples

These are three models from the Pulse repository (`src/models/`), each picked because it stresses a different kind of design problem. They show the grain to aim for: small systems, one clean scenario, and variations that each provoke one finding.

## Furniture line (manufacturing): interactions on a shared floor
Parts are stored, milled and stacked in order; robots, belts, CNC lines, a chariot and gantries move them. Modules: SetCatalog, Palletization, Warehouse, Machining, Shipping.
- Machining picks a CNC lane without knowing where Warehouse stored the part, and the robot serving that rack cannot reach the lane (`ArmReach`, plus `MovesAlongEdges`: no edge in the map). Neither decision is wrong on its own.
- Warehouse sees only signals and keeps its own stock (`mirrors key.location`). An operator moving a part by hand makes it decide on drift, and the robot picks from an empty slot.
- Teaches: map, devices, signals, copies, lifecycles (`Cargo.status`), knowledge restricted by area.

## Battery fleet (energy): commitments on a shared, depleting resource
An aggregator sells home batteries' flexibility to the grid operator on meter readings 30 minutes apart, while each home's energy manager uses the same battery for the house.
- An activation is split on a 1700 s old copy. The battery runs empty mid-window and the fleet delivers half (`ActivationDelivered`, an obligation over `sum(map(b in Battery: b.power))`).
- A fresher reading fixes the case and not the cause. Telling the home what was sold (a reserve) fixes the cause.
- Teaches: continuous quantities (`move soc to … over …`), devices that stop on their own, layouts that are only an installed base with areas as sites.

## Online shop (retail): who tells whom
Customers order, the shop reserves, takes the money, ships and refunds, with a payment provider and a delivery company of their own. No floor; scenarios are stories (`Ann -> PlaceOrder(AnnCart, annHome) -> Checkout`), one file where everything goes right and four of failures.
- Payments knows an order's id and an amount, so it cannot send an invoice that lists items. Who can send a message shows who must know what.
- An order that keeps only its total cannot explain it after a price change: what is fixed at a moment is copied then.
- A module that only passes on others' data (a website, a notification service) decides nothing, and goes.
- Teaches: `knows` apart from `writes` and `reads`, ids as black boxes, calculated fields (`left` in stock), constraints as obligations about money and goods.

## Choosing scenarios
- The clean scenario proves the design can work at all. Keep it clean.
- Each variation changes one thing: a decision (`without` plus a new step), timing, or a disturbance (`world:`).
- Name each variation after what it shows (`ParcelIsLost`, `HomeDuringActivation`), and say the expected finding in its doc comment.
- A design fix is a variation too (`ReserveAtHome`): the sketch history stays runnable.
