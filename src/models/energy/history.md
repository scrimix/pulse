# Battery fleet: what the runs found

`EveningPeak`: the aggregator splits an 8 kW activation evenly on a reading 1700 s old (it believes 5.06 kWh, B2 holds 3.33 after the home's evening use). B2 runs empty and the fleet delivers 4 of 8 kW for the last 600 s. `FreshReading` fixes the case and not the cause. `ReserveAtHome` (sketch 2: the aggregator tells the home the energy it sold) holds. `HomeDuringActivation`: two controllers on one battery, `OneActionPerDevice` and a shortfall.
