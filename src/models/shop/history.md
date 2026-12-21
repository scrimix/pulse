# Online shop: how the design evolved

Only the current sketch, the fifth, is kept as files; sketches 1 and 2 are in git, at commit `75cd392`, and the fourth at `e8fcb27`.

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

## Sketch 3: the data flow in stories

Reading sketch 2 back, before writing sketch 3. What was wrong with it:
- **One order was one product, so one parcel.** Real orders hold several items and ship in several parcels: part is out of stock, or an item needs its own box. Money is taken per parcel, and a lost parcel concerns only its own items.
- **The scenario was an implementation.** Payments and the provider were played by loops, lookups by reference, hand-made record numbers and general rules (`when $a > 200`) instead of examples (Dan's card is refused).
- **The payment had no lifecycle.** Its state was spread over `captured`, `refunded`, `voided` and `declined`, and nearly every payment step was a message of its own. The states belong in a lifecycle owned by the provider: requested, held or refused, taken or released, returned.
- **The same news was sent twice.** Checkout sent `OrderPlaced` to Stock and `Authorize` to Payments; customer service sent `CancelOrder` and `VoidPayment`. One message says what happened, and each receiver decides what it means for them.
- **The names were jargon.** "Authorize" (hold the money on the customer's card), "capture", "void" and "order lines" became hold, take, release and items.
- **The data flow was hidden.** Messages were declared without their sender and receiver.

Agreed while going through example messages:
- A flow is written sender, message, receiver, on one line without padding: `Checkout -> OrderPlaced(Order1) -> Stock, Payments`.
- Items are stated once, in the cart. The order refers to its cart and messages refer to the order; items are written out only where something new is decided or happens (what Stock can send now, what arrived from the supplier).
- Customers act on what the website shows them; sketch 2 had them order out of nowhere. A Website module (first called Storefront, more jargon) shows the product, its price and whether it is in stock.
- The shop behaves like an ordinary online shop (the designer's call). Read as: the page says in stock, only a few left, or sold out; a cart reserves nothing; price and stock are checked again when the order is placed, and the customer is told of a change before paying.
- Products came from nowhere too: Catalog "listed" them, with nobody deciding to sell them.
- The supplier (Mia) adds the product to Catalog and delivers the goods to Warehouse. Rejected: a shop employee who buys from a supplier through the shop.
- A supply delivery is a fact, recorded as what arrived. Rejected: a "supply arrives short" failure, since nobody announced a number to fall short of.
- A refused card does not free the reserved item at once: the reservation lasts a limited time, in which the customer can try to pay again. When it runs out, Warehouse frees the item and the order is cancelled. This settles the question sketch 2 left open.
- "Order" means only a customer's order; what comes in from the supplier is "supply".
- The story starts with one order going right (Mia supplies the lamp, Ann buys it), and then its failures, each branching off a step of that order.

What that changes: the sketch 2 findings that came from selling on a stale page (Ben's lamp, Cara's old price) are caught at checkout. Overselling needs its usual cause, a shelf count that is wrong; a split order needs items that do not fit one box.

Built this way, for review:
- No Pricing and no Purchasing module: the price is part of the product in Catalog, and the supplier sends the goods. Splitting them modelled the departments of a large retailer.
- The website keeps no copies: it reads Catalog and Warehouse when a page is opened. Messages that only keep a copy up to date (`ProductPublished`, `StockChanged`) are dropped; what a customer sees still goes out of date while the page is open.
- No Stock module: Warehouse keeps the count, reserves, packs and ships. The count can still be wrong, because the shelf is the world and the count is Warehouse's copy of it. A separate Stock is needed once there are several warehouses and something must choose between them.
- The supplier sets the price, and is paid by the shop for what is sold (a marketplace; or: the shop buys the goods and sets its own price).
- A cart is closed once it is ordered; otherwise a later change to it would alter a paid order.
- A lost parcel is refunded (or: send a replacement).
- Failures to play: sold out at checkout, card refused, shelf empty at packing, cancelled before shipping, cancelled too late, hold expired before shipping, parcel lost, parcel not accepted, item returned, item returned damaged.
- A return is refunded when Warehouse has checked the item, not on the first scan as in sketch 2.
- The reservation lasts 30 minutes from placing the order; retries do not extend it.

What the first run showed (`TwoWeeks`, thirteen customers, each one story):
- **Nobody told the customer their order was accepted.** Hana and Ivo cancelled, and Noa returned, an order no message had ever told them about.
- **Jan's lamp shipped and was never paid.** Warehouse packed after eight days, and by then the bank no longer held the money; the money was only taken after the parcel had left.

Revised (the designer's rule: no order is accepted without payment, and nothing ships unpaid; there is no payment on delivery):
- Checkout confirms the order once the money is held; `AcceptedIsPaid` checks it.
- Warehouse says an order is ready to ship, Payments takes the money, and only then does the parcel leave. `ShippedIsPaid` now holds at every moment instead of within an hour.
- When the hold has run out, the lamp stays in the warehouse and the customer is asked to pay again. Jan pays with another card.

What is left: Jan's order still ships after eight days instead of two. Open: what Warehouse does with an order that is never paid again.

Changed while building: orders, carts and parcels are named after the customer (`AnnOrder`), because thirteen numbered orders are unreadable; `AddToCart` names the cart; the provider confirms with `MoneyTaken`, so that a refusal and a success are both answers.

Revised after reading it back (the designer's calls):
- **The system file listed all 46 messages**, and the scenario then played them again. The list is gone; the data flow is only in the scenarios.
- **Facts, lifecycles and constraints were then put inside the modules.** That hid the knowledge. Now knowledge is described on its own, modules say which they write and read (`writes`, `reads`; before: `owns`, `needs`), and lifecycles and constraints stand beside them.
- **One file held thirteen customers**, one per problem, each repeating the same order. Now there are five small files in `scenarios/`: one where everything goes right and four of failures, named after who or what goes wrong. Variations extend a shared beginning. Rejected: files by stage (ordering, paying, packing, delivery), which hid that most of them are failures.
- **A name says what a person is like**: Mia supplies, Ann is the ordinary buyer, Ben always acts at the last moment, Cara changes their mind, Dan has trouble with cards.
- **An order holds several items**: Ann buys two lamps and a chair. `NotOversold` had counted orders, not items, so two lamps in one cart counted as one. An order still ships in one parcel, for now.

- **"Facts" was the wrong idea of knowledge.** It listed fields, which is data access. Now a `knowledge` block is a part of the domain (Products, Orders, Stock, CardPayment, Delivery) with its types, states and messages; modules say what they know, and separately which data they write and read. Named `Orders` because "Ordering" sounds like sorting.
- **An id is often all a module needs.** The payment provider gets an order's id and an amount and knows nothing about orders. Message types are defined again, inside the knowledge they belong to, saying whether they carry the thing or its id.
- **The payment and the reserved items were fields of the order**, so another company wrote into our orders. `Payment`, `Reservation` and `StockCount` are now things of their own.
- **Payments and Warehouse no longer talk to each other**: each would have to know the other's domain. Checkout passes it on (`TakePayment`, `PaymentTaken`, `ShipOrder`, `StopPayment`, `RefundPayment`). The price: Checkout knows four of the five parts.
- **Most constraints did not matter.** Dropped: `ShippedWithinTwoDays` (an invented deadline about packing that said nothing about when the parcel arrives), `NoForgottenHold` (the bank lets go by itself), `ChargedTheCurrentPrice`. Kept, most important first: shipped is paid, accepted is paid, not oversold, no goods no money, charged the total. The one day in `NoGoodsNoMoney` is still an assumption.
- **Types in messages were sloppy.** What the product page says about stock was free text, so nothing showed that the page needs `Stock`; it is now the enum `Availability`, defined there. A product's description was a bare word and is now text. Photos are gone: nothing used them.
- **How much is left was defined nowhere**, only worked out inside `NotOversold`, and the product page's answer was typed by hand. `StockCount` now holds supplied (one entry per delivery), reserved, sold, left and availability; the constraint is `left >= 0`, and the page refers to the count. "Promised" was rejected: it mixed reserved (held while the customer pays) with sold (accepted).
- **A returned lamp silently went back on sale**, even a broken one. It now stays sold until we decide what happens to returned items. "Few left" means under 3, an assumption.
- **Prices and amounts were typed again in every message.** They now refer to the one place that has them (`Lamp.price`, `AnnOrder.total`, `AnnPayment.amount`); an order's total is worked out from its items.
- **Website looked as if it knew nothing**: the diagram showed only messages and what modules write. It now shows that Website reads Catalog's products and Warehouse's stock.
- **Website is gone.** It decided nothing and only passed on others' data, and it was drawn for showing pages while orders and the supplier's products, which also go through a website, skipped it. Catalog now shows the products (`ShowProduct`, with the description) and Warehouse shows what is in stock (`ShowStock`), each from its own data. A module that shows things returns once it decides something, such as what to list first.
- **"Stock" named two things**: the topic Warehouse knows, and (as `StockCount`) the count of one product. The count is now `Stock`, one per product, and the topic is `Warehousing`.
- **Checkout wrote Customer, but no message ever told it anything about one.** The customer now sends the address with `PlaceOrder`, and it stays on the order, so a later move does not redirect it. `Customer` is only a person. Rejected for now: accounts with saved addresses, which some module would then own.
- **Nobody told customers about their money**, neither when the card was charged nor when it was refunded, so a customer whose parcel got lost heard nothing. They now get an invoice once the money is taken, and `Refunded` with the reason when it goes back. Payments sent a receipt at first, but it knows only an id and an amount, and an invoice lists the items.
- **The order kept its total but not what each item cost**, so an invoice written after a price change would not have added up. It kept the prices too, until it kept whole products (below). Tax and discounts are still left out.
- **Checkout did everything until the last refund**, days after the buying. Checkout is now the moment of buying and ends when the order is accepted; `OrderDesk` does the rest (packing, invoice, cancelling, returns, refunds) and kept an `OrderFile` of what became of the order (gone again, below). Before acceptance an order can only be refused, so "not paid in time" is now a refusal; only an accepted order can be cancelled.
- **An invoice was made its own thing**: a copy of what was charged, which never changes, while the order can still be cancelled or returned. Undone below.
- Rejected: a `Notifications` module. It would only relay what OrderDesk tells the customer. Email stays a way for a message to arrive, not a part of the design.
- **Products, stock counts and carts existed before anyone made them**: the scenarios declared them beside the people. Now a product appears with `AddProduct`, its stock count with the first delivery, and a cart with the first `AddToCart`.
- **A product's description was sent and then lost**: `Product` kept only the price. It now keeps both.
- **An order had no items of its own**, only a cart, so adding to the cart after ordering changed the order. The order then took the items when it was placed; now it shows the cart again (below). Warehouse no longer reads carts.

Revised after the Knowledge tab listed fields by name, which made the bad names and the copies visible (the designer's calls, 2026-12-14):
- **Every thing named its state differently** (`Order.answer`, `Reservation.items`, `Payment.money`, `Parcel.place`), and "Warehouse writes items" read like a list of products. Each now has a `status` with a lifecycle.
- **The order's status was scattered**: an order was only ever accepted or refused, and the rest of its life was spread over `OrderFile` and `Reservation`. `Order.status` now goes from placed to refunded, written by OrderDesk, which Checkout therefore also tells about refused orders. `OrderFile` is gone.
- **`Invoice` was a copy of the order**, whose items and prices are already fixed. `SendInvoice` now carries the order. It becomes a thing of its own again once an invoice says something the order does not, such as tax.
- **`Reservation` went on after the goods were sold.** It is now `StockShare`, one order's share of the stock: reserved, then sold. `Stock` adds the shares up; they are not one thing, because the items of one product are at different stages at the same time. Shipping and returns are the order's and the parcel's business.
- **The order fixed only the price of a product**, so a new text or picture could turn it into something nobody ordered. The cart now keeps a copy of the whole product as it was when it was added, and that is what is ordered and paid. `PriceChanged` is gone. The order shows its cart, so changing a cart after ordering changes the order; `ChargedTheTotal` finds it once the order is paid. OrderDesk now has to know Products, because the invoice lists them. Warehouse does not: it gets the order's id and only counts which product it is.
- `ShippedIsPaid` now looks at the parcel, which is what leaves the warehouse.
- Ben gets a lamp after a second delivery (`MoreLampsArrive`).

The modules list their messages (2026-12-16). `Payments` was defined as `knows: CardPayment;` and nothing else: what it can be told and can tell was spread over five scenario files. The designer noticed that the definition did not mention messages at all. The lists were collected from the stories, so they show what was played, not what should exist.

With its messages listed, OrderDesk turned out to have 24 kinds, in two groups that share none: until the order is shipped (16), and after (8). Only `Order.status` held them together, which went on from placed to refunded. The designer agreed to split it: `ReturnsDesk` takes goods back and returns money, and a `Return` has its own status. An order now ends at `Shipped`, also when it was refunded later. A lost parcel is a `Return` too, although nothing comes back. Its scenarios were spread over `cara-cancels` and `shop-fails`, where the designer could not find them; they are now in `returns`, which starts with the parcel on its way instead of playing the purchase first. That showed that Payments quoted the amount of a payment from days ago without saying where it got it; it now looks the payment up at the provider.

The refund had no answer: Payments called the money returned right after asking for it. The provider now answers with `MoneyReturned`, which is also what moves the payment to `GivenBack`. `RefundPayment` still names no amount. Saying it was tried and dropped: only whole orders come back, so ReturnsDesk would repeat a number that Payments looks up. It needs one as soon as a single item can be sent back.

Many small scenarios in six files became three, one per file (2026-12-16). The designer could not find the returns among them, and a file called `returns` opened on a purchase. The rule now: start with a few common situations, with what usually goes wrong inside them, and add the edge cases after the designer has gone through these. Ann buys; Ann sends it back; Dan, Ben and Cara want the last two lamps. Buying and returning were first put into one file, which the designer rejected: a return is a situation of its own. What none of them plays was taken out of `shop.pulse`, and is listed below as not modelled yet. That list first stood at the top of `shop.pulse` as "Holes", where the designer took it for a description of the shop. The old set is in `test/models/shop-cases`.

The payment provider was told about orders (2026-12-17). `HoldMoney` sent the order and, separately, an amount, which was quoted from the provider's own record of the payment; the player drew that as Payments looking the amount up at the provider it was about to tell it to. The LLM needed three corrections: it first explained the picture, then proposed to quote `AnnOrder.total` instead, then sent the whole `Payment`, which still names its order, while the provider went on answering `MoneyHeld(AnnOrder)`. The designer: the payment has the total, and the payment provider should not know about orders. Checkout only asks for an order to be paid. Payments makes the payment out of it. It is the one place that knows both, orders by their id and total. (For a while the LLM let Checkout make the payment, which put that step in the wrong module.) The provider is sent only which payment and how much, answers about that payment, and writes `Payment.status`. No check found any of this, because passing on an id counted as knowing nothing about the thing. A module now has to declare `knows: id Order`; `Payments` does, and the old version reports that PaymentProvider must.

**Wrong again:** the LLM took the order out of the messages and called it done, but the payment itself still said `order: id Order`, and what the shop says about paying stood in the same knowledge block. So the provider, who knows that block, still knew of orders. The designer saw it in the message box and the trace.

**Fix:** (2026-12-17) a payment is an amount and a status. Which order it is for is an `OrderPayment`, kept by Payments, the only one who knows both. The delivery company had the same problem: a parcel named its order. That is now an `OrderParcel`, kept by Warehouse. Pulse reports it when a knowledge block speaks of something its knower does not know.

New things came out of nowhere (2026-12-17). The trace did not show them; once it did, the warehouse made a share of an order it had not heard of, and Mia sent `AddProduct(Lamp, …)` for a lamp that did not exist. The designer asked who makes a product, Mia or the catalog. The catalog does, from what Mia says: `new Product Lamp by Catalog from AddProduct;`. In the same way a first item starts a cart, a delivery the stock, and a request for payment the payment.

Nor did the story say that the lamp changed (2026-12-17): `ChangeProduct` was sent, and the price was simply another one afterwards. The designer asked for the change to be described before deciding what a cart or an order remembers. It is now a line: `change Lamp by Catalog from ChangeProduct;`.

What a change may not do was only a comment in `shop.pulse` (2026-12-17). It is now a scenario, `PriceGoesUp`, and a rule, `TotalStays`: once an order is placed, its total stays. The LLM first wrote a rule that compared every product with how it was when it was added to the cart; the designer asked for the simpler one.

**Wrong:** the cart kept a copy of each product, so somebody saw 95 EUR on the page and paid 80, and the order worked out its total from that cart for as long as it existed. The designer: make it how it really happens in shops, and look at existing ones.

**Fix:** a cart says which products, and shows what they cost now (`ShowCart`). The order fixes its items and its total when it is placed. This is what WooCommerce does: the cart keeps only product ids and loads the product each time; the order gets its own name, quantity and amount per item. Amazon does not confirm a price before the order is placed. Others differ: commercetools keeps a copy in the cart until the cart is recalculated, and can freeze prices when the payment starts; Umbraco Commerce keeps the price from the moment it is added.

**Then the moment got a name** (2026-12-17). The LLM had said WooCommerce fixes an order when it is placed; it can in fact reopen an unpaid one and put the changed items in. The designer: the price should be locked at some point. The total now follows today's prices until payment is asked for: `total: EUR = … until AskForPayment`, as a commercetools shop can freeze its cart when the payment starts. `TotalStays` is gone, since the total can no longer change after that.

**Wrong:** the customer agreed to one total and could get another (2026-12-17). Found by a check the designer asked for, in every scenario where somebody orders: after `PlaceOrder`, the order read today's prices again, and `ChangeProduct` could come in between. Fixing the total at `AskForPayment` was too late. It could look prices up at all because `id Product` let it, which the designer found absurd: an id says only which product.

**Fix:** `PlaceOrder` carries the total the customer saw, and the order keeps that one. The cart holds the products themselves, the order only which ones.

Open, for the designer:
- The price went up before `PlaceOrder`: the run says that the total is not the cart's any more, but not what the shop does about it. Refuse and show the new one, or take the old one?
- The items are still taken from the cart after `PlaceOrder`, so something added in another tab would be in the order.

Left out: the name and price of each item in the order. Without them an invoice can only show the total.

Sources: [WooCommerce, cart](https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/includes/class-wc-cart-session.php) and [checkout](https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/includes/class-wc-checkout.php), [commercetools](https://docs.commercetools.com/api/carts-orders-overview), [Umbraco Commerce](https://docs.umbraco.com/umbraco-commerce/key-concepts/price-freezing), [Amazon Business pricing policy](https://digprjsurvey.amazon.com/csad/help/node/GUKKCM63WPRVL86G).

## Sketch 4: copies and ids (2026-12-18, for review)

Sprint 4 made the rules the designer asked for: everything is a copy or an id, whoever makes a thing owns it, and a `new` or `change` line says everything it sets. What sketch 3 got wrong under them:
- **The cart was Checkout's**, though Ann fills it: `AddToCart` asked Checkout to change it. Now Ann makes her cart on her first pick, from what Catalog showed her (`new Cart AnnCart by Ann { items: [ShowProduct.product]; }`), and adds to it herself. `AddToCart` and `ShowCart` are gone.
- **`PlaceOrder` carried the total** next to the cart, so the total was said twice. Now it carries the cart, as a copy: the order holds that copy, and its total is the cart's total in it (`total = cart.total`). Nothing added to the cart later reaches the order.
- **Payments looked the total up in the order.** Now `AskForPayment` says it; the provider still never sees the order.
- The cart is emptied by Ann when the order is confirmed (`from OrderConfirmed { items: []; }`), as in real shops. `SendInvoice` is gone: nothing in the scenarios used it. OrderDesk and Warehouse know Products, since they are sent whole orders.

**Decided, for review:** in `PriceGoesUp` Cara sees the lamp again before she orders, and her cart takes it as it is now, so she pays 95. Without that line she pays 80, and the run says her cart's copy of the lamp is old.

The static warning stays in `PriceGoesUp`: carts hold products, and both change, and the model cannot tell that Cara looks again.

"Open, for the designer" above is changed by this: the items are no longer taken from the cart after `PlaceOrder`, and a price that changes between seeing the cart and placing the order is now reported as a stale copy.

**While going over `AnnBuys`** (2026-12-20): the designer did not like `new Product Lamp by Catalog from AddProduct { ...AddProduct; }`, which names the message twice and does not show what is taken. Now `{ price; description; }`. With it, the story shows that a payment takes only the total of `AskForPayment`, and the `OrderPayment` only the order.

Catalog showed one product per message, `ShowProduct(Lamp)`. The designer: most of the time it is a list. Now `ShowProducts([Lamp, Chair])`, and a customer picks from it: `items: [Lamp]`.

**An order ends at `Shipped`, and `Delivered` is the parcel's** (the designer asked how real systems do it). Shopify gives each shipment a status of its own, and WooCommerce ends an order at "Completed", which for goods usually means shipped. An order can be several parcels, and it is the delivery company that knows when one arrived. Two things were wrong, though:
- `Shipped` came with `ShipOrder`, when OrderDesk asked for it. Now it comes with `OrderShipped`, when Warehouse says the order has left.
- Nobody used the delivery: ReturnsDesk took goods back without knowing that they had arrived, or when. Now Warehouse tells it (`OrderArrived`), and a `ReturnPeriod` of 14 days starts, as in the EU; `ReturnedInTime` checks it.

**`LastTwoLamps` is split** (2026-12-20). The designer: it has other things in it than the conflict. Dan's refused card, his delivery and both cancellations had nothing to do with who gets the lamp. `LastLamp` has one lamp, Ben and Cara; `OrderIsCancelled` starts with orders that are already accepted, as `returns` does. Paying with another card (`TryAgain`) is not modelled now.

**How long a reservation lasts was nowhere in the shop**, only as a `wait 30min` in Ben's story; the designer asked for it. Now a `StockShare` says until when it is reserved, and `ReservationEnds` checks that it ends then. It found at once that `PriceGoesUp` stopped before the paid lamps were packed, so they stayed reserved.

**OrderDesk asked Warehouse to stop an order that had left**, though the order itself says `Shipped`. The designer: it can refuse by itself. `AlreadyShipped` is gone.

**What the shop does about a price that went up was left to luck** (2026-12-20): Cara paid the new one only because the story showed her the lamp again. Offered were refusing the order or selling at the old price. The designer: refuse it, and tell the customer that the product has changed; then the situation is acknowledged and designed for. Checkout now asks Catalog how the products are (`AskForProducts`), and refuses an order that is not up to date. `OrderedAsItIsNow` checks it. Booking.com's guide for partners and Duffel's error codes treat a changed price the same way. The run still says that Cara ordered with an old copy: she did, and the shop caught it.

**Wrong:** the LLM let Cara order at 11:00 from a cart filled at 9:00, without looking at it. The designer: do real shops do this? They show today's price when the cart is opened. What is left is the race: the price changes while the cart is open. The designer asked whether that belongs in Pulse at all; rare is no reason to leave it out, and who checks a copied price, and when it is fixed, is a matter of data flow.

**Fix:** Cara orders a minute after the change and is refused, with the reason in the refusal (the designer's wish), then goes back and sees the new price. The second order is gone, and so is a message that only repeated the reason.

**Wrong again:** going back to the cart was written `change CaraCart by Cara { items: [Lamp]; }`. The designer: that rewrites all the items, so it could remove some. It looked right because the cart held only a lamp, and no check said anything.

**Fix:** the cart asks about what is in it (`AskForProducts(CaraCart.items)`) and keeps what it is shown. Checkout asks about the items of the order in the same way, instead of a list typed by hand.

**Wrong:** money went back for a parcel nobody had opened (2026-12-20). Warehouse sent `RefundDue` as soon as the parcel arrived, so it also decided about the money. The designer: the goods should be checked; look at how returns work in real life. Shopify keeps receiving and inspecting a return apart from refunding it, Zalando inspects before it pays back, and EU law lets a shop hold the money until it has the goods, or proof that they were sent.

**Fix:** Warehouse opens the parcel and says what it found (`ReturnChecked`), and ReturnsDesk decides about the money. `RefundedIsChecked` checks that no return is paid back unseen. Dan's parcel comes back without the lamp, and the return is refused.

All five scenarios are gone over with the designer.

## Sketch 5: knowledge apart (2026-12-20, for review)

**Wrong:** a `StockShare` held a whole `Order`, so the warehouse's knowledge spoke of carts, prices and addresses. Every run was clean: the warehouse had been sent the order. The designer noticed it, reading `Stock.reserved`. The LLM then defended the link step by step: first the items and only the order's id, then the links kept by the warehouse. The designer: the warehouse is an independent thing; a product is shared by the nature of the problem, but an order is the shop's problem, and a parcel the delivery's.

**Fix:** a knowledge block now says which others it knows, and Pulse reports what it uses beyond that. It also showed what nobody had seen: an order became `Packed` and `Shipped` on the warehouse's messages, so orders and warehousing knew each other.

Real systems were looked up. Shopify has a fulfillment order apart from the order, and shows a shipping status that sums it up. commercetools keeps the states of order, payment and shipment apart. Magento keeps what can still be sold apart from what is on the shelf. Amazon and ShipBob are sent items, an address and the shop's own reference, and make an order of their own. The LLM had first said from memory that the shop books the delivery and the warehouse needs no address; they show the opposite.

**Wrong again, the same day:** the LLM separated everything and tied it together with more things. `StockShare` became a `Reservation` and a `FulfilmentJob`; four links (`OrderPayment`, `OrderReservation`, `OrderJob`, `JobParcel`) said what belonged to what; and a module, `OrderFulfilment`, translated 13 messages of the shop into 13 of the warehouse. Sixteen entities and thirteen knowledge blocks, and every run was clean. The designer: many structs, is it complexity or duplication? What is the difference between a payment and an order payment? Why not have the payment as a part of the order?

**Fix:** whoever asks for something keeps its id, and whoever is asked never learns what it is for.
- An order holds the ids of its payment and its packing; a packing holds the id of its parcel. The four links are gone, and with them `OrderFulfilment` and `Payments`, which had nothing left to remember (`Payments` came back, see below). Eleven entities, six blocks.
- The reservation and the job are one `Packing`: held, confirmed, packed, handed over. They had never lived apart. `StockShare` had been right to be one thing; what was wrong was the order in it.
- Whoever is asked makes the thing: the provider a `Payment`, the delivery company a `Parcel`. Both used to have two writers.
- An order is placed, refused, accepted or cancelled: what the shop decides. There is no `Shipped` or `Arrived`; `ReturnPeriod` says until when it can be returned.
- The order does not say that it has left, so OrderDesk asks Warehouse to stop the packing. Dan now cancels just after the courier has taken his parcel, and the answer is `ItemsHandedOver`.
- ReturnsDesk asks Checkout for the order (`AskForOrder`) when somebody wants to return it.
- An order and its packing can contradict each other, so `CancelledIsStopped` is a new constraint.

The names were the designer's corrections: `WarehouseOrder` (a second kind of order), `Shipment` (the warehouse's or the delivery's?), `PackingJob` ("you could add job to everything"). "Goods", "items" and "products" were used for the same things: now a product is what is sold, and items are the pieces.

**`Payments` comes back (2026-12-20, for review):** without it, three modules (Checkout, OrderDesk, ReturnsDesk) knew how card payments work. The LLM had dropped it because it had nothing left to remember and only passed messages on. The designer asked why, and asked for a second try when a card is refused.
- Only `Payments` knows how cards work. The others ask for money in plain words (`AskForPayment`, `TakePayment`, `RefundPayment`) and keep the payment's id. `Payments` is never told about orders.
- A second card is a second try of the same payment, as at Stripe, where a refused payment stays open for another card. The order still has one payment, and is told its id only when the money is held (`second-card`).
- The customer hears of a refused card from `Payments`, not from Checkout.
- A payment has a deadline, `until`: as long as the items are held. The LLM had found that Ben could pay with a second card after his order was refused, and proposed that Checkout stops the payment. The designer doubted that shops do that. Stripe's payment page has an expiry time of its own, set when it is made, and its guide uses it for limited stock. So the deadline goes along with the question, and the provider turns down a late card (`last-lamp`).
- Two constraints check it: `HeldInTime` (the provider) and `PaidWhileItemsAreHeld` (the shop). "No money stays held for a refused order" was tried first and found nothing: a refused order was never told its payment.

**To judge:**
- Money held in the last second before the deadline: Checkout may hear of it when the items are already for sale again. A shop would set the payment's deadline a little earlier.
- Holding items at all is the shop's choice; one with plenty of them may not need it.
- Checkout, OrderDesk and ReturnsDesk all know the warehouse.

**A scene (2026-12-21):** "the order is prepared", from the new order to the question for the money, stood word for word in four stories. It is now `PrepareOrder` in `scenes.pulse`; the runs are the same. The LLM first cut it into two scenes with five names each, and the designer found the calls too loaded. Now `PlaceOrder` stays in the story, and the scene is given the order, the packing and the payment. The orders that are sold out, or paid later, go another way inside it and are written out.

**`supplied` is a number (2026-12-21):** it was a list with an entry per delivery, but no scenario has a second delivery and only the sum was used. The designer had to ask what the list was for. When something is asked about a single delivery, it should be a thing of its own.

(The names in "Changed while building" and in the first run's findings are the earlier cast.)

Not modelled yet:
- items whose time runs out between the payment and the packing
- a return that comes too late, and sending back one item of several
- goods that come back used or damaged: the shop may pay back less
- paying back on proof that the parcel was sent, before it arrives
- what Dan can do when they say the lamp was in the parcel
- a parcel that is lost or cannot be delivered
- items missing on the shelf
- a payment hold that runs out before the order ships
- an order in several parcels
- what happens to a returned item: sold again, repaired or thrown away
- tax and discounts, and paying Mia

## Sketches 1 and 2: the stock feed

The feed first resent every product's availability every 15 minutes: about 1150 identical messages in 12 days, burying everything else in the player. It now sends only sell-outs and restocks, 15 minutes late, so the storefront's copy is still stale for those 15 minutes.
