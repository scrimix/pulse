// Stories (`A -> Message(…) -> B`): what the checks say when a line is wrong.
import { describe, expect, test } from 'vitest';
import { knowledgeMatrix } from '../src/core/report';
import { formatPulse } from '../src/language/format';
import { runModel, violated } from './helpers';

const play = (file: string, scenario: string) => (from: string | RegExp, to: string) => runModel(`shop/sketch3/scenarios/${file}.pulse`, scenario, (s) => s.replace(from, to));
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
    // Checkout adds up the prices Catalog keeps; Warehouse counts the items in Checkout's orders.
    expect(outside(ann('writes: Cart, Order;\n    reads: Product;', 'writes: Cart, Order;'))).toEqual(['Checkout: reads Lamp.price = 80, outside its knowledge; reads Chair.price = 100, outside its knowledge']);
    for (const module of ['Warehouse', 'OrderDesk']) { // OrderDesk copies them to the invoice
      expect(outside(ann(new RegExp(`(module ${module} \\{[^}]*)reads: Order;`), '$1')).join()).toContain(`${module}: reads AnnOrder.items = `);
    }
    // Catalog cannot quote the stock Warehouse keeps.
    expect(outside(ann('ShowProduct(Lamp, Lamp.price, Lamp.description)', 'ShowProduct(Lamp, LampStock.left, Lamp.description)'))[0]).toContain('reads LampStock.left = 10, outside its knowledge');
  });

  test('a diagram names modules that exist, and leaves none out', () => {
    expect(findings(ann('Catalog at (29, 72);', 'Catalogue at (29, 72);'))).toEqual(['has a place in the diagram but does not exist', 'has no place in the diagram']);
    expect(() => ann('Catalog at (29, 72);', 'Catalog at (29, 160);')).toThrow(/two numbers from 0 to 100/);
  });

  test('an order keeps its items when the cart changes after ordering', () => {
    const r = ann('Checkout -> ReserveItems(AnnOrder) -> Warehouse', 'Checkout -> ReserveItems(AnnOrder) -> Warehouse\n      Ann -> AddToCart(AnnCart, Chair) -> Checkout');
    const end = r.views.at(-1)!.state;
    expect(end.get('AnnCart')!.fields.items).toHaveLength(4);
    expect(end.get('AnnOrder')!.fields.items).toHaveLength(3);
    expect(end.get('AnnOrder')!.fields.total).toBe(260);
    expect(end.get('ChairStock')!.fields.sold).toBe(1);
  });

  test('a message requires the knowledge it belongs to', () => {
    expect(findings(ann('PaymentSecured(AnnOrder) -> Checkout', 'PaymentSecured(AnnOrder) -> Checkout, Warehouse'))).toEqual(['must know CardPayment: PaymentSecured']);
  });

  test('an id requires nothing more; the whole thing requires knowing what is in it', () => {
    expect(findings(ann('', ''))).toEqual([]);
    expect(findings(ann('message HoldMoney { order: id Order;', 'message HoldMoney { order: Order;'))).toContain('must know Orders: HoldMoney carries Order, HoldMoney carries Cart, HoldMoney carries Customer');
  });

  test('looking inside by reading data requires the knowledge too', () => {
    expect(findings(ann('module Payments { knows: CardPayment; }', 'module Payments { knows: CardPayment; reads: Order; }'))).toEqual(['must know Orders: reads Order']);
  });

  test('the writer of a thing must take part in the message that changes it', () => {
    expect(findings(ann('SupplyDelivered(3 Chair) -> Warehouse', 'SupplyDelivered(3 Chair) -> Catalog'))).toContain('Warehouse writes it but does not send or hear SupplyDelivered');
  });

  test('two modules cannot write the same thing', () => {
    expect(findings(ann('writes: Payment;', 'writes: Payment, Product;'))).toContain('writes Product, but Catalog already does');
  });

  test('a message about an order changes what belongs to the order: its payment, its reservation', () => {
    const end = ann('', '').views.at(-1)!.state;
    expect([end.get('AnnPayment')!.fields.money, end.get('AnnReservation')!.fields.items]).toEqual(['Taken', 'Shipped']);
  });

  test('the report shows what each module wrote and read', () => {
    const rows = knowledgeMatrix(ann('', ''));
    const used = (module: string, item: string) => rows.find((r) => r.module === module && r.item === item)!.used;
    expect(used('Warehouse', 'Stock')).toEqual(['Stock.availability', 'Stock.product', 'Stock.supplied']);
    expect(used('Checkout', 'Product')).toEqual(['Product.price']);
  });

  test('an order costs what its items cost when it is placed', () => {
    const total = (r: ReturnType<typeof ann>) => r.views.at(-1)!.state.get('AnnOrder')!.fields.total;
    expect(total(ann('', ''))).toBe(260);
    expect(total(play('ann-buys', 'PriceChanges')('', ''))).toBe(120);
    const later = ann('      wait 4h;\n', '      wait 4h;\n      Mia -> ChangePrice(Lamp, 95) -> Catalog\n');
    expect([later.views.at(-1)!.state.get('Lamp')!.fields.price, total(later)]).toEqual([95, 260]);
    expect(later.views.at(-1)!.state.get('AnnOrder')!.fields.prices).toEqual([80, 80, 100]); // the invoice still adds up
  });

  test('a forgotten refund is found by a constraint', () => {
    expect(violated(play('shop-fails', 'ParcelIsLost')('      Payments -> ReturnMoney(AnnOrder, AnnPayment.amount) -> PaymentProvider\n', ''))).toEqual(['NoGoodsNoMoney/AnnParcel']);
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
    expect(violated(r)).toContain('ShippedIsPaid/AnnReservation');
  });

  test('a message at the wrong moment is a lifecycle problem', () => {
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
      expect(stock(play('cara-cancels', 'ReturnsItBroken')('', '')).slice(0, 2)).toEqual([0, 1]);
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
      const again = `OrderDesk -> RefundRefused(CaraOrder, "broken") -> Cara
      Cart NewCart { customer: Cara; }
      Cara -> AddToCart(NewCart, Lamp) -> Checkout
      Order NewOrder { cart: NewCart; address: caraHome; }
      Reservation NewReservation { order: NewOrder; }
      Checkout -> ReserveItems(NewOrder) -> Warehouse
      Warehouse -> ItemsReserved(NewOrder) -> Checkout`;
      const r = runModel('shop/sketch3/scenarios/cara-cancels.pulse', 'ReturnsItBroken', (s) =>
        s.replace(/SupplyDelivered\(\d+ Lamp\)/, 'SupplyDelivered(1 Lamp)').replace('OrderDesk -> RefundRefused(CaraOrder, "broken") -> Cara', again));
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
