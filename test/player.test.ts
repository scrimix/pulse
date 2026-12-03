import { describe, expect, test } from 'vitest';
import { renderSystem } from '../src/player/system';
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
    const system = fakeSvg();
    renderStatic(r, world as unknown as SVGSVGElement);
    for (const t of [0, 24.8, 200, 330, 400, 600]) {
      renderLive(r, world as unknown as SVGSVGElement, t);
      renderSystem(r, system as unknown as SVGSVGElement, t);
      expect(world.live.innerHTML + system.innerHTML).not.toMatch(/NaN|undefined/);
    }
    expect(world.attrs.viewBox).toMatch(/^-?\d/);
    renderLive(r, world as unknown as SVGSVGElement, 330);
    expect(world.live.innerHTML).toContain('ArmReach');
    renderSystem(r, system as unknown as SVGSVGElement, 3.5);
    expect(system.innerHTML).toContain('RetrievePart');
  });
});
