# Online shop: how the design evolved

## Sketch 1: one shop, everything inside

Eleven modules: catalog, pricing, checkout, payments, fraud, stock, warehouse, carrier, returns, customer service, accounting. Order progress is three lifecycles owned by the modules that decide them (`risk` by Fraud, `allocation` by Stock, `fulfilment` by Warehouse); there is no order management module.

What the runs found:
- **Overselling** (`LastUnit`): the storefront sells on its copy of availability, which stock updates 15 minutes late; the last lamp is promised twice.
- **A price changed between cart and payment** (`PromotionEnds`): the cart keeps the price shown when the product was added; the customer pays the old price and accounting invoices the new one. Two modules price the same order.
- **A refund without a return** (`RefundOnFirstScan`): returns refunds on the drop-off scan and the parcel is lost afterwards.
- **Money that does not add up** (`GoodwillCredit`): customer service cannot see that a refund is coming and gives store credit as well.
- **A cancellation nobody tells the warehouse** (`CancelWhilePacking`): the order is cancelled after it was released for packing; it ships, the capture is refused, and it is invoiced anyway.
- Found on the way: two steps on one message, meant as one decision with two outcomes (reserve, or backorder), are judged one after the other. Ann's order was reserved and then backordered until the second step got a guard.

What was wrong with it: the carrier and the payment provider were shop modules. Their decisions were designed as if they were the shop's, and shop records (parcels, payments) crossed to them as if everyone shared one database.

## Sketch 2: the partners are systems of their own

The delivery company and the payment provider are modules of their own, marked external: they own their records (`Consignment` by tracking number with the delivery address, `Charge` by payment reference), and only references cross (order number, tracking number, payment reference). The shop gains Shipping, which books parcels and maps tracking numbers to orders (`Label`); Payments maps payment references to orders (`Payment`). The box is linked to the delivery company's record only by the label printed on it.

What the run showed: the same findings as sketch 1, and the external modules read only their own records, never `Order` or `Parcel`. The cost: the order is touched by more shop modules, because two more have to translate references.

Rejected on the way: the delivery company and the provider as world devices. They have knowledge (a consignment with its address), so they are systems; only the couriers are devices.

### Revised: fraud screening belongs to the payment provider

Fraud was an invented policy: no decision in any run read the order, and it accepted every one. Most shops do not screen orders themselves; the provider's authorization includes its risk check. Fraud, the `risk` lifecycle and the `Screening` store are gone; Payments tells Stock an order is paid (`Paid`). The findings stayed the same.

### Revised: the bank can say no

Every charge was approved, though insufficient funds is one of the most common declines. The provider's contract got `ChargeDeclined`, and both sides record a decline (the provider on its `Charge`, the shop on its `Payment`).

What the run showed: Stock reserves the unit when the order is placed, before payment, and nobody acts on the decline. The order stays open with the unit reserved, so nobody else can buy it; only `ShippedWithinTwoDays` notices, two days later. Open (for review): cancel and free the unit, let the customer retry for a while, or reserve only after payment.

### Revised: one run instead of variations

Six variations of a clean run, each with its own policy, did not add up to one shop. Sketch 2 now has one scenario, `FiveCustomers`, under one set of policies (the storefront's copy of stock, the cart's price, refund on the first scan, cancellations not told to the warehouse, declines not acted on):
- Ann buys the last lamp and returns it; the parcel is lost after drop-off and she has been refunded.
- Ben buys the same lamp two minutes later on the stale copy; it is backordered and never ships.
- Cara pays the promotion price after the promotion ended; she is invoiced the list price.
- Dan's card is declined; his sofa stays reserved.
- Eve cancels while her chair is packed; it ships anyway.

Dropped: the goodwill credit (it needs refunds on receipt, which conflicts with refunds on the first scan) and live availability at checkout (a fix, for a later sketch).

## Both sketches: the stock feed

The feed first resent every product's availability every 15 minutes: about 1150 identical messages in 12 days, burying everything else in the player. It now sends only sell-outs and restocks, 15 minutes late, so the storefront's copy is still stale for those 15 minutes.
