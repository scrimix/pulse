# Battery fleet: how the design evolved

Only the current sketch is kept as files; the first is in git, at commit `6dfc8da`.

## Sketch 1: what the runs found

`EveningPeak`: the aggregator splits an 8 kW activation evenly on a reading 1700 s old (it believes 5.06 kWh, B2 holds 3.33 after the home's evening use). B2 runs empty and the fleet delivers 4 of 8 kW for the last 600 s. `FreshReading` fixes the case and not the cause. `ReserveAtHome` (sketch 2: the aggregator tells the home the energy it sold) holds. `HomeDuringActivation`: two controllers on one battery, `OneActionPerDevice` and a shortfall.

## Sketch 2: told in stories (2026-12-14, for review)

The same design in the shop's style: what there is to know, who knows it, and who tells whom only in the scenarios.

- `B1`, `B2` and `Home2` are now Ann's and Ben's. Ben does everything at the last moment.
- **Telling the home what was sold is now the normal case** (`AnnAndBenDeliver`), and leaving it out is the failure (`HomeNotTold`). Before, it was a variation.
- **A battery's power did not say who got it**, so cooking would have counted as delivered to the grid. It is now `toHouse` and `toGrid`.
- **What is sold from a battery is a number of its own** (`promised`, `spare`), like the stock count in the shop.
- An offer has a status, from offered to delivered or short. The grid operator writes it, since it measures what arrives.
- Dropped: `FreshReading`, where a reading just before the delivery let the aggregator split the power differently. It fixed that one case and not the cause.

Open:
- One `HomeManager` stands for the manager in every home, so nothing shows that Ben's cannot see Ann's battery.
- Both the aggregator and the home tell the battery what to do, which is what `CooksDuringDelivery` breaks. The alternative: only the home does, and the aggregator asks the home.
- What is paid, and what a shortfall costs.
