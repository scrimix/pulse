import { describe, expect, test } from 'vitest';
import { compile, scenarioNames } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { renderDataflow } from '../src/player/dataflow';
import { knowledgeTable } from '../src/player/knowledge';
import { models } from '../src/player/models';
import { renderState } from '../src/player/state';
import { renderLive, renderStatic } from '../src/player/world';
import { run, runModel } from './helpers';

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
    const r = run();
    const world = fakeSvg();
    renderStatic(r, world as unknown as SVGSVGElement);
    for (const t of [0, 24.8, 200, 330, 400, 600]) {
      renderLive(r, world as unknown as SVGSVGElement, t);
      expect(world.live.innerHTML).not.toMatch(/NaN|undefined/);
    }
    expect(world.attrs.viewBox).toMatch(/^-?\d/);
    renderLive(r, world as unknown as SVGSVGElement, 330);
    expect(world.live.innerHTML).toContain('ArmReach');
  });
});

const element = () => ({ clientWidth: 900, clientHeight: 640, innerHTML: '', setAttribute() {} });

describe('views for any model', () => {
  test('every model is listed', () => {
    expect(models.map((m) => m.label)).toEqual(['furniture/furniture-line', 'energy/ann-and-ben-deliver', 'energy/ben-cooks', 'healthcare/ben-is-ill-for-three-weeks', ...['ann-buys', 'ben-is-late', 'cara-cancels', 'dan-cannot-pay', 'shop-fails'].map((f) => `shop/sketch3/${f}`)]);
  });
  for (const m of models) {
    for (const name of scenarioNames(m.sources)) {
      test(`${m.label} ${name}: data flow and state draw`, () => {
        const run = simulate(compile(m.sources, name));
        const svg = element();
        renderDataflow(run, svg as unknown as SVGSVGElement, run.until / 2);
        for (const module of run.model.modules.keys()) expect(svg.innerHTML).toContain(`<title>${module}</title>`);
        if (!run.model.flows.length) for (const item of run.model.knowledge.keys()) expect(svg.innerHTML).toContain(item.slice(0, 6));
        const el = element();
        renderState(run, el as unknown as HTMLElement, run.until / 2);
        expect(el.innerHTML).toContain('<table>');
        expect(svg.innerHTML + el.innerHTML).not.toMatch(/NaN|undefined/);
      });
    }
  }

  test('a read outside declared knowledge is drawn orange, not red: Palletization watches the storage', () => {
    const m = models.find((x) => x.label === 'furniture/furniture-line')!;
    const run = simulate(compile(m.sources, 'PalletizationWatchesStorage'));
    const svg = element();
    renderDataflow(run, svg as unknown as SVGSVGElement, run.until);
    expect(svg.innerHTML).toMatch(/stroke="#ff9f43"[^>]*marker-end="url\(#df-bad\)"/);
    expect(svg.innerHTML).not.toContain("#ff5d5d");
  });

  describe('a system with stories', () => {
    const run = simulate(compile(models.find((x) => x.label === 'shop/sketch3/ann-buys')!.sources, 'AnnBuysThreeThings'));
    const draw = (time: number) => {
      const svg = element();
      renderDataflow(run, svg as unknown as SVGSVGElement, time);
      return svg.innerHTML;
    };
    const when = (type: string) => run.messages.find((m) => m.type === type)!.time;
    const text = (html: string) => html.replace(/<title>.*?<\/title>/gs, '').replace(/<[^>]+>/g, '');

    test('shows the people by name, not the world', () => {
      const html = draw(0);
      for (const person of ['Ann', 'Mia']) expect(html).toContain(`>${person}</text>`);
      expect(html).not.toContain('(modelled)');
    });

    test('only the message of the moment is lit, with its values', () => {
      const html = draw(when('AskForPayment'));
      expect(html.match(/<path class="now"[^>]*marker-end/g)).toHaveLength(1);
      expect(text(html)).toMatch(/AskForPaymentorderid AnnOrder.*itemsLamp ×2, Chair.*amount260/);
      expect(text(html)).not.toContain('ItemsReserved');
      expect(text(draw(when('ShowProduct')))).toMatch(/ShowProductproductid Lamp.*price80.*a desk lamp/);
      expect(text(draw(when('ShowStock')))).toMatch(/ShowStockproductid Lamp.*availabilityInStock/);
      expect(text(draw(when('SendInvoice')))).toMatch(/SendInvoiceorderAnnOrder.*itemsLamp ×2, Chair/); // the whole order, not its id
    });

    const state = (time: number) => {
      const el = { innerHTML: '' };
      renderState(run, el as HTMLElement, time);
      return el.innerHTML;
    };
    const row = (html: string, thing: string) => html.match(new RegExp(`<tr class="([^"]*)"><th class="row">${thing}</th>(.*?)</tr>`))!;
    const cells = (html: string, thing: string) => [...row(html, thing)[2].matchAll(/<td class="([^"]*)"[^>]*><span>(.*?)<\/span>/g)].map((m) => (m[1] ? `[${m[2]}]` : m[2]));

    test('the state view has a row per thing, under the module that writes it, and marks what the message changed', () => {
      const html = state(when('ItemsReserved'));
      expect(cells(html, 'LampStock')).toEqual(['Lamp', '10', '[0 → 2]', '0', '[10 → 8]', 'InStock']);
      expect(cells(html, 'ChairStock')).toEqual(['Chair', '3', '[0 → 1]', '0', '[3 → 2]', '[InStock → FewLeft]']);
      expect(cells(html, 'Lamp')).toEqual(['a desk lamp', '80']);
      expect(cells(html, 'AnnOrder')).toEqual(['AnnCart', 'annHome', 'Lamp ×2, Chair', '260']);
      expect(html.match(/<h3>OrderDesk<\/h3>.*?<\/section>/s)![0]).toContain('Placed'); // it writes the status
      expect(html.match(/<h3>Warehouse<\/h3>.*?<\/section>/s)![0]).toContain('LampStock');
      expect(cells(state(when('AskForPayment')), 'LampStock')).toEqual(['Lamp', '10', '2', '0', '8', 'InStock']);
    });

    test('a copy says what was different, once the thing it was copied from changes', () => {
      const changed = runModel('shop/sketch3/scenarios/ann-buys.pulse', 'ProductChanges');
      const el = { innerHTML: '' };
      renderState(changed, el as HTMLElement, changed.until);
      expect(cells(el.innerHTML, 'Chair')).toEqual(['a steel chair', '120']);
      expect(cells(el.innerHTML, 'AnnOrder')).toEqual(['AnnCart', 'annHome', 'Chair (description a wooden chair, price 100)', '100']);
    });

    test('the state view points at the thing the message names, and shows nothing before it exists', () => {
      const html = state(when('ItemsReserved'));
      expect(row(html, 'AnnOrder')[1]).toBe('named');
      expect(html).not.toContain('AnnPayment');
      const start = state(0); // Mia adds the lamp
      expect(cells(start, 'Lamp')).toEqual(['[a desk lamp]', '[80]']);
      expect(start).not.toMatch(/Chair|LampStock|AnnCart/);
      expect(start).toContain('<h3>Warehouse</h3><p class="muted">nothing yet</p>');
    });

    test('the state view turns a thing red while it breaks a constraint', () => {
      const sold = runModel('shop/sketch3/scenarios/ann-buys.pulse', 'AnnBuysThreeThings', (s) => s.replace('SupplyDelivered(10 Lamp)', 'SupplyDelivered(1 Lamp)'));
      const el = { innerHTML: '' };
      renderState(sold, el as HTMLElement, sold.messages.find((m) => m.type === 'ItemsReserved')!.time);
      expect(row(el.innerHTML, 'LampStock')[1]).toBe('broken');
    });

    describe('the knowledge table: topics and their things by module, with field names', () => {
      const modules = [...run.model.modules.keys()];
      const cell = (html: string, row: string, module: string) => {
        const cells = [...html.match(new RegExp(`<tr[^>]*><th class="row[^"]*"[^>]*>${row}</th>(.*?)</tr>`, 's'))![1].matchAll(/<td.*?<\/td>/gs)].map((m) => m[0]);
        return cells[modules.indexOf(module)];
      };
      const broken = (from: string, to: string) => knowledgeTable(runModel('shop/sketch3/scenarios/ann-buys.pulse', 'AnnBuysThreeThings', (s) => s.replace(from, to)));

      test('who knows a topic and why, who writes, who reads', () => {
        const html = knowledgeTable(run);
        expect(cell(html, 'CardPayment', 'Payments')).toContain('class="knows"');
        expect(text(cell(html, 'CardPayment', 'Checkout'))).toBe('→ AskForPayment← PaymentSecured');
        expect(cell(html, 'Orders', 'Payments')).toBe('<td></td>'); // only ever gets an order's id
        expect(cell(html, 'Product', 'Catalog')).toContain('<span class="writes">writes: description, price</span>');
        expect(cell(html, 'Product', 'Checkout')).toContain('<span class="reads">reads: description, price</span>');
        expect(text(cell(html, 'Order', 'OrderDesk'))).toBe('status: Placed → Accepted → Packed → Shippedreads: cart, address, items, total'); // all that is on the invoice
        expect(text(cell(html, 'StockShare', 'OrderDesk'))).toBe(''); // it sends PackOrder; Warehouse writes
        expect(text(cell(html, 'Parcel', 'DeliveryCompany'))).toBe('status: Packed → OnTheWay → Delivered');
        expect(text(cell(html, 'Stock', 'Warehouse'))).toBe('writes: suppliedcalculates: reserved, sold from StockShare.statuscalculates: left, availabilityreads: product id');
        expect(text(cell(html, 'Order', 'Checkout'))).toBe('writes: addresscalculates: items from Cart.itemscalculates: totalreads: cart id');
        expect(html).not.toContain('class="outside"');
      });

      test('what a module reads or must know without being allowed to is red', () => {
        const reads = broken('writes: Cart, Order;\n    reads: Product;', 'writes: Cart, Order;');
        expect(cell(reads, 'Product', 'Checkout')).toContain('<span class="outside">reads, not allowed: description, price</span>');
        const knows = broken('knows: Orders, Warehousing, Delivery;', 'knows: Orders, Warehousing;');
        expect(cell(knows, 'Delivery', 'Warehouse')).toMatch(/class="outside".*must know/);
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

    test('a module shows what it reads, with a dashed line to whoever keeps it, lit when a message uses it', () => {
      const still = draw(-1);
      expect(still).toContain('reads Order');
      expect(still).toContain('<title>Checkout reads Product from Catalog</title>');
      expect(still).not.toContain('class="looked"');
      expect(draw(when('ShowStock'))).not.toContain('class="looked"'); // Warehouse's own data
      const ordered = draw(when('AddToCart'));
      expect(ordered).toMatch(/class="looked">.*?>price</);
      expect(ordered).toMatch(/stroke="#f0b445"[^>]*><title>Checkout reads Product from Catalog/); // the price goes into the cart
    });

    // Cards differ in size with what a scenario puts in them, so every scenario is checked, in wide and narrow panes.
    const all = models.filter((m) => m.label.startsWith('shop/sketch3/')).flatMap((m) => scenarioNames(m.sources).map((name) => ({ label: `${m.label} ${name}`, sources: m.sources, name })));
    test.each(all)('$label: no line and no message box over a module', ({ sources, name }) => {
      const played = simulate(compile(sources, name));
      const wrong = new Set<string>();
      for (const [clientWidth, clientHeight] of [[1540, 620], [800, 610], [600, 560]]) for (const m of played.messages) {
        const svg = Object.assign(element(), { clientWidth, clientHeight });
        renderDataflow(played, svg as unknown as SVGSVGElement, m.time);
        const html = svg.innerHTML;
        const cards = [...html.matchAll(/data-module="(\w+)"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(([, card, ...n]) => ({ card, n: n.map(Number) }));
        const [bx, by, bw, bh] = html.match(/<g class="now"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/)!.slice(1).map(Number);
        for (const { card, n: [x, y, w, h] } of cards) if (bx < x + w && x < bx + bw && by < y + h && y < by + bh) wrong.add(`${m.type} over ${card}`);
        const lines = [...html.matchAll(/<path d="M([\d.]+),([\d.]+) L([\d.]+),([\d.]+)"[^>]*><title>(\w+) (?:–|reads [\w, ]+ from) (\w+)/g)];
        for (const label of html.matchAll(/class="looked"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
          const [lx, ly, lw, lh] = label.slice(1).map(Number);
          for (const { card, n: [x, y, w, h] } of cards) if (lx < x + w && x < lx + lw && ly < y + h && y < ly + lh) wrong.add(`${m.type}: what was read covers ${card}`);
        }
        expect(lines.length).toBeGreaterThan(4);
        for (const [, x1, y1, x2, y2, a, b] of lines) for (const { card, n: [x, y, w, h] } of cards) {
          if (card === a || card === b) continue;
          for (let f = 0; f <= 1; f += 0.005) { const px = +x1 + (+x2 - +x1) * f, py = +y1 + (+y2 - +y1) * f; if (px > x && px < x + w && py > y && py < y + h) wrong.add(`${a}-${b} behind ${card}`); }
        }
      }
      expect([...wrong]).toEqual([]);
    });
  });

  test('the data flow lights up the modules that talk, and dims the rest on focus', () => {
    const m = models.find((x) => x.label === 'furniture/furniture-line')!;
    const run = simulate(compile(m.sources, 'CabinetShift'));
    const asked = run.messages.find((x) => x.type === 'GetSet')!;
    expect([asked.from, asked.to]).toEqual(['Palletization', 'SetCatalog']);
    const svg = element();
    renderDataflow(run, svg as unknown as SVGSVGElement, asked.time, { since: asked.time });
    expect(svg.innerHTML).toMatch(/data-module="Palletization"><rect[^>]*fill="#3fd0c9"/);
    expect(svg.innerHTML).toMatch(/data-module="SetCatalog"><rect[^>]*fill="#3fd0c9"/);
    expect(svg.innerHTML).not.toMatch(/data-module="Shipping"><rect[^>]*fill="#3fd0c9"/);
    renderDataflow(run, svg as unknown as SVGSVGElement, run.until, { focus: ['SetCatalog'] });
    expect(svg.innerHTML).toContain('class="dim"');
    expect(svg.innerHTML).toMatch(/data-module="Shipping" opacity=".45"/);
  });
});
