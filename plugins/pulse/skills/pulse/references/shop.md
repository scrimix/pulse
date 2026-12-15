# Worked example: an online shop

Customers order, the shop reserves, takes the money, ships and refunds. The payment provider and the delivery company are companies of their own. No devices and no floor.

The files are in the Pulse repository, in `src/models/shop` (see "Running models" in SKILL.md for where that is):

| File | Read it for |
|---|---|
| `sketch3/shop.pulse` | the grain to aim for: five topics, seven thin modules, five constraints |
| `sketch3/scenarios/ann-buys.pulse` | one case through every module, where everything goes right |
| `sketch3/scenarios/cara-cancels.pulse`, `shop-fails.pulse`, `ben-is-late.pulse`, `dan-cannot-pay.pulse` | failures that branch off a shared beginning (`extends`) |
| `history.md` | how the design got there: wrong versions, the designer's corrections, rejected options |

Read `shop.pulse` and `ann-buys.pulse` before writing a first model of your own. Without the repository, the excerpts here show the same grain. The shop also has known gaps (its header and the end of `history.md` list them), so copy its form, not its policies.

## What it looks like

```pulse
// Paying by card: the bank first holds the money, and the shop takes it when the order ships.
knowledge CardPayment {
  entity Payment { order: id Order; amount: Number; status: lifecycle; }
  lifecycle Payment {
    NotAsked -> Asked on HoldMoney;
    Asked -> Held on MoneyHeld;
    Asked -> Refused on HoldRefused;
    Held -> Taken on MoneyTaken;
  }
  message HoldMoney { order: id Order; amount: Number; }
  message MoneyHeld { order: id Order; }
  message HoldRefused { order: id Order; reason: Text; }
  message MoneyTaken { order: id Order; }
}

// Another company: holds, takes and returns money on customers' cards.
module PaymentProvider { knows: CardPayment; writes: Payment; }
```

```pulse
Order AnnOrder { cart: AnnCart; address: annHome; }
StockShare AnnStockShare { order: AnnOrder; }
Checkout -> ReserveItems(AnnOrder) -> Warehouse
Warehouse -> ItemsReserved(AnnOrder) -> Checkout
Checkout -> AskForPayment(AnnOrder, AnnOrder.total) -> Payments
```

## How the design moved

| What was there | What was wrong | What it became |
|---|---|---|
| Carrier and payment provider as shop modules | Their decisions were designed as if they were the shop's, on shared records | Companies of their own; only ids and amounts cross |
| Items reserved at order, the card declined later | Nobody acted on the decline, and the item stayed reserved | The reservation lasts a limited time; then the order is refused |
| Shipped first, money taken afterwards | The bank's hold ran out: shipped and never paid | Ready to ship, take the money, then ship |
| Payment and reservation as fields of the order | Other modules, even another company, wrote into it | `Payment` and `StockShare`, one writer each |
| Payments and Warehouse talking to each other | Each had to know the other's domain | The module that handles the order passes it on, and has to know both |
| A `Website` module | It only showed others' data; without it nobody has to know more | Catalog and Warehouse show their own data |
| Checkout did everything until the last refund | Two jobs | `Checkout` until the order is accepted, `OrderDesk` after |
| The order kept only its total | It could not be explained after a price change | The cart keeps each product as it was |
| "Shipped within two days" | An invented deadline nobody needs | Gone |

Each row came from a run or from the designer reading the model, and most of the wrong versions ran without a finding. That is why the process has both.
