# Worked example: an online shop

Customers order, the shop reserves, takes the money, ships and refunds. The payment provider and the delivery company are companies of their own. No devices and no floor.

The files are in the Pulse repository, in `src/models/shop` (see "Running models" in SKILL.md for where that is):

| File | Read it for |
|---|---|
| `shop.pulse` | the grain to aim for: nine knowledge blocks, eight thin modules, nine constraints |
| `scenarios/ann-buys.pulse` | one ordinary purchase, where everything goes right |
| `scenarios/returns.pulse` | goods that come back: one parcel is complete and the money goes back, one is empty and the return is refused. It starts with delivered orders |
| `scenarios/last-lamp.pulse` | one lamp, two people: it is reserved for somebody who never pays, and sold out for the other until the reservation ends |
| `scenarios/order-is-cancelled.pulse` | one cancellation in time and one too late |
| `scenarios/price-goes-up.pulse` | a price that changes: an order keeps the total the customer agreed to, and an order at the old price is refused, with the reason |
| `history.md` | how the design got there: wrong versions, the designer's corrections, rejected options |

Read `shop.pulse` and `ann-buys.pulse` before writing a first model of your own. Without the repository, the excerpts here show the same grain. The shop also has known gaps (the end of `history.md` lists them), so copy its form, not its policies.

## What it looks like

```pulse
// A payment by card: the bank first holds the money, and it is taken later. It says nothing about orders.
knowledge CardPayment {
  entity Payment { total: EUR; status: lifecycle; }
  lifecycle Payment {
    NotAsked -> Asked on HoldMoney;
    Asked -> Held on MoneyHeld;
    Asked -> Refused on HoldRefused;
    Held -> Taken on MoneyTaken;
  }
  message HoldMoney { payment: id Payment; total: EUR; }
  message MoneyHeld { payment: id Payment; }
  message HoldRefused { payment: id Payment; reason: Text; }
  message MoneyTaken { payment: id Payment; }
}

// Which payment is for which order.
knowledge OrderPayments {
  entity OrderPayment { order: id Order; payment: id Payment; }
}

// Makes a payment out of an order, and remembers which is for which.
module Payments {
  knows: Paying, CardPayment, OrderPayments, id Order;
  writes: Payment.total, OrderPayment;
}

// Another company: holds, takes and returns money on customers' cards.
module PaymentProvider {
  knows: CardPayment;
  writes: Payment.status;
  receives: HoldMoney, TakeMoney, ReleaseHold, ReturnMoney;
  sends: MoneyHeld, HoldRefused, MoneyTaken, MoneyReturned;
}
```

```pulse
Ann -> PlaceOrder(AnnCart, "Ann's home") -> Checkout
new Order AnnOrder by Checkout from PlaceOrder { cart; address; }
Checkout -> AskForProducts(AnnOrder.cart.items) -> Catalog
Catalog -> ShowProducts(AskForProducts.products) -> Checkout
Checkout -> ReserveItems(AnnOrder) -> Warehouse
new StockShare AnnStockShare by Warehouse from ReserveItems { order; }
Warehouse -> ItemsReserved(AnnOrder) -> Checkout
Checkout -> AskForPayment(AnnOrder, AnnOrder.total) -> Payments
new Payment AnnPayment by Payments from AskForPayment { total; }
new OrderPayment AnnOrderPayment by Payments from AskForPayment { order; payment: AnnPayment; }
Payments -> HoldMoney(AnnPayment, AnnPayment.total) -> PaymentProvider
```

## How the design moved

| What was there | What was wrong | What it became |
|---|---|---|
| Carrier and payment provider as shop modules | Their decisions were designed as if they were the shop's, on shared records | Companies of their own; only ids and amounts cross |
| Items reserved at order, the card declined later | Nobody acted on the decline, and the item stayed reserved | The reservation lasts a limited time; then the order is refused |
| Shipped first, money taken afterwards | The bank's hold ran out: shipped and never paid | Ready to ship, take the money, then ship |
| Payment and reservation as fields of the order | Other modules, even another company, wrote into it | `Payment` and `StockShare`, one writer each |
| Payments and Warehouse talking to each other | Each had to know the other's domain | The module that handles the order passes it on, and has to know both |
| The payment provider was sent orders, and answered about orders | Another company has nothing to do with them; every run was clean all the same | It is sent a payment's id and the total; which order it is for is an `OrderPayment`, which only Payments knows |
| A `Website` module | It only showed others' data; without it nobody has to know more | Catalog and Warehouse show their own data |
| Checkout did everything until the last refund | Two jobs | `Checkout` until the order is accepted, `OrderDesk` after |
| `OrderDesk` had 24 kinds of message | They fell into two groups that shared none: until the order is shipped, and after | `ReturnsDesk`, with a `Return` that has a status of its own |
| The order kept only its total | It could not be explained after a price change | The order holds a copy of the cart, with each product as the customer saw it |
| An order at an old price simply went through | Nobody had decided what the shop does then | Checkout asks Catalog how the products are now, and refuses an order that is out of date, with the reason |
| How long a reservation lasts was only a `wait` in a story | The system said nothing about it | `StockShare.reservedUntil`, and a constraint that checks it |
| Warehouse asked for the refund when a parcel came back | Nobody had looked inside, and it decided about money | Warehouse says what it found, and `ReturnsDesk` decides |
| "Shipped within two days" | An invented deadline nobody needs | Gone |

Each row came from a run or from the designer reading the model, and most of the wrong versions ran without a finding. That is why the process has both.
