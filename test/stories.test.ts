// Stories (`A -> Message(…) -> B`): what the checks say when a line is wrong.
import { describe, expect, test } from 'vitest';
import { knowledgeMatrix } from '../src/core/report';
import { formatPulse } from '../src/language/format';
import { compile } from '../src/core/compile';
import type { Run } from '../src/core/runtime';
import { besides } from '../src/player/models';
import { base, allFiles, runModel, settled, violated } from './helpers';

const play = (file: string, scenario: string) => (from: string | RegExp, to: string) => runModel(`shop-cases/scenarios/${file}.pulse`, scenario, (s) => s.replace(from, to));
const ann = play('ann-buys', 'AnnBuysThreeThings');
const staticProblems = (r: ReturnType<typeof ann>) => r.model.problems.map((f) => f.detail);
/** In the old copy of the shop, Checkout fills the cart with products it only has the ids of. */
const oldCart = /^copies \w+, which is Catalog's/;

describe('stories', () => {
  test('a line must fit the message type', () => {
    expect(staticProblems(ann('SupplyDelivered(Chair, 3)', 'SupplyDelivered(Chair)'))).toContain('SupplyDelivered carries product, quantity; given 1 value');
    expect(staticProblems(ann('AddToCart(AnnCart, Chair)', 'AddToCart(AnnCart, Chiar)'))).toContain('AddToCart.product is Product; given a word');
    expect(staticProblems(ann('Ann -> PlaceOrder(', 'Ann -> PlaceOrdr('))).toContain('message PlaceOrdr is not defined');
    expect(staticProblems(ann('ShowProduct(Lamp, Lamp.price', 'ShowProduct(Lamp, Lmp.price'))).toEqual(['ShowProduct.price is Number; given a word']);
  });

  test('a value from a fixed list must be one of the list, and requires the knowledge that defines it', () => {
    const shown = 'ShowStock(Chair, ChairStock.availability)';
    expect(staticProblems(ann(shown, 'ShowStock(Chair, InStok)'))).toEqual(['ShowStock.availability is InStock, FewLeft, NoneLeft; given InStok']);
    expect(staticProblems(ann(shown, 'ShowStock(Chair, "in stock")'))).toEqual(['ShowStock.availability is Availability; given Text']);
    expect(staticProblems(ann('Warehouse -> ShowStock(Chair', 'Catalog -> ShowStock(Chair'))).toContainEqual(expect.stringContaining('must know Warehousing'));
  });

  test('a module reads what is its own, or the copy it was sent: Catalog cannot quote the stock Warehouse keeps', () => {
    const outside = (r: ReturnType<typeof ann>) => r.knowledgeViolations.filter((v) => !v.problems.some((p) => oldCart.test(p))).map((v) => `${v.module}: ${v.problems.join('; ')}`);
    expect(outside(ann('', ''))).toEqual([]);
    expect(outside(ann('ShowProduct(Lamp, Lamp.price, Lamp.description)', 'ShowProduct(Lamp, LampStock.left, Lamp.description)'))).toEqual(['Catalog: says Lamp.price is 10; the record says 80', 'Catalog: reads LampStock.left = 10, which is Warehouse\'s: it is sent a copy, or asks']);
  });

  test('a diagram names modules that exist, and leaves none out', () => {
    expect(staticProblems(ann('Catalog at (29, 72);', 'Catalogue at (29, 72);'))).toEqual(['has a place in the diagram but does not exist', 'has no place in the diagram']);
    expect(() => ann('Catalog at (29, 72);', 'Catalog at (29, 160);')).toThrow(/two numbers from 0 to 100/);
  });

  test('adding to a cart after its order is placed does not change the order: it holds the cart as it was', () => {
    const added = 'Checkout -> OrderConfirmed(AnnOrder) -> Ann, OrderDesk\n      Ann -> AddToCart(AnnCart, Chair) -> Checkout\n      change AnnCart by Checkout from AddToCart { items: self.items + [AddToCart.product]; }';
    const r = ann('Checkout -> OrderConfirmed(AnnOrder) -> Ann, OrderDesk', added);
    const end = r.views.at(-1)!.state;
    expect([(end.get('AnnCart')!.fields.items as unknown[]).length, base(end.get('AnnOrder')!.fields.total)]).toEqual([4, 260]);
    expect(violated(r)).toEqual([]);
  });

  test('every name in a formula means something: a typo in a constraint is found, not silently false', () => {
    const typo = (from: string, to: string) => {
      const r = runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace(from, to));
      return r.model.problems.map((f) => `${f.subject}: ${f.detail}`);
    };
    expect(typo('', '')).toEqual([]);
    // Never true, so before this the constraint was never broken either.
    expect(typo('o.packing.parcel.status == OnTheWay', 'o.packing.parcel.status == OnTheWy')).toEqual([expect.stringMatching(/^ShippedIsPaid: o\.packing\.parcel\.status == OnTheWy: OnTheWy is not one of .*OnTheWay/)]);
    expect(typo('became(o.status == Accepted)', 'became(o.status == Held)')).toEqual([expect.stringMatching(/^AcceptedIsPaid: .*Held is not one of Placed, /)]);
    expect(typo('o.payment.status in [Taken, GivenBack]', 'o.payment.status in [Taken, GivnBack]')).toEqual([expect.stringMatching(/^ShippedIsPaid: .*GivnBack is not one of /)]);
    expect(typo('s.left >= 0', 's.lefft >= 0')).toEqual(['NotOversold: s.lefft: Stock has no lefft']);
    expect(typo('s.left >= 0', 'ss.left >= 0')).toEqual(['NotOversold: ss is not defined']);
    expect(typo('forall s in Stock: s.left', 'forall s in Stok: s.left')).toEqual(['NotOversold: Stok is not defined']);
    expect(typo('became(o.status', 'becme(o.status')).toEqual([expect.stringMatching(/^AcceptedIsPaid: .*there is no function becme$/)]);
  });

  test('the status a thing is given is one of its lifecycle', () => {
    const r = runModel('shop/scenarios/returns.pulse', undefined, (s) => s.replace('status: Accepted;', 'status: Acepted;'));
    expect(r.model.problems.map((f) => f.detail)).toContainEqual(expect.stringMatching(/^is Placed, .*; given Acepted$/));
  });

  test('a message requires the knowledge it belongs to', () => {
    expect(staticProblems(ann('PaymentSecured(AnnOrder) -> Checkout', 'PaymentSecured(AnnOrder) -> Checkout, Warehouse'))).toEqual(['receives PaymentSecured, which its definition does not list', 'must know CardPayment: PaymentSecured']);
  });

  test('a module that lists its messages lists all of them, and each is played in some scenario', () => {
    const all = (patch: (s: string) => string) => {
      const files = Object.fromEntries(Object.entries(besides(allFiles, '../src/models/shop-cases/scenarios/')).map(([name, text]) => [name, patch(text)]));
      return settled(compile({ scenarioFile: 'ann-buys.pulse', files }, 'AnnBuysThreeThings').problems).map((f) => `${f.subject} ${f.detail}`);
    };
    expect(all(String)).toEqual([]); // ReleaseHold is listed, and played in other files only
    expect(all((s) => s.replace('sends: HoldMoney, PaymentSecured,', 'sends: PaymentSecured,'))).toEqual(['Payments sends HoldMoney, which its definition does not list']);
    expect(all((s) => s.replace('sends: HoldMoney,', 'sends: HoldMony, HoldMoney,'))).toEqual(['Payments sends HoldMony, which is not defined']);
    expect(all((s) => s.replace('receives: HoldMoney, TakeMoney,', 'receives: HoldMoney, MoneyTaken, TakeMoney,'))).toEqual(['PaymentProvider receives MoneyTaken, which no scenario plays']);
    // Listing is optional, and a listed message is something to know even when this scenario does not play it.
    expect(all((s) => s.replace(/ +(receives|sends): [^;]*;\n/g, ''))).toEqual([]);
    expect(all((s) => s.replace(/(module Catalog \{[^}]*receives: )/, '$1CancelOrder, '))).toEqual(['Catalog must know Orders: CancelOrder', 'Catalog receives CancelOrder, which no scenario plays']);
  });

  test('an id requires nothing more; the whole thing requires knowing what is in it', () => {
    expect(staticProblems(ann('', ''))).toEqual([]);
    expect(staticProblems(ann('message HoldMoney { order: id Order;', 'message HoldMoney { order: Order;'))).toContain('must know Orders: HoldMoney carries Order, HoldMoney carries Cart, HoldMoney carries Customer');
  });

  test('an id has to be known too, also inside a thing that is sent whole', () => {
    const shop = (from: string, to: string) => staticProblems(runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace(from, to)));
    expect(shop('', '')).toEqual([]);
    const knows = 'knows: Warehousing, Delivery, id Product;';
    expect(shop(knows, knows.replace(', id Product', ''))).toEqual([expect.stringMatching(/^must know id Product: .*HoldItems.*writes Stock\.product/)]);
    expect(shop(knows, knows.replace('id Product', 'Products'))).toEqual([]); // who knows products knows which one
    expect(shop(knows, knows.replace(';', ', id Prodct;'))).toEqual(['knows id Prodct, which is not described']);
    expect(shop('message BookDelivery { address: Text; }', 'message BookDelivery { address: Text; what: Packing?; }')).toContainEqual(expect.stringMatching(/^must know id Product: BookDelivery carries Packing\.items/));
  });

  test('who knows a part of the domain knows what it speaks of, also when nothing of it is sent', () => {
    const shop = (from: string, to: string) => staticProblems(runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace(from, to)));
    // Payments and the payment provider have nothing to do with orders, and the delivery company neither.
    expect(shop('entity Payment {', 'entity Payment { order: id Order?;')).toEqual(['must know id Order: CardPayment speaks of it (Payment)', 'must know id Order: CardPayment speaks of it (Payment), writes Payment.order', 'does not know id Order, but uses it: Payment.order']);
    expect(shop('message MoneyHeld { payment: id Payment; }', 'message MoneyHeld { order: id Order; }')).toContainEqual(expect.stringMatching(/^must know id Order: .*CardPayment speaks of it \(MoneyHeld\)/));
    expect(shop('entity Parcel { address: Text;', 'entity Parcel { order: id Order; address: Text;')).toEqual(['AnnParcel has no order: give it one, or put a ? after its type if it can be missing', 'must know id Order: Delivery speaks of it (Parcel)', 'must know id Order: Delivery speaks of it (Parcel), writes Parcel.order', 'does not know id Order, but uses it: Parcel.order']);
  });

  test('whoever makes a value has to know what it is made of; who is sent it does not', () => {
    const shop = (...edits: [string, string][]) => staticProblems(runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => edits.reduce((text, [from, to]) => text.replace(from, to), s)));
    // The delivery company is sent the address, and knows nothing of what is in an order.
    expect(shop()).toEqual([]);
    const fromTheOrder = (value: string) => staticProblems(runModel('shop/scenarios/returns.pulse', undefined, (s) => s.replace('MoneyReturned(AnnPayment, AnnPayment.total)', `MoneyReturned(AnnPayment, ${value})`)));
    expect(fromTheOrder('AnnOrder.total')).toEqual(['must know Order.total: makes MoneyReturned.amount from Order.total']);
    // Calculated.
    expect(fromTheOrder('AnnOrder.total * 1.2')).toEqual(['must know Order.total: makes MoneyReturned.amount from Order.total']);
  });

  test('a new thing is a step of its own, just before the message, and says how it was made', () => {
    const steps = (r: Run) => r.events.map((e) => [e.kind, e.module, e.label] as const);
    const r = runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys');
    const k = r.events.findIndex((e) => e.born?.name === 'AnnPayment');
    expect(steps(r).slice(k, k + 3)).toEqual([
      ['new', 'PaymentProvider', 'Payment AnnPayment { total: 180 EUR, until: 10:31 + 7s } from HoldMoney'],
      ['message', 'PaymentProvider', expect.stringContaining('MoneyHeld')],
      ['change', 'PaymentProvider', 'AnnPayment { status: Held, was Asked } from MoneyHeld'],
    ]);
    expect(new Set(r.events.slice(k, k + 3).map((e) => e.time)).size).toBe(1);
    expect([r.views[k - 1], r.views[k]].map((v) => v.state.has('AnnPayment'))).toEqual([false, true]);
    expect(r.violations).toEqual([]); // stock that is not supplied yet is not judged before the message that supplies it
  });

  test('a new thing says who makes it; a module gives values only to what it writes', () => {
    const shop = (from: string, to: string) => runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace(from, to));
    const maker = (r: Run, name: string) => { const e = r.events.find((x) => x.born?.name === name)!; return e.module ?? e.device; };
    expect(['AnnCart', 'AnnOrder', 'AnnPacking'].map((name) => maker(shop('', ''), name))).toEqual(['Ann', 'Checkout', 'Warehouse']);
    // The warehouse is asked before it holds anything.
    const order = shop('', '').events.map((e) => e.label);
    expect(order.findIndex((l) => l.startsWith('Packing'))).toBeGreaterThan(order.findIndex((l) => l.includes('HoldItems')));
    expect(staticProblems(shop('payment by PaymentProvider', 'payment by Checkout'))).toContain('makes AnnPayment and gives it total, which PaymentProvider writes');
    expect(staticProblems(shop('payment by PaymentProvider', 'payment by Nobody'))).toContain('AnnPayment is made by Nobody, which is not a module, a person or a device');
    // Nobody is guessed when the story does not say.
    expect(maker(shop('payment by PaymentProvider from HoldMoney { total; until; }', 'payment { total: 180; until: 11h; }'), 'AnnPayment')).toBeUndefined();
  });

  test('a new thing is made from the message that its maker heard', () => {
    const shop = (...edits: [string, string][]) => runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => edits.reduce((text, [from, to]) => text.replace(from, to), s));
    const made = (r: Run, name: string) => r.events.find((e) => e.born?.name === name)!.label;
    const odd = (r: Run) => [...staticProblems(r), ...r.knowledgeViolations.flatMap((v) => v.problems)];
    const r = shop();
    expect(odd(r)).toEqual([]);
    expect(made(r, 'Lamp')).toBe('Product Lamp { price: 80 EUR, description: a desk lamp } from AddProduct');
    expect(made(r, 'LampStock')).toBe('Stock LampStock { product: Lamp, supplied: SupplyDelivered.quantity = 10 } from SupplyDelivered');
    expect(made(r, 'AnnPacking')).toBe('Packing AnnPacking { items: [Lamp, Chair] } from HoldItems');
    // A computation on what the message said.
    const line = 'Product Lamp by Catalog from AddProduct { price; description; }';
    expect(made(shop([line, 'Product Lamp by Catalog from AddProduct { description; price: AddProduct.price * 1.2; }']), 'Lamp')).toContain('price: AddProduct.price * 1.2 = 96 EUR');
    // Other names on either side: the line says which is which.
    const cost: [string, string][] = [['message AddProduct { price: EUR;', 'message AddProduct { cost: EUR;'], [line, 'Product Lamp by Catalog from AddProduct { description; price: AddProduct.cost; }'], ['Product Chair by Catalog from AddProduct { price; description; }', 'Product Chair by Catalog from AddProduct { description; price: AddProduct.cost; }']];
    expect([odd(shop(...cost)), made(shop(...cost), 'Lamp')]).toEqual([[], 'Product Lamp { description: a desk lamp, price: AddProduct.cost = 80 EUR } from AddProduct']);
    // Not heard, or not the one who heard it.
    expect(odd(shop([line, 'Product Lamp by Catalog from ChangeProduct { price; description; }']))).toContainEqual(expect.stringContaining('makes Lamp from ChangeProduct, which it has not heard'));
    expect(odd(shop([line, 'Product Lamp by Checkout from AddProduct { price; description; }']))).toEqual(expect.arrayContaining([expect.stringContaining('Checkout makes Lamp from AddProduct, which it has not heard'), expect.stringMatching(/^makes Lamp and gives it \w+, which Catalog writes$/)]));
    // Cara's cart is there as soon as she has seen the lamp and the stock, not with her next message.
    const events = runModel('shop/scenarios/last-lamp.pulse').events;
    const shown = events.find((e) => e.label === 'Catalog -> ShowProducts([Lamp]) -> Cara')!.time;
    expect(events.find((e) => e.born?.name === 'CaraCart')!.time).toBe(shown + 2);
    // A thing made by its maker's own decision needs no message.
    expect(odd(shop([line, 'Product Lamp by Catalog { price: 80; description: "a desk lamp"; }']))).toEqual([]);
  });

  test('a change is a step of its own: who, because of what, and what it was', () => {
    const line = 'change Lamp by Catalog from ChangeProduct { price; description; }';
    const shop = (to = line, ...edits: [string, string][]) => runModel('shop/scenarios/price-goes-up.pulse', undefined, (s) => edits.reduce((text, [a, b]) => text.replace(a, b), s.replace(line, to)));
    // Carts that hold products that change: the stale copies have tests of their own.
    const odd = (r: Run) => [...r.model.problems.filter((f) => f.kind !== 'stale-copy').map((f) => f.detail), ...r.knowledgeViolations.flatMap((v) => v.problems)];
    const lamp = (r: Run) => r.events.filter((e) => e.changed?.name === 'Lamp').map((e) => [e.kind, e.module, e.label]);
    expect([odd(shop()), lamp(shop())]).toEqual([[], [['change', 'Catalog', 'Lamp { price: 95 EUR, was 80 EUR } from ChangeProduct']]]);
    // Worked out.
    expect(lamp(shop('change Lamp by Catalog { price: Lamp.price / 2; }'))[0][2]).toBe('Lamp { price: Lamp.price / 2 = 40 EUR, was 80 EUR }');
    expect(lamp(shop('change Lamp by Catalog from ChangeProduct { price: ChangeProduct.price - 5 EUR; }'))[0][2]).toBe('Lamp { price: ChangeProduct.price - 5 EUR = 90 EUR, was 80 EUR } from ChangeProduct');
    // Five what? The check says so, and the run stops there rather than show a number.
    const bare = shop('change Lamp by Catalog from ChangeProduct { price: ChangeProduct.price - 5; }');
    expect([odd(bare), bare.stopped?.message]).toEqual([['ChangeProduct.price - 5: the number has no unit; the other is EUR'], 'ChangeProduct.price - 5: subtracts EUR and 5, a number without a unit']);
    expect(odd(shop('change Lamp by Checkout from ChangeProduct { price; description; }'))).toEqual(expect.arrayContaining([expect.stringContaining('Checkout changes Lamp from ChangeProduct, which it has not heard'), 'Checkout changes Lamp, which is Catalog\'s: only Catalog changes it']));
    expect(odd(shop('change Lamb by Catalog from ChangeProduct { price; description; }'))).toContain('Lamb is changed, but no such thing is there or comes into being');
    expect(odd(shop('change Lamp by Catalog { colour: 3; }'))).toContain('Product has no colour');
    // What makes a new one cannot change one that is there, and the other way round.
    const adds = odd(shop(line.replace(/ChangeProduct/g, 'AddProduct'), ['Mia -> ChangeProduct(Lamp, 95 EUR, "a desk lamp") -> Catalog', 'Mia -> AddProduct(95 EUR, "a desk lamp") -> Catalog']));
    expect(adds).toEqual(['Lamp is changed from AddProduct, which does not say which Product it is about: it can only make a new one']);
    expect(odd(shop('new Product Lamp by Catalog from ChangeProduct { price; description; }'))).toContain('Lamp already exists');
    expect(odd(shop('change DanCart by Dan from ChangeProduct { items: []; }'))).toContain('DanCart is changed from ChangeProduct, which does not say which Cart it is about: it can only make a new one');
    expect(staticProblems(shop('change Lamp from ChangeProduct { price; description; }'))).toContain('say who changes it: change Lamp by …');
    expect(odd(shop('change Lamp by Catalog from ChangeProduct;'))).toContain('Lamp is changed, but the line does not say what changes: { field: value; }');
    expect(() => shop(line, ['new Stock LampStock', 'Stock LampStock'])).toThrow('something new is written "new Stock LampStock …"');
    // A list gets one more entry; nothing changes without a line that says so.
    const cart = runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys').events.filter((e) => e.changed?.name === 'AnnCart').map((e) => e.label);
    expect(cart).toEqual(['AnnCart { items: self.items + [Chair] = [Lamp, Chair], was [Lamp] }', 'AnnCart { items: [], was [Lamp, Chair] } from OrderConfirmed']);
    // A status moves by its lifecycle: a step too, at the moment of the message, without a line.
    const r = shop(), k = r.events.findIndex((e) => e.label.includes('OrderConfirmed(DanOrder)'));
    expect([r.events[k + 1].label, r.events[k + 1].time]).toEqual(['DanOrder { status: Accepted, was Placed } from OrderConfirmed', r.events[k].time]);
  });

  test('two values of one type are never mixed up: a name alone takes only that field', () => {
    const shop = (line: string) => runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace('Product Lamp by Catalog from AddProduct { price; description; }', line)
      .replace('message AddProduct { price: EUR;', 'message AddProduct { shipping: EUR; cost: EUR;').replace(/AddProduct\((\d+ EUR),/g, 'AddProduct(5 EUR, $1,'));
    const price = (r: Run) => base(r.views.at(-1)!.state.get('Lamp')!.fields.price);
    // Not filled with something else, and not left empty without a word.
    const r = shop('Product Lamp by Catalog from AddProduct { price; description; }');
    expect(price(r) ?? null).toBeNull();
    expect(staticProblems(r)).toContainEqual(expect.stringContaining('AddProduct has no price'));
    expect(price(shop('Product Lamp by Catalog from AddProduct { description; price: AddProduct.cost; }'))).toBe(80);
  });

  test('the writer of a thing must take part in the message that changes it', () => {
    expect(staticProblems(ann('SupplyDelivered(Chair, 3) -> Warehouse', 'SupplyDelivered(Chair, 3) -> Catalog'))).toContain('Warehouse changes ChairStock from SupplyDelivered, which it has not heard');
  });

  test('two modules cannot write the same thing', () => {
    expect(staticProblems(ann('writes: Payment;', 'writes: Payment, Product;'))).toContain('writes Product, but Catalog already does');
  });

  test('one module may write the status of a thing another module writes', () => {
    expect(staticProblems(ann('', ''))).toEqual([]); // Checkout: Order; OrderDesk: Order.status
    expect(staticProblems(ann('writes: Order.status;', 'writes: Order.status, Order.total;'))).toEqual([]); // named on its own
    expect(staticProblems(ann('writes: Payment;', 'writes: Payment, Order.status;'))).toContain('writes Order.status, but OrderDesk already does');
  });

  test('a message about an order changes what belongs to the order: its payment, its items in the warehouse', () => {
    const end = ann('', '').views.at(-1)!.state;
    expect([end.get('AnnPayment')!.fields.status, end.get('AnnStockShare')!.fields.status]).toEqual(['Taken', 'Sold']);
  });

  test('the report shows what each module wrote and read', () => {
    const rows = knowledgeMatrix(ann('', ''));
    const used = (module: string, item: string) => rows.find((r) => r.module === module && r.item === item)!.used;
    expect(used('Warehouse', 'Stock')).toEqual(['Stock.availability', 'Stock.product', 'Stock.supplied']);
    // The prices in Ann's cart: copies of Catalog's products.
    expect(rows.find((r) => r.module === 'Checkout' && r.item === 'Product')).toMatchObject({ relation: 'copies', owner: 'Catalog', used: ['Product.price'] });
  });

  test('a product in a cart is a copy: a change after it is put in is not seen, and the run says the copy is old', () => {
    const order = (r: ReturnType<typeof ann>) => base(r.views.at(-1)!.state.get('AnnOrder')!.fields);
    expect(order(ann('', '')).total).toBe(260);
    const r = play('ann-buys', 'ProductChanges')('', '');
    expect(order(r).total).toBe(100);
    expect(r.staleCopies.flatMap((c) => c.copies.map((x) => `${c.who}: ${x.holder} ${x.thing}.${x.field} ${x.copied} -> ${x.now}`))).toEqual(['AnnOrder: AnnCart Chair.description a wooden chair -> a steel chair', 'AnnOrder: AnnCart Chair.price 100 -> 120']);
  });

  test('a command to a device is a message it has an `on` for, and a repeated story brings nothing into being', () => {
    const energy = (from: string, to: string) => staticProblems(runModel('energy/scenarios/summer-day-goes-wrong.pulse', undefined, (s) => s.replace(from, to)));
    const charge = 'Setpoint(-StoreSun.charging.power) -> BigBattery';
    expect(energy(charge, 'Setpoint(-2.5, 1d + 13h) -> BigBattery')).toEqual(['Setpoint carries power; given 2 values']);
    const byHand = (from: string, to: string) => staticProblems(runModel('furniture/scenarios/parts-go-wrong.pulse', 'PartIsGone', (s) => s.replace(from, to)));
    expect(byHand('Olaf does takeAway(R2S1)', 'Olaf -> takeAway(R2S1) -> Warehouse')).toContain('takeAway is an action of Operator: tell Warehouse a message it has an `on` for');
    expect(energy(charge, 'Setpoint(-2.5) -> Panels')).toContain('Panels is told Setpoint and does nothing with it');
    expect(energy('Forecaster -> SolarForecast(SameDay) -> Dispatcher', 'PowerExchange -> Setpoint(3) -> BigBattery')).toContainEqual(expect.stringContaining('must know Park'));
    expect(energy('story Day1SellsReserve at 8:30', 'story Day1SellsReserve at 8:30 every 1d')).toContain('Evening would come into being again each time the story repeats');
  }, 20_000);

  test('an `on` names a message, and what it is told fits', () => {
    const energy = (from: string, to: string) => staticProblems(runModel('energy/scenarios/summer-day-goes-wrong.pulse', undefined, (s) => s.replace(from, to)));
    const on = 'on Setpoint(asked) => setpoint = asked;';
    expect(energy(on, 'on Setpoint(asked, more) => setpoint = asked;')).toEqual(['Setpoint carries power; named 2']);
    expect(energy(on, `${on}\n      on Setpoint(asked) => setpoint = 0 MW;`)).toEqual(['Battery already has an `on Setpoint`: a device does one thing with a message']);
    expect(energy(on, 'on Setpointt(asked) => setpoint = asked;')).toContainEqual('Setpointt is not a message');
  }, 20_000);

  test('a number can be worked out in place, from numbers only', () => {
    const energy = (to: string) => staticProblems(runModel('energy/scenarios/summer-day-goes-wrong.pulse', undefined, (s) => s.replace('ChargeReading(BigBattery, BigBattery.charge, now())', to)));
    expect(energy('ChargeReading(BigBattery, -55, 1d + 14h)')).toEqual([]);
    expect(energy('ChargeReading(BigBattery, -55, 1d + BigBattery)')).toEqual(['ChargeReading.readAt is Time; cannot tell what 1d + BigBattery is']);
    expect(energy('ChargeReading(BigBattery, -BigBattery, 1d + 14h)')).toEqual(['ChargeReading.charge is MWh; cannot tell what -BigBattery is']);
  });

  test('a forgotten refund is found by a constraint', () => {
    expect(violated(play('returns', 'ParcelIsLost')(/ +Payments -> ReturnMoney\(.*\n/g, ''))).toEqual(['NoGoodsNoMoney/AnnParcel']);
  });

  test('charging something else than the order costs is found by a constraint', () => {
    expect(violated(ann('AnnPayment by Payments from AskForPayment { order; amount; }', 'AnnPayment by Payments from AskForPayment { order; amount: 250; }'))).toContain('ChargedTheTotal/AnnPayment');
  });

  test('a customer nobody confirmed the order to cannot cancel it', () => {
    const r = play('cara-cancels', 'CancelsInTime')('OrderConfirmed(CaraOrder) -> Cara, OrderDesk', 'OrderConfirmed(CaraOrder) -> OrderDesk');
    expect(r.knowledgeViolations.flatMap((v) => v.problems).filter((p) => !oldCart.test(p))).toEqual(['names CaraOrder, which nobody told Cara about']);
  });

  test('accepting an order before its money is held breaks AcceptedIsPaid', () => {
    const r = ann(/( {6}Payments -> HoldMoney\(AnnOrder)/, '      Checkout -> OrderConfirmed(AnnOrder) -> Ann\n$1');
    expect(violated(r)).toContain('AcceptedIsPaid/AnnOrder');
  });

  test('shipping before the money is taken breaks ShippedIsPaid', () => {
    const r = ann(/ {6}Payments -> TakeMoney\(AnnOrder, AnnPayment\.amount\) -> PaymentProvider\n {6}PaymentProvider -> MoneyTaken\(AnnOrder\) -> Payments\n/ as RegExp, '');
    expect(violated(r)).toContain('ShippedIsPaid/AnnParcel');
  });

  test('a message at the wrong moment is a status problem', () => {
    const r = ann('      PaymentProvider -> MoneyHeld(AnnOrder) -> Payments\n', '');
    expect(r.transitions.flatMap((t) => t.problems)).toEqual(['MoneyTaken while Asked; expected Held']);
  });

  test('saying something else than the record says is reported', () => {
    const r = ann('HoldMoney(AnnOrder, AnnPayment.amount)', 'HoldMoney(AnnOrder, 90)');
    expect(ann('ShowProduct(Lamp, Lamp.price', 'ShowProduct(Lamp, 70').knowledgeViolations.flatMap((v) => v.problems)).toContain('says Lamp.price is 70; the record says 80');
    expect(r.knowledgeViolations.flatMap((v) => v.problems)).toContain('says AnnPayment.amount is 90; the record says 260');
  });

  describe('stock: supplied, reserved, sold, left', () => {
    const problems = (r: ReturnType<typeof ann>) => r.knowledgeViolations.flatMap((v) => v.problems);
    /** [reserved, sold, left, availability] right after the first event whose label has this text, and what it changed. */
    const stock = (r: ReturnType<typeof ann>, after?: string) => {
      const said = after ? r.events.findIndex((e) => e.label.includes(after)) : 0;
      const view = after ? r.views[r.events.findIndex((e, k) => k > said && e.kind !== 'change') - 1] : r.views.at(-1)!;
      const { reserved, sold, left, availability } = view.state.get('LampStock')!.fields;
      return [reserved, sold, left, availability];
    };

    test('an order is first reserved, then sold', () => {
      const r = ann('', '');
      expect(stock(r, 'SupplyDelivered(Lamp, 10)')).toEqual([0, 0, 10, 'InStock']);
      expect(stock(r, 'ItemsReserved')).toEqual([2, 0, 8, 'InStock']);
      expect(stock(r, 'PackOrder')).toEqual([0, 2, 8, 'InStock']);
      expect(stock(r)).toEqual([0, 2, 8, 'InStock']);
    });

    test('every delivery adds to what is left', () => {
      const r = play('ben-is-late', 'MoreLampsArrive')('', '');
      expect(stock(r, 'OrderRefused')).toEqual([0, 1, 0, 'NoneLeft']);
      expect(stock(r, 'SupplyDelivered(Lamp, 5)')).toEqual([0, 1, 5, 'InStock']);
      expect(stock(r)).toEqual([0, 2, 4, 'InStock']);
    });

    test('an expired reservation and a stopped order are for sale again; what came back is not', () => {
      expect(stock(play('ben-is-late', 'PaysTooLate')('', ''))).toEqual([0, 0, 10, 'InStock']);
      expect(stock(play('cara-cancels', 'CancelsInTime')('', '')).slice(0, 2)).toEqual([0, 0]);
      expect(stock(play('returns', 'SendsItBackBroken')('', '')).slice(0, 2)).toEqual([0, 1]);
    });

    test('NotOversold: two lamps ordered, one supplied', () => {
      expect(violated(ann('SupplyDelivered(Lamp, 10)', 'SupplyDelivered(Lamp, 1)'))).toEqual(['NotOversold/LampStock']);
    });

    test('NotOversold: the last lamp is reserved for both Ann and Ben', () => {
      const r = play('ben-is-late', 'LastLamp')('SoldOut(BenOrder)', 'ItemsReserved(BenOrder)');
      expect(violated(r)).toEqual(['NotOversold/LampStock']);
      expect(r.violations[0].detail).toContain('-1 >= 0');
    });

    test('NotOversold: a second delivery that comes too late does not undo it', () => {
      const r = play('ben-is-late', 'MoreLampsArrive')('SoldOut(BenOrder)', 'ItemsReserved(BenOrder)');
      expect(violated(r)).toEqual(['NotOversold/LampStock']);
      expect(r.events[r.violations[0].start.moment].label).toBe('BenStockShare { status: Reserved, was New } from ItemsReserved');
      expect(r.events[r.violations[0].end!.moment].label).toContain('from SupplyDelivered');
    });

    test('NotOversold: a broken lamp that came back is not sold again', () => {
      const again = `ReturnsDesk -> RefundRefused(AnnOrder, "broken") -> Ann
      new Cart NewCart { customer: Ann; }
      Ann -> AddToCart(NewCart, Lamp) -> Checkout
      change NewCart by Checkout from AddToCart { items: self.items + [AddToCart.product]; }
      new Order NewOrder { cart: NewCart; address: "Ann's home"; }
      new StockShare NewStockShare { order: NewOrder; }
      Checkout -> ReserveItems(NewOrder) -> Warehouse
      Warehouse -> ItemsReserved(NewOrder) -> Checkout`;
      const r = runModel('shop-cases/scenarios/returns.pulse', 'SendsItBackBroken', (s) =>
        s.replace('supplied: [10]', 'supplied: [1]').replace('ReturnsDesk -> RefundRefused(AnnOrder, "broken") -> Ann', again));
      expect(violated(r)).toEqual(['NotOversold/LampStock']);
    });

    test('showing something else than the stock there is, is reported', () => {
      const r = play('ben-is-late', 'LastLamp')('ShowStock(Lamp, LampStock.availability) -> Ben', 'ShowStock(Lamp, InStock) -> Ben');
      expect(problems(r).filter((p) => !oldCart.test(p))).toEqual(['says LampStock.availability is InStock; the record says FewLeft']);
    });

    test('nobody can give a calculated value', () => {
      expect(staticProblems(ann('Stock LampStock { product: Lamp; supplied: []; }', 'Stock LampStock { product: Lamp; supplied: []; left: 99; }'))[0]).toMatch(/^is calculated \(sum\(supplied\) - reserved - sold\)/);
    });
  });

  test('one event per message, however many hear it', () => {
    const r = play('shop-fails', 'LampIsMissing')('', '');
    const event = r.events.find((e) => e.label.includes('ItemsMissing'))!;
    expect(event.to).toEqual(['OrderDesk']);
    expect(r.messages.filter((m) => m.type === 'ItemsMissing').map((m) => m.to)).toEqual(['OrderDesk']);
  });

  test('story lines are formatted with single spaces and need no semicolon', () => {
    expect(formatPulse('story X at 0s {\nA   ->   Told( x,y )->B,C\nB -> Asked(x) -> A\n}')).toBe('story X at 0s {\n  A -> Told(x, y) -> B, C\n  B -> Asked(x) -> A\n}\n');
    expect(formatPulse('story X at 1min { A -> Told(Lamp, 10) -> B wait 2s; }')).toBe('story X at 1min { A -> Told(Lamp, 10) -> B wait 2s; }\n');
  });
});
