import { describe, expect, test } from 'vitest';
import { compile, scenarioNames } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { renderDataflow } from '../src/player/dataflow';
import { models } from '../src/player/models';
import { renderState } from '../src/player/state';
import { renderLive, renderStatic } from '../src/player/world';
import { run } from './helpers';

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
    expect(models.map((m) => m.label)).toEqual(['furniture/furniture-line', 'energy/battery-fleet', 'medication/medication', 'offboarding/offboarding', 'shop/sketch1/shop', 'shop/sketch2/shop', ...['ann-buys', 'ben-is-late', 'cara-cancels', 'dan-cannot-pay', 'shop-fails'].map((f) => `shop/sketch3/${f}`)]);
  });
  for (const m of models) {
    for (const name of scenarioNames(m.sources)) {
      test(`${m.label} ${name}: data flow and state draw`, () => {
        const run = simulate(compile(m.sources, name));
        const svg = element();
        renderDataflow(run, svg as unknown as SVGSVGElement, run.until / 2);
        for (const module of run.model.modules.keys()) expect(svg.innerHTML).toContain(`<title>${module}</title>`);
        for (const item of run.model.knowledge.keys()) expect(svg.innerHTML).toContain(item.slice(0, 6));
        const el = element();
        renderState(run, el as unknown as HTMLElement, run.until / 2);
        expect(el.innerHTML).toContain('<table>');
        expect(svg.innerHTML + el.innerHTML).not.toMatch(/NaN|undefined/);
      });
    }
  }

  test('a read outside declared knowledge is drawn orange, not red: Wiki reads the HR record', () => {
    const m = models.find((x) => x.label === 'offboarding/offboarding')!;
    const run = simulate(compile(m.sources, 'WikiAsksHR'));
    const svg = element();
    renderDataflow(run, svg as unknown as SVGSVGElement, run.until);
    expect(svg.innerHTML).toMatch(/stroke="#ff9f43"[^>]*marker-end="url\(#df-bad\)"/);
    expect(svg.innerHTML).not.toContain("#ff5d5d");
  });

  test('a system with stories shows the people who talk to it instead of the world', () => {
    const run = simulate(compile(models.find((x) => x.label === 'shop/sketch3/ann-buys')!.sources));
    const svg = element();
    renderDataflow(run, svg as unknown as SVGSVGElement, run.until);
    for (const person of ['Customer', 'Supplier']) expect(svg.innerHTML).toContain(`${person}</text>`);
    expect(svg.innerHTML).not.toContain('(modelled)');
    expect(svg.innerHTML).toContain('Customer → Checkout');
    expect(svg.innerHTML).toContain('Checkout → Customer');
  });

  test('the data flow lights up the modules that talk, and dims the rest on focus', () => {
    const m = models.find((x) => x.label === 'shop/sketch2/shop')!;
    const run = simulate(compile(m.sources, 'FiveCustomers'));
    const placed = run.messages.find((x) => x.type === 'OrderPlaced')!;
    expect([placed.from, placed.to]).toEqual(['Checkout', 'Stock']);
    const svg = element();
    renderDataflow(run, svg as unknown as SVGSVGElement, placed.time, { since: placed.time });
    expect(svg.innerHTML).toMatch(/data-module="Checkout"><rect[^>]*fill="#3fd0c9"/);
    expect(svg.innerHTML).toMatch(/data-module="Stock"><rect[^>]*fill="#3fd0c9"/);
    expect(svg.innerHTML).not.toMatch(/data-module="Catalog"><rect[^>]*fill="#3fd0c9"/);
    renderDataflow(run, svg as unknown as SVGSVGElement, run.until, { focus: ['Catalog'] });
    expect(svg.innerHTML).toContain('class="dim"');
    expect(svg.innerHTML).toMatch(/data-module="Stock" opacity=".45"/);
  });
});
