# Site reserve: how the design evolved

Only the current sketch is kept as files.

## Sketch 1: one call, two sites (2026-12-23)

The case comes from a project's model of batteries at several sites, run by one company and kept ready as reserve for the grid balancer. Its model had one monitor standing for every site, and its command named the battery by hand. Pulse could not say "one monitor for each site", so this model waited for a module for each (`module Monitor[site: id Site]`), paths as senders and receivers (`Monitor[NorthOrder.site]`, `NorthOrder.site.battery`), lookups by key (`Telemetry[North, 14:30..15:01]`), bounds on a field (`charge: MWh in lowest..capacity`) and `new or change` (`Availability[s]`, rebuilt each minute).

The project's expected run: the battery stops at about 14:57:30 with about 0.194 MWh, and about 0.706 MWh is delivered against 0.8. The run: the battery reaches its lowest charge at 14:56:30, its power is down to zero at 14:56:57, 0.194 MWh is left in it, and the monitor's telemetry says 0.706 MWh came. Two constraints break: the battery goes below its lowest charge (`Battery.charge`), and the call is not delivered (`CallIsDelivered`).

**Assumed, for the designer to check** (the LLM filled these in to get the expected numbers; the project's model was not at hand):
- The battery has 0.9 MWh, a lowest charge of 0.2 MWh and a capacity of 1 MWh; the designer: "batteries can have limits on min and max (capacity)". It changes its power by 0.06 MW a second, so that the expected 0.194 MWh comes out: at its lowest charge it goes down to zero as fast as it can, and gives 0.006 MWh more on the way.
- The call is 1.6 MW from 14:30 to 15:00.
- The monitor says the site can give all the charge, the lowest charge too, and the dispatch gives the whole call to North because North says it has more than is called. Whether the real system counts down to empty, or to the lowest charge and orders too much for another reason, is not known.
- The battery stops itself at its lowest charge. Whether the site's monitor stops it instead, on its minute readings, is not known; that would leave it lower.
- The monitor works out what came from its own telemetry, as the difference of the charge at the start and at the end. The balancer's own meter is left out.

**Questions this run asks:**
- Who knows the battery's lowest charge, and should what a site says it can give leave it out? The monitor knows the battery; the dispatch sees only `Availability.energy`.
- Should the battery start to stop before its lowest charge, by what its ramp still gives?
- Could the dispatch have split the call between North (0.7 MWh above its lowest) and South (0.3 MWh)?

**Not modelled yet:** a second scenario, where the grid's frequency dips while the call runs and the battery also has to answer the frequency (task 6.2); a call that comes while a battery charges; telemetry that does not come; a site that fails during a call.

## On states (2026-12-23, for review)

The battery's modes and transitions are states now: `Running` until its lowest charge while giving, `Stopping` until its power is zero, then `Empty`, which takes only a setpoint that charges. The times and numbers did not change. The run now also reports `NorthBattery Running -> Stopping goes there by itself, and no story waits`: the monitor hears of it only in its minute telemetry.
