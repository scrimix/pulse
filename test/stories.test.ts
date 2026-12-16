// Stories (`A -> Message(…) -> B`): what the checks say when a line is wrong.
import { describe, expect, test } from 'vitest';
import { knowledgeMatrix } from '../src/core/report';
import { formatPulse } from '../src/language/format';
import { compile } from '../src/core/compile';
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
    expect(end(things('', `${cart}\n${order}\n${place}\n${change}`))).toEqual({ items: [lamp, lamp], total: 160 });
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
    expect(energy('ChargeReading(BigBattery, -55, 1d + BigBattery)')).toEqual(['ChargeReading.readAt is Number; given a word']);
    expect(energy('ChargeReading(BigBattery, -BigBattery, 1d + 14h)')).toEqual(['ChargeReading.charge is Number; given a word']);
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
    /** [reserved, sold, left, availability] right after the first event whose label has this text. */
    const stock = (r: ReturnType<typeof ann>, after?: string) => {
      const view = after ? r.views[r.events.find((e) => e.label.includes(after))!.index] : r.views.at(-1)!;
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
      expect(r.events[r.violations[0].start.moment].label).toContain('ItemsReserved(BenOrder)');
      expect(r.events[r.violations[0].end!.moment].label).toContain('SupplyDelivered(5 Lamp)');
    });

    test('NotOversold: a broken lamp that came back is not sold again', () => {
      const again = `ReturnsDesk -> RefundRefused(AnnOrder, "broken") -> Ann
      Cart NewCart { customer: Ann; }
      Ann -> AddToCart(NewCart, Lamp) -> Checkout
      Order NewOrder { cart: NewCart; address: annHome; }
      StockShare NewStockShare { order: NewOrder; }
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
