import { describe, expect, test } from 'vitest';
import { compile, scenarioNames } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { parseScenarios, parseSystem } from '../src/language/parser';
import readme from '../README.md?raw';
import { codeFiles, codeLines } from '../src/player/code';
import { HELP } from '../src/player/help';
import { highlight } from '../src/player/highlight';
import { knowledgeTable } from '../src/player/knowledge';
import { modelEntries } from '../src/player/models';
import { renderState } from '../src/player/state';
import { renderStories } from '../src/player/stories';
import { renderLive, renderStatic } from '../src/player/world';
import { allFiles, furniture, modelFiles, unnoticed, runModel, violated } from './helpers';

const models = modelEntries(Object.fromEntries(Object.entries(modelFiles).map(([path, text]) => [path.replace('../src/models/', ''), text])));

/** Minimal stand-in for an SVG element: the views only set attributes and innerHTML. */
function fakeSvg() {
  const live = { innerHTML: '' };
  const reach = { innerHTML: '' };
  return {
    attrs: {} as Record<string, string>,
    innerHTML: '',
    live,
    setAttribute(name: string, value: string) { this.attrs[name] = value; },
    querySelector(selector: string) { return selector === '#world-reach' ? reach : live; },
  };
}

describe('player views', () => {
  test('render recorded state without NaN or missing values', () => {
    // One robot is sent the whole way across, further than it reaches.
    const r = furniture('part-is-on-the-other-side', undefined, (x) => x.replace('Transfer(lowerCnc.end, central.end)', 'Transfer(lowerCnc.end, Stack01)'));
    const far = r.violations.find((v) => v.constraint === 'WithinReach')!.start.time;
    const world = fakeSvg();
    renderStatic(r, world as unknown as SVGSVGElement);
    for (const t of [-1, 0, 24.8, 100, far, 300]) {
      renderLive(r, world as unknown as SVGSVGElement, t);
      expect(world.live.innerHTML).not.toMatch(/NaN|undefined/);
    }
    expect(world.attrs.viewBox).toMatch(/^-?\d/);
    renderLive(r, world as unknown as SVGSVGElement, far);
    expect(world.live.innerHTML).toContain('WithinReach');
  });
});

const element = () => ({ clientWidth: 900, clientHeight: 640, innerHTML: '', setAttribute() {} });

describe('views for any model', () => {
  test('every model is listed', () => {
    expect(models.map((m) => m.label)).toEqual(['arm-cell/arm-is-stopped', 'arm-cell/part-is-stored', 'arm-cell/the-pipe-cracks', 'energy/summer-day-goes-wrong', ...['cabinet-is-shipped', 'part-is-on-the-other-side', 'parts-are-stored', 'parts-go-wrong'].map((f) => `furniture/${f}`), 'healthcare/ben-is-ill-for-three-weeks', 'reserve/the-call-outlasts-the-charge', 'shop/ann-buys', 'shop/last-lamp', 'shop/order-is-cancelled', 'shop/price-goes-up', 'shop/returns', 'shop/second-card', 'site-battery/the-evening-peak', 'site-battery/the-frequency-drops']);
  });
  for (const m of models) {
    for (const name of scenarioNames(m.sources)) {
      test(`${m.label} ${name}: data flow and state draw`, () => {
        const run = simulate(compile(m.sources, name));
        const svg = element();
        renderStories(run, svg as unknown as SVGSVGElement, run.until / 2);
        // A module for each has a card for each: `Monitor[North]`.
        for (const module of run.model.modules.values()) expect(svg.innerHTML).toContain(module.per ? `<title>${module.name}[` : `<title>${module.name}</title>`);
        const el = element();
        renderState(run, el as unknown as HTMLElement, run.until / 2);
        expect(el.innerHTML).toContain('<table>');
        expect(svg.innerHTML + el.innerHTML).not.toMatch(/NaN|undefined/);
      });
    }
  }

  describe('a system with devices', () => {
    const run = unnoticed();
    const draw = (time: number) => {
      const svg = element();
      renderStories(run, svg as unknown as SVGSVGElement, time);
      return svg.innerHTML;
    };

    test('a message stays lit while devices work, until the next one', () => {
      const order = run.messages.find((m) => m.type === 'Transfer' && m.to === 'WarehouseRobot1')!;
      expect(run.events.some((e) => e.kind === 'action' && e.time > order.time)).toBe(true);
      const device = run.events.find((e) => e.kind === 'action' && e.time > order.time)!;
      const said = run.events.filter((e) => e.message !== undefined && e.time <= device.time).at(-1)!;
      expect(draw(device.time)).toContain(`class="sm">${run.messages[said.message!].type}<`);
    });

    test('devices stand where the diagram puts them; what a device does unasked has no line', () => {
      const html = draw(run.messages.find((m) => m.type === 'takeAway')!.time);
      expect(html).toContain('>Olaf</text>');
      expect(html).toMatch(/class="sm">takeAway</);
      expect(html).not.toContain('Olaf – Olaf');
      expect(html).toContain('>WarehouseRobot1</text>');
      expect(html).not.toMatch(/NaN|undefined/);
    });

    test('the state view shows the copy that is wrong, and keeps physical things with the world', () => {
      const el = { innerHTML: '' };
      renderState(run, el as HTMLElement, 112);
      expect(el.innerHTML).toMatch(/class="[^"]*drift" title="StoredPart\[Left01\]\.believedAt"><span>R2S1<\/span> <small>modelled world: none/);
      expect(el.innerHTML.match(/<h3>The modelled world<\/h3>.*?<\/section>/s)![0]).toContain('Left01');
    });
  });

  describe('a system with stories', () => {
    const run = runModel('shop-cases/scenarios/ann-buys.pulse', 'AnnBuysThreeThings');
    const draw = (time: number, last?: number) => {
      const svg = element();
      renderStories(run, svg as unknown as SVGSVGElement, time, [], last);
      return svg.innerHTML;
    };
    const when = (type: string) => run.messages.find((m) => m.type === type)!.time;
    /** The message itself; what it changes comes right after it, at the same time. */
    const said = (type: string): [number, number] => { const m = run.messages.find((x) => x.type === type)!; return [m.time, m.sent]; };
    const text = (html: string) => html.replace(/<title>.*?<\/title>/gs, '').replace(/<[^>]+>/g, '');

    test('shows the people by name, not the world', () => {
      const html = draw(0);
      for (const person of ['Ann', 'Mia']) expect(html).toContain(`>${person}</text>`);
      expect(html).not.toContain('(modelled)');
    });

    test('only the message of the moment is lit, with its values', () => {
      const html = draw(...said('AskForPayment'));
      expect(html.match(/<path class="now"[^>]*marker-end/g)).toHaveLength(1);
      expect(text(html)).toMatch(/AskForPaymentorderid AnnOrderamount260/);
      expect(text(html)).not.toContain('ItemsReserved');
      expect(text(draw(...said('ShowProduct')))).toMatch(/ShowProductproductid Lampprice80/);
      expect(text(draw(...said('ShowStock')))).toMatch(/ShowStockproductid Lamp.*availabilityInStock/);
      expect(text(draw(...said('SendInvoice')))).toMatch(/SendInvoiceorderAnnOrder.*itemsLamp ×2, Chair/); // the whole order, not its id
    });

    const state = (time: number, last?: number) => {
      const el = { innerHTML: '' };
      renderState(run, el as HTMLElement, time, last);
      return el.innerHTML;
    };
    const row = (html: string, thing: string) => html.match(new RegExp(`<tr class="([^"]*)"><th class="row">${thing}</th>(.*?)</tr>`))!;
    const cells = (html: string, thing: string) => [...row(html, thing)[2].matchAll(/<td class="([^"]*)"[^>]*><span>(.*?)<\/span>/g)].map((m) => (m[1] ? `[${m[2]}]` : m[2]));

    test('the state view has a row per thing, under the module that writes it, and marks what the message changed', () => {
      const html = state(when('ItemsReserved'));
      expect(cells(html, 'LampStock')).toEqual(['Lamp', '10', '[0 → 2]', '0', '[10 → 8]', 'InStock']);
      expect(cells(html, 'ChairStock')).toEqual(['Chair', '3', '[0 → 1]', '0', '[3 → 2]', '[InStock → FewLeft]']);
      expect(cells(html, 'Lamp')).toEqual(['a desk lamp', '80']);
      expect(cells(html, 'AnnOrder')).toEqual(['AnnCart', 'Ann\'s home', 'Lamp ×2, Chair', '260']);
      expect(html.match(/<h3>OrderDesk<\/h3>.*?<\/section>/s)![0]).toContain('Placed'); // it writes the status
      expect(html.match(/<h3>Warehouse<\/h3>.*?<\/section>/s)![0]).toContain('LampStock');
      expect(cells(state(when('AskForPayment')), 'LampStock')).toEqual(['Lamp', '10', '2', '0', '8', 'InStock']);
    });

    test('the state view points at the thing the message names, and shows nothing before it exists', () => {
      const html = state(...said('ItemsReserved'));
      expect(row(html, 'AnnOrder')[1]).toBe('named');
      expect(row(state(when('ItemsReserved')), 'AnnStockShare')[1]).toBe('named'); // the share it reserves, a step later
      expect(html).not.toContain('AnnPayment');
      const added = run.events.find((e) => e.born?.name === 'Lamp')!;
      const start = state(added.time, added.index); // Catalog adds the lamp Mia supplies
      expect(cells(start, 'Lamp')).toEqual(['[a desk lamp]', '[80]']);
      expect(start).not.toMatch(/Chair|LampStock|AnnCart/);
      expect(start).toContain('<h3>Warehouse</h3><p class="muted">nothing yet</p>');
    });

    test('the state view turns a thing red while it breaks a constraint', () => {
      const sold = runModel('shop-cases/scenarios/ann-buys.pulse', 'AnnBuysThreeThings', (s) => s.replace('SupplyDelivered(Lamp, 10)', 'SupplyDelivered(Lamp, 1)'));
      const el = { innerHTML: '' };
      renderState(sold, el as HTMLElement, sold.messages.find((m) => m.type === 'ItemsReserved')!.time);
      expect(row(el.innerHTML, 'LampStock')[1]).toBe('broken');
    });

    test('the knowledge table says how much each module has to know', () => {
      const html = knowledgeTable(runModel('furniture/scenarios/cabinet-is-shipped.pulse'));
      const loads = [...html.matchAll(/<th title="[^"]*">(\w+)<div class="load">(.*?)<\/div><small>knows (\d+) of (\d+)<br>/g)];
      expect(loads.map((m) => [m[1], Number(m[3])])).toEqual([['SetCatalog', 2], ['Palletization', 6], ['Warehouse', 5], ['Machining', 8], ['Shipping', 4]]);
      expect(loads.every((m) => m[2].split('class="on"').length - 1 === Number(m[3]))).toBe(true);
    });

    describe('the knowledge table: topics and their things by module, with field names', () => {
      const modules = [...run.model.modules.keys()];
      const cell = (html: string, row: string, module: string) => {
        const cells = [...html.match(new RegExp(`<tr[^>]*><th class="row[^"]*"[^>]*><small>\\w+</small> ${row}</th>(.*?)</tr>`, 's'))![1].matchAll(/<td.*?<\/td>/gs)].map((m) => m[0]);
        return cells[modules.indexOf(module)];
      };
      const broken = (from: string, to: string) => knowledgeTable(runModel('shop-cases/scenarios/ann-buys.pulse', 'AnnBuysThreeThings', (s) => s.replace(from, to)));

      test('who knows a topic and why, who writes, who reads', () => {
        const html = knowledgeTable(run);
        expect(cell(html, 'CardPayment', 'Payments')).toContain('class="knows"');
        expect(text(cell(html, 'CardPayment', 'Checkout'))).toBe('→ AskForPayment← PaymentSecured→ StopPayment'); // the last one is listed, and played in other scenarios
        expect(cell(html, 'CardPayment', 'Checkout')).toContain('<span class="unused">→ StopPayment</span>');
        expect(cell(html, 'Orders', 'Payments')).toBe('<td></td>'); // only ever gets an order's id
        expect(cell(html, 'Product', 'Catalog')).toContain('<span class="writes">writes: description, price</span>');
        expect(cell(html, 'Product', 'Checkout')).toContain('<span class="reads">reads: price</span>');
        expect(text(cell(html, 'Order', 'OrderDesk'))).toBe('status: Placed → Accepted → Packed → Shipped'); // the invoice is the copy it was sent
        expect(text(cell(html, 'StockShare', 'OrderDesk'))).toBe(''); // it sends PackOrder; Warehouse writes
        expect(text(cell(html, 'Parcel', 'DeliveryCompany'))).toBe('status: Packed → OnTheWay → Delivered');
        expect(text(cell(html, 'Stock', 'Warehouse'))).toBe('writes: suppliedcalculates: reserved, sold from StockShare.statuscalculates: left, availabilityreads: product id');
        expect(text(cell(html, 'Order', 'Checkout'))).toBe('writes: addresscalculates: items from Cart.itemscalculates: totalreads: cart id');
        expect(html).not.toContain('class="outside"');
      });

      test("what a module reads of somebody else's, or must know without knowing it, is red", () => {
        // Sent only which order, OrderDesk puts Checkout's order on the invoice.
        const reads = broken('message OrderConfirmed { order: Order; }', 'message OrderConfirmed { order: id Order; }');
        expect(cell(reads, 'Order', 'OrderDesk')).toContain("<span class=\"outside\">reads, somebody else's: cart, address, items, total</span>");
        const knows = broken('knows: Products, Orders, Warehousing, Delivery;', 'knows: Orders, Warehousing;');
        expect(cell(knows, 'Delivery', 'Warehouse')).toMatch(/class="outside".*must know/);
        expect(cell(knows, 'Product', 'Warehouse')).toMatch(/class="outside".*must know id Product/);
      });
    });

    test('before the first message nobody talks, and only the people are there', () => {
      expect(draw(-1)).not.toContain('class="now"');
      const start = state(-1);
      expect(draw(-1)).toContain('>Ann</text>');
      expect(start).not.toContain('Ann');
      expect(start).not.toContain('Lamp');
      expect(start).not.toContain('recent');
    });

    test('cards stand where the layout file puts them', () => {
      const html = draw(-1);
      const [, x, y, w, h] = html.match(/data-module="Checkout"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/)!.map(Number);
      const [across, down] = run.model.places.get('Checkout')!;
      expect((x + w / 2) / 9).toBeCloseTo(across, 1);
      expect((y + h / 2) / 6.4).toBeCloseTo(down, 1);
    });

    test('the payment provider is shown how much, not the order', () => {
      const played = runModel('shop/scenarios/ann-buys.pulse', 'AnnBuys');
      const svg = element();
      renderStories(played, svg as unknown as SVGSVGElement, played.messages.find((m) => m.type === 'HoldMoney')!.time, [], played.messages.find((m) => m.type === 'HoldMoney')!.sent);
      const box = text(svg.innerHTML).split('HoldMoney').at(-1)!;
      expect(box).toContain('total180 EUR');
      expect(box).not.toContain('Order.total');
      expect(box).not.toContain('AnnOrder');
      // The provider makes the payment right after that, a step of its own, from what Checkout told it.
      const made = played.events.find((e) => e.born?.name === 'AnnPayment')!;
      renderStories(played, svg as unknown as SVGSVGElement, made.time, [], made.index);
      expect(text(svg.innerHTML).split('new Payment').at(-1)).toMatch(/^ AnnPayment from HoldMoneytotal180 EURuntil10:31 \+ 7s$/);
      expect(svg.innerHTML).not.toContain('marker-end'); // nothing is sent
      expect(svg.innerHTML).toMatch(/data-module="PaymentProvider"><rect[^>]*stroke="#3fd0c9"/);
      // Nor does it look as if the provider answered with all it has on record: an id is all that is sent.
      renderStories(played, svg as unknown as SVGSVGElement, played.messages.find((m) => m.type === 'MoneyHeld')!.time, [], played.messages.find((m) => m.type === 'MoneyHeld')!.sent);
      expect(text(svg.innerHTML).split('MoneyHeld').at(-1)).toMatch(/^paymentid AnnPayment$/);
      const toProvider = played.messages.filter((m) => [m.from, m.to].includes('PaymentProvider'));
      expect(JSON.stringify(toProvider)).not.toContain('AnnOrder');
    });

    test('a module uses only what it holds: no line to the data of another, and an order is made of the cart it was sent', () => {
      expect(draw(-1)).not.toMatch(/<title>\w+ reads /);
      expect(text(draw(...said('AddToCart')))).toMatch(/productid Lamp$/);
      const made = run.events.find((e) => e.born?.name === 'AnnOrder')!;
      const ordered = draw(made.time, made.index);
      expect(text(ordered)).toMatch(/new Order AnnOrdercartAnnCartaddress&quot;Ann's home&quot;$/);
      expect(ordered).not.toContain('marker-end'); // an arrow is a message, and nothing is sent here
    });

    // Cards differ in size with what a scenario puts in them, so every scenario is checked, in wide and narrow panes.
    const all = models.filter((m) => m.label.startsWith('shop/')).flatMap((m) => scenarioNames(m.sources).map((name) => ({ label: `${m.label} ${name}`, sources: m.sources, name })));
    test.each(all)('$label: no line and no message box over a module', ({ sources, name }) => {
      const played = simulate(compile(sources, name));
      const wrong = new Set<string>();
      for (const [clientWidth, clientHeight] of [[1540, 620], [800, 610], [600, 560]]) for (const m of played.messages) {
        const svg = Object.assign(element(), { clientWidth, clientHeight });
        renderStories(played, svg as unknown as SVGSVGElement, m.time);
        const html = svg.innerHTML;
        const cards = [...html.matchAll(/data-module="(\w+)"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(([, card, ...n]) => ({ card, n: n.map(Number) }));
        const [bx, by, bw, bh] = html.match(/<g class="now"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/)!.slice(1).map(Number);
        for (const { card, n: [x, y, w, h] } of cards) if (bx < x + w && x < bx + bw && by < y + h && y < by + bh) wrong.add(`${m.type} over ${card}`);
        const lines = [...html.matchAll(/<path d="M([\d.]+),([\d.]+) L([\d.]+),([\d.]+)"[^>]*><title>(\w+) (?:–|reads [\w, ]+ from) (\w+)/g)];
        expect(lines.length).toBeGreaterThan(4);
        for (const [, x1, y1, x2, y2, a, b] of lines) for (const { card, n: [x, y, w, h] } of cards) {
          if (card === a || card === b) continue;
          for (let f = 0; f <= 1; f += 0.005) { const px = +x1 + (+x2 - +x1) * f, py = +y1 + (+y2 - +y1) * f; if (px > x && px < x + w && py > y && py < y + h) wrong.add(`${a}-${b} behind ${card}`); }
        }
      }
      expect([...wrong]).toEqual([]);
    });
  });
});

const helpPage = (title: string) => HELP.find((p) => p.title === title)!.page;
const plain = (s: string) => s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

test('the help and the README name the same elements of the language', () => {
  const inHelp = [...helpPage('Language').matchAll(/<th>(.+?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
  const table = readme.slice(readme.indexOf('## The elements of the language'), readme.indexOf('## The runtime'));
  expect([...table.matchAll(/^\| (`.+?`) \|/gm)].map((m) => m[1].replaceAll('`', ''))).toEqual(inHelp);
});

test('the examples in the help are valid Pulse', () => {
  const code = Object.fromEntries([...helpPage('Language').matchAll(/<th><i>(\w+)<\/i><\/th>.*?<code>(.*?)<\/code>/g)].map((m) => [m[1], plain(m[2]).replace('…', '')]));
  const known = ['entity', 'lifecycle', 'message'].map((k) => code[k]).join('\n');
  expect(() => parseSystem(`system X { ${code.knowledge} knowledge K { ${known} } ${code.device} ${code.module} ${code.constraint} }`)).not.toThrow();
  const [lines, stories] = [...helpPage('Data flow').matchAll(/<pre>([^]*?)<\/pre>/g)].map((m) => plain(m[1]));
  expect(() => parseScenarios(`scenarios for "../x.pulse" { ${code.scenario} scenario S { run until 1h; ${stories} ${code.story.replace('{', '{ ' + lines)} } }`)).not.toThrow();
});

test('the scene in the help is played by both stories, and the README has the same', () => {
  const shared = [...helpPage('Data flow').matchAll(/<pre>([^]*?)<\/pre>/g)].map((m) => plain(m[1])).at(-1)!;
  expect(readme).toContain(shared);
  const [scene, stories] = shared.split('\n\n');
  const system = `system Shop {
    knowledge Goods { entity Product; }
    knowledge Holding {
      knows: Goods;
      entity Packing { items: List<Product>; }
      message HoldItems { items: List<Product>; }
      message ItemsHeld { packing: id Packing; }
    }
    knowledge Orders {
      knows: Goods;
      entity Customer;
      entity Cart { items: List<Product>; }
      entity Order { cart: Cart; }
      message PlaceOrder { cart: Cart; }
    }
    module Checkout { knows: Goods, Orders, Holding; writes: Order; receives: PlaceOrder, ItemsHeld; sends: HoldItems; }
    module Warehouse { knows: Goods, Holding; writes: Packing; receives: HoldItems; sends: ItemsHeld; }
  }`;
  const scenario = `scenario Both { run until 1d; Customer Ann; Customer Ben; Product Lamp;
    Cart AnnCart { items: [Lamp]; } Cart BenCart { items: [Lamp]; } ${stories} }`;
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { '../x.pulse': system, 's.pulse': `scenarios for "../x.pulse" { ${scene} ${scenario} }` } }));
  expect(run.model.problems).toEqual([]);
  expect(run.knowledgeViolations).toEqual([]);
  expect(run.events.filter((e) => e.kind === 'message').length).toBe(6);
  for (const made of ['AnnOrder', 'AnnPacking', 'BenOrder', 'BenPacking']) expect(JSON.stringify(run.events)).toContain(made);
});

test('the simple examples in the help run as it says, and the README has the same', () => {
  const code = [...helpPage('Examples').matchAll(/<pre>([^]*?)<\/pre>/g)].map((m) => plain(m[1]));
  for (const c of code) expect(readme).toContain(c);
  const play = (system: string, scenario: string) =>
    simulate(compile({ scenarioFile: 's.pulse', files: { '../x.pulse': system, 's.pulse': `scenarios for "../x.pulse" { ${scenario} }` } }));
  const [cafe, latte, restaurant, window, locker, parcel] = code;

  expect(play(cafe, latte).model.problems.map((f) => `${f.subject} ${f.detail}`)).toEqual(['Barista must know Sales: OrderPaid']);
  const better = play(cafe.replace('message OrderPaid { order: Order; }', '').replaceAll('OrderPaid', 'MakeDrink').replace('message DrinkReady', 'message MakeDrink { drink: Drink; } message DrinkReady'), latte.replace('OrderPaid(AnnOrder)', 'MakeDrink(AnnOrder.drink)'));
  expect(better.model.problems).toEqual([]);

  expect(violated(play(restaurant, window))).toEqual(['NotBookedTwice/AnnBooking', 'NotBookedTwice/BenBooking']);
  expect(violated(play(restaurant, window.replaceAll('22h', '23h').replaceAll('20h', '21h')))).toEqual([]);
  // Two bookings through the same module clash too.
  expect(violated(play(restaurant, window.replaceAll('FrontDesk', 'Website')))).toEqual(['NotBookedTwice/AnnBooking', 'NotBookedTwice/BenBooking']);
  expect(play(restaurant, window).model.problems.map((f) => `${f.subject} ${f.detail}`)).toEqual(['Website writes Booking, but FrontDesk already does']);

  expect(violated(play(locker, parcel))).toEqual(['PickedUpIsGone/AnnDelivery']);
  expect(play(locker, parcel).model.problems).toEqual([]);
  // The service never looks into a box: that is the point of the example.
  expect(play(locker, parcel).knowledgeViolations).toEqual([]);
  expect(violated(play(locker, parcel.replace('Ann -> PullTooHard() -> Box7', 'Ann -> PullOpen() -> Box7\n    Ann -> TakeOut() -> Box7\n    Ann -> PushShut() -> Box7')))).toEqual([]);
});

test('the code view shows the files of a model, line by line', () => {
  for (const m of models) {
    const files = codeFiles(m.sources);
    const starts = ['furniture/cabinet-is-shipped', 'furniture/parts-go-wrong'].includes(m.label) ? ['start', 'start2']
      : ['shop/ann-buys', 'shop/last-lamp', 'shop/second-card'].includes(m.label) ? ['start'] : [];
    expect(files.map((f) => f.what)).toEqual(['system', 'scenarios', ...starts, 'layout']);
    for (const { text } of files) expect(plain(codeLines(text).replace(/<[^>]*>/g, ''))).toBe(text);
  }
  // Each message knows the line that says it.
  const source = allFiles['../src/models/shop-cases/scenarios/ann-buys.pulse'].split('\n');
  const run = runModel('shop-cases/scenarios/ann-buys.pulse', 'AnnBuysThreeThings');
  for (const e of run.events) if (e.kind === 'message') expect(source[e.line! - 1]).toContain(run.messages[e.message!].type);
});

test('messages of the same moment are shown one at a time', () => {
  const run = runModel('furniture/scenarios/cabinet-is-shipped.pulse', 'CabinetIsShipped');
  const said = run.events.filter((e) => e.kind === 'message');
  const pairs = said.slice(1).flatMap((e, k) => (said[k].time === e.time ? [[said[k], e]] : []));
  expect(pairs.length).toBeGreaterThan(0);
  for (const [first, second] of pairs) {
    const drawn = [first, second].map((e) => {
      const svg = { innerHTML: '', setAttribute() {}, clientWidth: 900, clientHeight: 640 };
      renderStories(run, svg as unknown as SVGSVGElement, e.time, [], e.index);
      return svg.innerHTML.match(/class="sm">(\w+)</)?.[1];
    });
    expect(drawn).toEqual([first, second].map((e) => run.messages[e.message!].type));
  }
});

test('colouring code leaves its text as it was', () => {
  for (const source of Object.values(modelFiles)) expect(plain(highlight(source).replace(/<\/?span[^>]*>/g, ''))).toBe(source);
  expect(highlight('module Till { knows: Sales; }')).toContain('<span class="pulse-declare">module</span> <span class="pulse-type">Till</span>');
  // Things of the world have a colour of their own, wherever they are named; modules, types and messages share one.
  const story = 'Customer Ann;\nnew Cart AnnCart by Checkout from AddToCart { customer: Ann; }\nchange AnnCart by Checkout from AddToCart;\nAnn -> AddToCart(AnnCart) -> Checkout, Ann';
  const colours = new Map([...highlight(story).matchAll(/pulse-(\w+)">([A-Za-z]\w*)</g)].map(([, kind, word]) => [word, kind]));
  expect(Object.fromEntries(colours)).toEqual({ Customer: 'type', Ann: 'thing', new: 'control', Cart: 'type', AnnCart: 'thing', by: 'control', Checkout: 'type', from: 'control', AddToCart: 'type', customer: 'field', change: 'control' });
});
