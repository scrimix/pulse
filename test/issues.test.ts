import { describe, expect, test } from 'vitest';
import { formatRun, knownIssues, silencedGroups } from '../src/core/report';
import { parseSystem } from '../src/language/parser';
import { renderStories } from '../src/player/stories';
import { runModel } from './helpers';

// Sent only which order, OrderDesk looks the rest up in Checkout's order: a read of somebody else's thing.
const idOnly = (text: string) => text.replace('message OrderConfirmed { order: Order; }', 'message OrderConfirmed { order: id Order; }');
const issue = (body: string, doc = '// OrderDesk looks the order up in Checkout\'s.\n') => (text: string) =>
  text.replace('  // The card is charged what the order costs.\n', `  ${doc}  issue LooksUpOrders { ${body} }\n\n  // The card is charged what the order costs.\n`);
const ann = (...patches: ((text: string) => string)[]) => runModel('shop/scenarios/ann-buys.pulse', undefined, (s) => patches.reduce((text, patch) => patch(text), s));
const reads = (r: ReturnType<typeof ann>) => r.knowledgeViolations.filter((v) => v.kind === 'reads').flatMap((v) => v.problems.map((p) => `${v.module} ${p.split(' = ')[0]}`));

describe('a known issue silences what it covers, and says so', () => {
  test('without one, every read of somebody else\'s is a problem', () => {
    expect(reads(ann(idOnly))).toEqual(['OrderDesk reads AnnOrder.packing', 'OrderDesk reads AnnOrder.address', 'OrderDesk reads AnnOrder.payment']);
  });

  test('an issue silences the reads it names, and the report lists them under it', () => {
    const r = ann(idOnly, issue('by: OrderDesk; reads: Order;'));
    expect(reads(r)).toEqual([]);
    expect(r.silenced.map((x) => `${x.module} ${x.fact} ${x.whose}`)).toEqual(['OrderDesk Order.packing Checkout', 'OrderDesk Order.address Checkout', 'OrderDesk Order.payment Checkout', 'OrderDesk Order.packing Checkout']);
    expect(knownIssues(r).map((k) => [k.issue.name, k.silenced.length, k.unseen])).toEqual([['LooksUpOrders', 4, []]]);
    const report = formatRun(r);
    expect(report).toContain('LooksUpOrders: OrderDesk looks the order up in Checkout\'s.\n    silenced 4 reads of somebody else\'s things:');
    expect(report).toContain('-- OrderDesk reads Order.payment, which is Checkout\'s (known issue LooksUpOrders)');
  });

  test('the reads of one thing by one reader are one entry for the player', () => {
    const r = ann(idOnly, issue('by: OrderDesk; reads: Order;'));
    expect(silencedGroups(r, r.silenced)).toEqual([{ module: 'OrderDesk', whose: 'Checkout', kind: 'Order', count: 4, first: r.silenced[0] }]);
  });

  test('what it does not name stays a problem: a new one cannot hide behind it', () => {
    const r = ann(idOnly, issue('by: OrderDesk; reads: Order.packing;'));
    expect(reads(r)).toEqual(['OrderDesk reads AnnOrder.address', 'OrderDesk reads AnnOrder.payment']);
    expect(r.silenced.map((x) => x.fact)).toEqual(['Order.packing', 'Order.packing']);
    // By another module, it covers nothing of OrderDesk's.
    expect(reads(ann(idOnly, issue('by: Warehouse; reads: Order;')))).toEqual(reads(ann(idOnly)));
  });

  test('an issue that silences nothing is a problem, and what it names that did not happen is said', () => {
    const gone = knownIssues(ann(issue('by: OrderDesk; reads: Order;')));
    expect(gone.map((k) => [k.silenced.length, k.unseen])).toEqual([[0, ['OrderDesk reads Order']]]);
    expect(formatRun(ann(issue('by: OrderDesk; reads: Order;')))).toContain('  LooksUpOrders: OrderDesk looks the order up in Checkout\'s.\n    silenced nothing in this run');
    const wide = ann(idOnly, issue('by: OrderDesk, Warehouse; reads: Order, Cart;'));
    expect(knownIssues(wide)[0].unseen).toEqual(['OrderDesk reads Cart', 'Warehouse reads Order', 'Warehouse reads Cart']);
    expect(formatRun(wide)).toContain('did not happen: OrderDesk reads Cart; Warehouse reads Order; Warehouse reads Cart');
  });

  test('an issue says what is wrong, of modules and things that are there', () => {
    const errors = (body: string, doc?: string) => ann(issue(body, doc)).model.problems.filter((p) => p.subject === 'issue LooksUpOrders').map((p) => `${p.kind} ${p.detail}`);
    expect(errors('by: OrderDesk; reads: Order;')).toEqual([]);
    expect(errors('by: OrderDesk; reads: Order;', '')).toEqual(['error has no comment: say in it what is wrong']);
    expect(errors('by: OrderDsk; reads: Ordr, Order.colour;')).toEqual(['error OrderDsk is not a module or a kind of people', 'error reads Ordr, which is not described', 'error reads Order.colour; Order has no colour']);
    expect(() => parseSystem('system S { issue I { by: A; } }')).toThrow('issue I says who reads what: by: …; reads: …;');
  });

  test('the data flow draws what an issue names as a dashed line, with its comment', () => {
    const svg = { innerHTML: '', setAttribute() {}, querySelector() { return { innerHTML: '' }; } };
    const r = ann(issue('by: ReturnsDesk; reads: Product;'));
    renderStories(r, svg as unknown as SVGSVGElement, r.until);
    expect(svg.innerHTML).toMatch(/class="read"[^>]*stroke-dasharray="6 5"><title>ReturnsDesk reads Product, which Catalog owns: known issue LooksUpOrders\nOrderDesk looks the order up in Checkout's\.<\/title>/);
    renderStories(ann(), svg as unknown as SVGSVGElement, r.until);
    expect(svg.innerHTML).not.toContain('class="read');
  });

  test('a run with an issue is the same each time', () => {
    const run = () => formatRun(ann(idOnly, issue('by: OrderDesk; reads: Order;')));
    expect(run()).toEqual(run());
  });
});
