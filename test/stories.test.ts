// Stories (`A -> Message(…) -> B`): what the checks say when a line is wrong.
import { describe, expect, test } from 'vitest';
import { knowledgeMatrix } from '../src/core/report';
import { formatPulse } from '../src/language/format';
import { compile } from '../src/core/compile';
import type { Run } from '../src/core/runtime';
import { besides } from '../src/player/models';
import { allFiles, runModel, violated } from './helpers';

const play = (file: string, scenario: string) => (from: string | RegExp, to: string) => runModel(`shop-cases/scenarios/${file}.pulse`, scenario, (s) => s.replace(from, to));
const ann = play('ann-buys', 'AnnBuysThreeThings');
const findings = (r: ReturnType<typeof ann>) => r.model.findings.map((f) => f.detail);

describe('stories', () => {
  test('a line must fit the message type', () => {
    expect(findings(ann('SupplyDelivered(3 Chair)', 'SupplyDelivered(Chair)'))).toContain('SupplyDelivered carries product, quantity; given 1 value');
    expect(findings(ann('AddToCart(AnnCart, Chair)', 'AddToCart(AnnCart, Chiar)'))).toContain('AddToCart.product is Product; given a word');
    expect(findings(ann('Ann -> PlaceOrder(', 'Ann -> PlaceOrdr('))).toContain('message PlaceOrdr is not defined');
    expect(findings(ann('ShowProduct(Lamp, Lamp.price', 'ShowProduct(Lamp, Lmp.price'))).toEqual(['ShowProduct.price is Number; given a word']);
  });

  test('a value from a fixed list must be one of the list, and requires the knowledge that defines it', () => {
    const shown = 'ShowStock(Chair, ChairStock.availability)';
    expect(findings(ann(shown, 'ShowStock(Chair, InStok)'))).toEqual(['ShowStock.availability is InStock, FewLeft, NoneLeft; given InStok']);
    expect(findings(ann(shown, 'ShowStock(Chair, "in stock")'))).toEqual(['ShowStock.availability is Availability; given Text']);
    expect(findings(ann('Warehouse -> ShowStock(Chair', 'Catalog -> ShowStock(Chair'))).toContainEqual(expect.stringContaining('must know Warehousing'));
  });

  test('a formula needs the same knowledge as anything else a module does', () => {
    const outside = (r: ReturnType<typeof ann>) => r.knowledgeViolations.map((v) => `${v.module}: ${v.problems.join('; ')}`);
    expect(outside(ann('', ''))).toEqual([]);
    // Checkout copies the products Catalog keeps into the cart; Warehouse counts the items in Checkout's orders.
    expect(outside(ann('writes: Cart, Order;\n    reads: Product;', 'writes: Cart, Order;'))).toEqual([
      ...Array(2).fill('Checkout: reads Lamp.description = a desk lamp, outside its knowledge; reads Lamp.price = 80, outside its knowledge'),
      'Checkout: reads Chair.description = a wooden chair, outside its knowledge; reads Chair.price = 100, outside its knowledge',
    ]);
    for (const module of ['Warehouse', 'OrderDesk']) { // OrderDesk puts them on the invoice
      expect(outside(ann(new RegExp(`(module ${module} \\{[^}]*)reads: Order;`), '$1')).join()).toMatch(new RegExp(`${module}: .*reads AnnOrder\\.items = `));
    }
    // Catalog cannot quote the stock Warehouse keeps.
    expect(outside(ann('ShowProduct(Lamp, Lamp.price, Lamp.description)', 'ShowProduct(Lamp, LampStock.left, Lamp.description)'))[0]).toContain('reads LampStock.left = 10, outside its knowledge');
  });

  test('a diagram names modules that exist, and leaves none out', () => {
    expect(findings(ann('Catalog at (29, 72);', 'Catalogue at (29, 72);'))).toEqual(['has a place in the diagram but does not exist', 'has no place in the diagram']);
    expect(() => ann('Catalog at (29, 72);', 'Catalog at (29, 160);')).toThrow(/two numbers from 0 to 100/);
  });

  test('adding to a cart after its order is confirmed changes the order, and a constraint finds it', () => {
    const r = ann('Checkout -> OrderConfirmed(AnnOrder) -> Ann, OrderDesk', 'Checkout -> OrderConfirmed(AnnOrder) -> Ann, OrderDesk\n      Ann -> AddToCart(AnnCart, Chair) -> Checkout');
    expect(r.views.at(-1)!.state.get('AnnOrder')!.fields.total).toBe(360);
    expect(violated(r)).toContain('ChargedTheTotal/AnnPayment');
  });

  test('a message requires the knowledge it belongs to', () => {
    expect(findings(ann('PaymentSecured(AnnOrder) -> Checkout', 'PaymentSecured(AnnOrder) -> Checkout, Warehouse'))).toEqual(['receives PaymentSecured, which its definition does not list', 'must know CardPayment: PaymentSecured']);
  });

  test('a module that lists its messages lists all of them, and each is played in some scenario', () => {
    const all = (patch: (s: string) => string) => {
      const files = Object.fromEntries(Object.entries(besides(allFiles, '../src/models/shop-cases/scenarios/')).map(([name, text]) => [name, patch(text)]));
      return compile({ scenarioFile: 'ann-buys.pulse', files }, 'AnnBuysThreeThings').findings.map((f) => `${f.subject} ${f.detail}`);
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
    expect(findings(ann('', ''))).toEqual([]);
    expect(findings(ann('message HoldMoney { order: id Order;', 'message HoldMoney { order: Order;'))).toContain('must know Orders: HoldMoney carries Order, HoldMoney carries Cart, HoldMoney carries Customer');
  });

  test('looking inside by reading data requires the knowledge too', () => {
    expect(findings(ann('reads: Payment;', 'reads: Payment, Order;'))).toEqual(['must know Orders: reads Order']);
  });

  test('an id has to be known too, also inside a thing that is sent whole', () => {
    const shop = (from: string, to: string) => findings(runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace(from, to)));
    expect(shop('', '')).toEqual([]);
    const knows = 'knows: Paying, CardPayment, OrderPayments, id Order, Order.total;';
    expect(shop(knows, knows.replace(' id Order,', ''))).toEqual([expect.stringMatching(/^must know id Order: .*AskForPayment.*writes OrderPayment\.order/)]);
    expect(shop(knows, knows.replace('id Order, Order.total', 'Orders, id Product'))).toEqual([]); // who knows orders knows which one
    expect(shop(knows, knows.replace(';', ', id Ordr;'))).toEqual(['knows id Ordr, which is not described']);
    expect(shop('message HoldMoney { payment: id Payment; total: EUR; }', 'message HoldMoney { payment: Payment; order: OrderPayment; }')).toContainEqual(expect.stringMatching(/^must know id Order: HoldMoney.* carries OrderPayment\.order/));
  });

  test('who knows a part of the domain knows what it speaks of, also when nothing of it is sent', () => {
    const shop = (from: string, to: string) => findings(runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace(from, to)));
    // The payment provider has nothing to do with orders, and the delivery company neither.
    expect(shop('entity Payment { total: EUR;', 'entity Payment { order: id Order; total: EUR;')).toEqual(['must know id Order: CardPayment speaks of it (Payment)']);
    expect(shop('message MoneyHeld { payment: id Payment; }', 'message MoneyHeld { order: id Order; }')).toContainEqual(expect.stringMatching(/^must know id Order: .*CardPayment speaks of it \(MoneyHeld\)/));
    expect(shop('entity Parcel { status: lifecycle; }', 'entity Parcel { order: id Order; status: lifecycle; }')).toEqual(['must know id Order: Delivery speaks of it (Parcel)']);
  });

  test('whoever makes a value has to know what it is made of; who is sent it does not', () => {
    const shop = (...edits: [string, string][]) => findings(runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => edits.reduce((text, [from, to]) => text.replace(from, to), s)));
    const forgets: [string, string] = ['id Order, Order.total;', 'id Order;'];
    expect(shop(forgets)).toEqual(['must know Order.total: makes Payment.total from Order.total, reads Order.total']);
    // Also when it was told the value, so that it looks nothing up.
    const told: [string, string][] = [['AskForPayment { order: id Order; }', 'AskForPayment { order: id Order; total: EUR; }'], ['AskForPayment(AnnOrder)', 'AskForPayment(AnnOrder, AnnOrder.total)'], ['reads: Order.total;', '']];
    expect(shop(forgets, ...told)).toEqual(['must know Order.total: makes Payment.total from Order.total']);
    // Calculated.
    expect(shop(forgets, ['total: AnnOrder.total;', 'total: AnnOrder.total * 1.2;'])).toContain('must know Order.total: makes Payment.total from Order.total, reads Order.total');
  });

  test('a new thing is a step of its own, just before the message, and says how it was made', () => {
    const steps = (r: Run) => r.events.map((e) => [e.kind, e.module, e.label] as const);
    const r = runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys');
    const k = r.events.findIndex((e) => e.born?.name === 'AnnPayment');
    expect(steps(r).slice(k, k + 3)).toEqual([
      ['new', 'Payments', 'Payment AnnPayment { total: AnnOrder.total = 180 EUR }'],
      ['new', 'Payments', 'OrderPayment AnnOrderPayment { order: AnnOrder, payment: AnnPayment } from AskForPayment'],
      ['message', 'Payments', expect.stringContaining('HoldMoney')],
    ]);
    expect(new Set(r.events.slice(k, k + 3).map((e) => e.time)).size).toBe(1);
    expect([r.views[k - 1], r.views[k]].map((v) => v.state.has('AnnPayment'))).toEqual([false, true]);
    expect(r.violations).toEqual([]); // stock that is not supplied yet is not judged before the message that supplies it
  });

  test('a new thing says who makes it; a module gives values only to what it writes', () => {
    const shop = (from: string, to: string) => runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace(from, to));
    const maker = (r: Run, name: string) => { const e = r.events.find((x) => x.born?.name === name)!; return e.module ?? e.device; };
    expect(['AnnCart', 'AnnOrder', 'AnnStockShare'].map((name) => maker(shop('', ''), name))).toEqual(['Checkout', 'Checkout', 'Warehouse']);
    // The warehouse hears of the order before it makes a share for it.
    const order = shop('', '').events.map((e) => e.label);
    expect(order.findIndex((l) => l.startsWith('StockShare'))).toBeGreaterThan(order.findIndex((l) => l.includes('ReserveItems')));
    expect(findings(shop('AnnPayment by Payments', 'AnnPayment by Checkout'))).toContain('makes AnnPayment and gives it total, which Payments writes');
    expect(findings(shop('AnnPayment by Payments', 'AnnPayment by Nobody'))).toContain('AnnPayment is made by Nobody, which is not a module, a person or a device');
    // Nobody is guessed when the story does not say.
    expect(maker(shop('AnnPayment by Payments', 'AnnPayment'), 'AnnPayment')).toBeUndefined();
  });

  test('a new thing is made from the message that its maker heard', () => {
    const shop = (...edits: [string, string][]) => runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => edits.reduce((text, [from, to]) => text.replace(from, to), s));
    const made = (r: Run, name: string) => r.events.find((e) => e.born?.name === name)!.label;
    const odd = (r: Run) => [...findings(r), ...r.knowledgeViolations.flatMap((v) => v.problems)];
    const r = shop();
    expect(odd(r)).toEqual([]);
    expect(made(r, 'Lamp')).toBe('Product Lamp { description: a desk lamp, price: 80 EUR } from AddProduct');
    expect(made(r, 'LampStock')).toBe('Stock LampStock { product: Lamp, supplied: SupplyDelivered.quantity = [10] } from SupplyDelivered'); // not counted twice
    expect(made(r, 'AnnStockShare')).toBe('StockShare AnnStockShare { order: AnnOrder } from ReserveItems');
    // A computation on what the message said.
    const line = 'Product Lamp by Catalog from AddProduct;';
    expect(made(shop([line, 'Product Lamp by Catalog from AddProduct { price: AddProduct.price * 1.2; }']), 'Lamp')).toContain('price: AddProduct.price * 1.2 = 96 EUR');
    // Other names on either side: the line says which is which.
    const cost: [string, string][] = [['message AddProduct { price: EUR;', 'message AddProduct { cost: EUR;'], ['price: EUR from AddProduct, ChangeProduct;', 'price: EUR from ChangeProduct;'], [line, 'Product Lamp by Catalog from AddProduct { price: AddProduct.cost; }'], ['Product Chair by Catalog from AddProduct;', 'Product Chair by Catalog from AddProduct { price: AddProduct.cost; }']];
    expect([odd(shop(...cost)), made(shop(...cost), 'Lamp')]).toEqual([[], 'Product Lamp { description: a desk lamp, price: AddProduct.cost = 80 EUR } from AddProduct']);
    // Not heard, or not the one who heard it.
    expect(odd(shop([line, 'Product Lamp by Catalog from ChangeProduct;']))).toContainEqual(expect.stringContaining('makes Lamp from ChangeProduct, which it has not heard'));
    expect(odd(shop([line, 'Product Lamp by Checkout from AddProduct;']))).toEqual(expect.arrayContaining([expect.stringContaining('Checkout makes Lamp from AddProduct, which it has not heard'), 'makes Lamp and gives it price, which Catalog writes']));
    // Cara's cart is there as soon as the lamp is in it, not ten minutes later with the next message.
    const times = runModel('shop/scenarios/last-two-lamps.pulse').events.filter((e) => e.born?.name === 'CaraCart' || e.label.includes('AddToCart')).map((e) => [e.label.split(' ').slice(0, 2).join(' '), e.time]);
    expect(times).toContainEqual(['Cart CaraCart', (times.find(([label]) => label === 'Cara ->')![1] as number) + 1]);
    // A message that names no product and that nothing is made from says nothing about one.
    expect(odd(shop([line, 'Product Lamp by Catalog;']))).toEqual([]);
  });

  test('a change is a step of its own: who, because of what, and what it was', () => {
    const line = 'change Lamp by Catalog from ChangeProduct;';
    const shop = (to = line, ...edits: [string, string][]) => runModel('shop/scenarios/price-goes-up.pulse', undefined, (s) => edits.reduce((text, [a, b]) => text.replace(a, b), s.replace(line, to)));
    const odd = (r: Run) => [...findings(r), ...r.knowledgeViolations.flatMap((v) => v.problems)];
    const lamp = (r: Run) => r.events.filter((e) => e.changed?.name === 'Lamp').map((e) => [e.kind, e.module, e.label]);
    expect([odd(shop()), lamp(shop())]).toEqual([[], [['change', 'Catalog', 'Lamp { price: 95 EUR, was 80 EUR } from ChangeProduct']]]);
    // Worked out.
    expect(lamp(shop('change Lamp by Catalog { price: Lamp.price / 2; }'))[1][2]).toBe('Lamp { price: Lamp.price / 2 = 47.5 EUR, was 95 EUR }');
    expect(lamp(shop('change Lamp by Catalog from ChangeProduct { price: ChangeProduct.price - 5; }'))[0][2]).toBe('Lamp { price: ChangeProduct.price - 5 = 90 EUR, was 80 EUR } from ChangeProduct');
    expect(odd(shop('change Lamp by Checkout from ChangeProduct;'))).toEqual(expect.arrayContaining([expect.stringContaining('Checkout changes Lamp from ChangeProduct, which it has not heard'), 'changes Lamp and gives it price, which Catalog writes']));
    expect(odd(shop('change Lamb by Catalog from ChangeProduct;'))).toContain('Lamb is changed, but no such thing is there or comes into being');
    expect(odd(shop('change Lamp by Catalog { colour: 3; }'))).toContain('Product has no colour');
    // Only what the definition says can change, by the messages it names.
    expect(findings(shop('change Lamp by Catalog from ChangeProduct { price: ChangeProduct.price - 5; }'))).toEqual([]);
    expect(findings(shop('change Lamp by Catalog { price: 95; }'))).toEqual(['Lamp.price is changed without a message, but Product.price changes only from AddProduct, ChangeProduct']);
    // What makes a new one cannot change one that is there, and the other way round.
    const adds = findings(shop(line, ['Mia -> ChangeProduct(Lamp, 95, "a desk lamp") -> Catalog\n      ', 'Mia -> AddProduct(95, "a desk lamp") -> Catalog\n      '], ['from ChangeProduct;\n', 'from AddProduct;\n']));
    expect(adds).toEqual(['Lamp is changed from AddProduct, which does not say which Product it is about: it can only make a new one']);
    expect(odd(shop('new Product Lamp by Catalog from ChangeProduct;'))).toContain('Lamp already exists');
    const fixed: [string, string] = ['price: EUR from AddProduct, ChangeProduct;', 'price: EUR from AddProduct;'];
    expect(findings(shop('change Lamp by Catalog from ChangeProduct { price: 95; }', fixed))).toEqual(['Lamp.price is changed from ChangeProduct, but Product.price changes only from AddProduct']);
    expect(findings(shop('change DanCart by Checkout from ChangeProduct { customer: Cara; }'))).toContain('DanCart.customer is changed from ChangeProduct, but Cart.customer is not declared from any message');
    expect(() => shop('change Lamp from ChangeProduct;')).toThrow('say who changes it: change Lamp by …');
    expect(() => shop('change Lamp by Catalog;')).toThrow('say what changes');
    expect(() => shop(line, ['new Stock LampStock', 'Stock LampStock'])).toThrow('something new is written "new Stock LampStock …"');
    // A list gets one more entry; the message alone adds nothing when the story has the change.
    const cart = runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys').events.filter((e) => e.changed?.name === 'AnnCart').map((e) => e.label);
    expect(cart).toEqual(['AnnCart { items: [Lamp, Chair], was [Lamp] } from AddToCart']);
    // A status moves by its lifecycle: a step too, at the moment of the message, without a line.
    const r = shop(), k = r.events.findIndex((e) => e.label.includes('OrderConfirmed(CaraOrder)'));
    expect([r.events[k + 1].label, r.events[k + 1].time]).toEqual(['CaraOrder { status: Accepted, was Placed } from OrderConfirmed', r.events[k].time]);
  });

  test('two values of one type are never mixed up', () => {
    const shop = (kept: string) => runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace('price: EUR from AddProduct, ChangeProduct;', `price: EUR${kept};`)
      .replace('message AddProduct { price: EUR;', 'message AddProduct { shipping: EUR; cost: EUR;').replace(/AddProduct\((\d+),/g, 'AddProduct(5, $1,'));
    const price = (r: Run) => r.views.at(-1)!.state.get('Lamp')!.fields.price;
    expect(findings(shop(' from AddProduct, ChangeProduct'))).toEqual(['AddProduct has no price, only shipping, cost, description; write which one it keeps: from AddProduct.…']);
    expect(price(shop(' from AddProduct, ChangeProduct'))).toBeUndefined(); // left empty, not filled with something else
    expect([findings(shop(' from AddProduct.cost, ChangeProduct')), price(shop(' from AddProduct.cost, ChangeProduct'))]).toEqual([[], 80]);
    // Also when there is only one of that type.
    expect(findings(runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace('message AddProduct { price: EUR;', 'message AddProduct { shipping: EUR;')))).toEqual(['AddProduct has no price, only shipping, description; write which one it keeps: from AddProduct.…']);
  });

  test('who may read one field may not read the rest', () => {
    const r = runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys', (s) => s.replace('total: AnnOrder.total; }', 'total: sum(map(x in AnnOrder.items: x.price)); }'));
    expect(r.knowledgeViolations.flatMap((v) => v.problems)).toContainEqual(expect.stringMatching(/^reads AnnOrder\.items/));
  });

  test('the writer of a thing must take part in the message that changes it', () => {
    expect(findings(ann('SupplyDelivered(3 Chair) -> Warehouse', 'SupplyDelivered(3 Chair) -> Catalog'))).toContain('Warehouse writes it but does not send or hear SupplyDelivered');
  });

  test('two modules cannot write the same thing', () => {
    expect(findings(ann('writes: Payment;', 'writes: Payment, Product;'))).toContain('writes Product, but Catalog already does');
  });

  test('one module may write the status of a thing another module writes', () => {
    expect(findings(ann('', ''))).toEqual([]); // Checkout: Order; OrderDesk: Order.status
    expect(findings(ann('writes: Order.status;', 'writes: Order.status, Order.total;'))).toEqual([]); // named on its own
    expect(findings(ann('writes: Payment;', 'writes: Payment, Order.status;'))).toContain('writes Order.status, but OrderDesk already does');
  });

  test('a message about an order changes what belongs to the order: its payment, its items in the warehouse', () => {
    const end = ann('', '').views.at(-1)!.state;
    expect([end.get('AnnPayment')!.fields.status, end.get('AnnStockShare')!.fields.status]).toEqual(['Taken', 'Sold']);
  });

  test('the report shows what each module wrote and read', () => {
    const rows = knowledgeMatrix(ann('', ''));
    const used = (module: string, item: string) => rows.find((r) => r.module === module && r.item === item)!.used;
    expect(used('Warehouse', 'Stock')).toEqual(['Stock.availability', 'Stock.product', 'Stock.supplied']);
    expect(used('Checkout', 'Product')).toEqual(['Product.description', 'Product.price']);
  });

  test('an order keeps each product as it was when it was added to the cart', () => {
    const order = (r: ReturnType<typeof ann>) => r.views.at(-1)!.state.get('AnnOrder')!.fields;
    expect(order(ann('', '')).total).toBe(260);
    const changed = play('ann-buys', 'ProductChanges')('', '');
    expect(changed.views.at(-1)!.state.get('Chair')!.fields).toEqual({ description: 'a steel chair', price: 120 });
    expect(order(changed)).toMatchObject({ items: [{ ref: 'Chair', copy: { description: 'a wooden chair', price: 100 } }], total: 100 });
    // One lamp before the change and one after: two copies, but still the same product to the warehouse.
    const between = ann('Ann -> AddToCart(AnnCart, Lamp) -> Checkout', 'Ann -> AddToCart(AnnCart, Lamp) -> Checkout\n      Mia -> ChangeProduct(Lamp, 95, "a lamp") -> Catalog');
    expect(order(between).total).toBe(80 + 95 + 100);
    expect(between.views.at(-1)!.state.get('LampStock')!.fields.sold).toBe(2);
  });

  test('products put into a cart by hand are copied like those added by a message', () => {
    const end = (r: ReturnType<typeof ann>) => {
      expect(r.knowledgeViolations).toEqual([]);
      const { items, total } = r.views.at(-1)!.state.get('AnnOrder')!.fields;
      return { items, total };
    };
    const lamp = { ref: 'Lamp', copy: { description: 'a desk lamp', price: 80 } };
    const things = (before: string, story: string) => play('ann-buys', 'ReadyMade')('scenarios for "../shop.pulse" {', `scenarios for "../shop.pulse" {
  scenario ReadyMade {
    run until 10min;
    Supplier Mia;
    Customer Ann;
    Product Lamp { description: "a desk lamp"; price: 80; }
    ${before}
    story Changes at 1min {
      ${story}
    }
  }`);
    const cart = 'Cart AnnCart { customer: Ann; items: [Lamp, Lamp]; }';
    const order = 'Order AnnOrder { cart: AnnCart; address: annHome; status: Accepted; }';
    const change = 'Mia -> ChangeProduct(Lamp, 95, "a lamp") -> Catalog';
    const place = 'Ann -> PlaceOrder(AnnCart, annHome) -> Checkout';
    // There from the start, and made during the story.
    expect(end(things(`${cart}\n${order}`, change))).toEqual({ items: [lamp, lamp], total: 160 });
    expect(end(things('', `new ${cart}\nnew ${order}\n${place}\n${change}`))).toEqual({ items: [lamp, lamp], total: 160 });
  });

  test('a command to a device must be one of its actions, and a repeated story brings nothing into being', () => {
    const energy = (from: string, to: string) => findings(runModel('energy/scenarios/summer-day-goes-wrong.pulse', undefined, (s) => s.replace(from, to)));
    const charge = 'run(-NoonSun.power) -> BigBattery';
    expect(energy(charge, 'run(-2.5, 1d + 13h) -> BigBattery')).toEqual(['run carries wanted; given 2 values']);
    expect(energy(charge, 'run(-2.5) -> PowerExchange')).toContain('run is an action of Battery; PowerExchange is not one');
    expect(energy('Forecaster -> SolarForecast(SameDay) -> Dispatcher', 'PowerExchange -> run(3) -> BigBattery')).toContainEqual(expect.stringContaining('must know Park'));
    expect(energy('story Day1SellsReserve at 8h + 30min', 'story Day1SellsReserve at 8h + 30min every 1d')).toContain('Evening would come into being again each time the story repeats');
  });

  test('a number can be worked out in place, from numbers only', () => {
    const energy = (to: string) => findings(runModel('energy/scenarios/summer-day-goes-wrong.pulse', undefined, (s) => s.replace('ChargeReading(BigBattery, BigBattery.charge, now())', to)));
    expect(energy('ChargeReading(BigBattery, -55, 1d + 14h)')).toEqual([]);
    expect(energy('ChargeReading(BigBattery, -55, 1d + BigBattery)')).toEqual(['ChargeReading.readAt is Time; given a word']);
    expect(energy('ChargeReading(BigBattery, -BigBattery, 1d + 14h)')).toEqual(['ChargeReading.charge is MWh; given a word']);
  });

  test('a forgotten refund is found by a constraint', () => {
    expect(violated(play('returns', 'ParcelIsLost')(/ +Payments -> ReturnMoney\(.*\n/g, ''))).toEqual(['NoGoodsNoMoney/AnnParcel']);
  });

  test('charging something else than the order costs is found by a constraint', () => {
    expect(violated(ann('order: AnnOrder; amount: AnnOrder.total;', 'order: AnnOrder; amount: 250;'))).toContain('ChargedTheTotal/AnnPayment');
  });

  test('a customer nobody confirmed the order to cannot cancel it', () => {
    const r = play('cara-cancels', 'CancelsInTime')('OrderConfirmed(CaraOrder) -> Cara, OrderDesk', 'OrderConfirmed(CaraOrder) -> OrderDesk');
    expect(r.knowledgeViolations.flatMap((v) => v.problems)).toEqual(['names CaraOrder, which nobody told Cara about']);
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
      expect(stock(r, 'SupplyDelivered(10 Lamp)')).toEqual([0, 0, 10, 'InStock']);
      expect(stock(r, 'ItemsReserved')).toEqual([2, 0, 8, 'InStock']);
      expect(stock(r, 'PackOrder')).toEqual([0, 2, 8, 'InStock']);
      expect(stock(r)).toEqual([0, 2, 8, 'InStock']);
    });

    test('every delivery adds to what is left', () => {
      const r = play('ben-is-late', 'MoreLampsArrive')('', '');
      expect(stock(r, 'OrderRefused')).toEqual([0, 1, 0, 'NoneLeft']);
      expect(stock(r, 'SupplyDelivered(5 Lamp)')).toEqual([0, 1, 5, 'InStock']);
      expect(stock(r)).toEqual([0, 2, 4, 'InStock']);
    });

    test('an expired reservation and a stopped order are for sale again; what came back is not', () => {
      expect(stock(play('ben-is-late', 'PaysTooLate')('', ''))).toEqual([0, 0, 10, 'InStock']);
      expect(stock(play('cara-cancels', 'CancelsInTime')('', '')).slice(0, 2)).toEqual([0, 0]);
      expect(stock(play('returns', 'SendsItBackBroken')('', '')).slice(0, 2)).toEqual([0, 1]);
    });

    test('NotOversold: two lamps ordered, one supplied', () => {
      expect(violated(ann('SupplyDelivered(10 Lamp)', 'SupplyDelivered(1 Lamp)'))).toEqual(['NotOversold/LampStock']);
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
      new Order NewOrder { cart: NewCart; address: annHome; }
      new StockShare NewStockShare { order: NewOrder; }
      Checkout -> ReserveItems(NewOrder) -> Warehouse
      Warehouse -> ItemsReserved(NewOrder) -> Checkout`;
      const r = runModel('shop-cases/scenarios/returns.pulse', 'SendsItBackBroken', (s) =>
        s.replace('supplied: [10]', 'supplied: [1]').replace('ReturnsDesk -> RefundRefused(AnnOrder, "broken") -> Ann', again));
      expect(violated(r)).toEqual(['NotOversold/LampStock']);
    });

    test('showing something else than the stock there is, is reported', () => {
      const r = play('ben-is-late', 'LastLamp')('ShowStock(Lamp, LampStock.availability) -> Ben', 'ShowStock(Lamp, InStock) -> Ben');
      expect(problems(r)).toEqual(['says LampStock.availability is InStock; the record says FewLeft']);
    });

    test('nobody can give a calculated value', () => {
      expect(findings(ann('Stock LampStock { product: Lamp; }', 'Stock LampStock { product: Lamp; left: 99; }'))[0]).toMatch(/^is calculated \(sum\(supplied\) - reserved - sold\)/);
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
    expect(formatPulse('story X at 1min { A -> Told(10 Lamp) -> B wait 2s; }')).toBe('story X at 1min { A -> Told(10 Lamp) -> B wait 2s; }\n');
  });
});
