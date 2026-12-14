# Sprint 1: Large example systems

**Goal.** Examples at the scale Pulse is for: whole systems with many modules and many flows between them, at a high level of abstraction (what each part decides and knows; no databases, protocols, formats). A reader should see a system's structure and how knowledge spreads through it, and each example should show findings typical of its industry.

**Status.** doing.

## How each example is built

1. **Find out how the real system works** before modeling: the roles, the check points, what crosses each interface, how it fails in practice. Do not shape the model around the language. Where the language cannot say something, change the language (a general primitive, recorded in `docs/design.md`).
2. **Draft the boundary**: modules, knowledge items with owners, messages, constraints. **Decision:** the designer reviews the boundary and the domain policies before scenarios are written. Anything assumed is marked as an assumption or a hole.
3. **Scenarios**: one clean run, then variations that each provoke one finding. Keep surprising findings.
4. **Tests** pin each finding; **screenshots** of the data flow view and the Knowledge tab are looked at.
5. **Sketch history**: if the design changes in response to a finding, keep the earlier sketch as a variation and say why it changed.

## Tasks

| Id | Task | Status |
|---|---|---|
| S1.1 | **Decision:** confirm the set of systems below, or replace some. *Decided by Claude, for review (2026-12-11): all five stay; the online shop goes first (most modules and flows, goods and money both)* | done |
| S1.2 | **Online shop: orders, payment, delivery, returns**: catalog, pricing, checkout, payments, fraud, stock, warehouse, carrier, returns, customer service, accounting. Typical findings: overselling, a price that changed between cart and payment, a refund without a return, money and goods that do not add up. *`src/models/shop`: three sketches; sketch 3 separates knowledge of the domain (`knows`) from data access (`writes`, `reads`), with stories in `scenarios/`; sketch 2 has the delivery company and the payment provider as external modules behind a contract, fraud screening folded into the provider, and one scenario (`FiveCustomers`) in which each customer meets a typical problem, pinned in `test/domains.test.ts`; see `history.md`. **Decision pending review:** the boundary (eleven modules, order progress as three lifecycles, no order management module) and the stated policies (`ChargedAtListedPrice`, refunds on receipt, goodwill as store credit, invoices priced by accounting)* | done |
| S1.3 | **Card payments**: merchant, payment processor, card network, issuing bank, fraud, authorization holds, clearing and settlement, chargebacks, ledger. Typical findings: a charge captured twice, an authorization hold that outlives the order, a chargeback against a settled payment | todo |
| S1.4 | **Hospital medication, scaled up**: admissions, prescribing with its allergy check, lab results that change doses, pharmacy verification, dispensing, ward administration, allergy reconciliation, discharge. Keeps the current findings (free-text allergies, the interface down) | todo |
| S1.5 | **Grid balancing, scaled up**: grid operator, local network operator (congestion), balancing market, aggregator, forecasting, a home energy manager per site, metering data hub, settlement | todo |
| S1.6 | **Identity lifecycle, scaled up from offboarding**: HR, identity provider, account provisioning, apps, device management, access reviews, security monitoring, payroll | todo |
| S1.7 | Language gaps the examples hit, added as general primitives only when an example needs them. Likely first: module roles with many instances (one energy manager per home, many merchants). *So far, from the shop: time units `min`, `h`, `d`; `at t every p`; a variation replacing a base instance. Found, not added: binding what `create` made, to use it in the same step (the shop hands new orders, payments, parcels and consignments on in separate steps). Not needed by the shop: module roles (its modules are single services; customers are the world)* | doing |
| S1.8 | Update `docs/design.md` with what the examples showed | todo |

## Notes

- The current small models stay until their large versions replace them, so the tests keep pinning their findings.
- At this size the views from sprint 2 will likely not be readable as they are; sprint 2 runs alongside.
