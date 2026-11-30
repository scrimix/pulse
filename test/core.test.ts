import { describe, expect, test } from 'vitest';
import { causalChain, simulate, stateAt, type Model } from '../src/core/sim';
import { coherence } from '../src/core/coherence';

const counterModel = (): Model => ({
  id: 'counter',
  title: 'counter',
  summary: '',
  assumptions: [],
  entities: [
    { id: 'tank', kind: 'Tank', owner: 'world', state: { level: 0 } },
    { id: 'memo', kind: 'Memo', owner: 'ctl', state: { log: [] as string[] } },
  ],
  modules: [
    {
      id: 'world',
      label: 'World',
      world: true,
      setup(ctx) {
        ctx.every(1, 'fill', () => ctx.set('tank', { level: (ctx.see('tank').level as number) + ctx.random() }));
      },
    },
    {
      id: 'ctl',
      label: 'Controller',
      setup(ctx) {
        // Two events at the same time: must run in scheduling order.
        ctx.after(2, 'first', () => ctx.set('memo', { log: [...(ctx.see('memo').log as string[]), 'first'] }));
        ctx.after(2, 'second', () => ctx.set('memo', { log: [...(ctx.see('memo').log as string[]), 'second'] }));
        ctx.on('ping', () => ctx.set('memo', { log: [...(ctx.see('memo').log as string[]), 'ping'] }));
        ctx.send('ctl', 'ping', { n: 1 }, 3);
      },
    },
  ],
  constraints: [
    {
      id: 'max',
      label: 'tank below 2',
      kind: 'physical',
      entities: ['tank'],
      check: (get) => ((get('tank').level as number) >= 2 ? [{ key: 'full', detail: 'tank over 2' }] : []),
    },
  ],
});

describe('runtime', () => {
  test('same seed replays the identical trace; another seed differs', () => {
    const a = simulate(counterModel(), { until: 10, seed: 3 });
    const b = simulate(counterModel(), { until: 10, seed: 3 });
    const c = simulate(counterModel(), { until: 10, seed: 4 });
    expect(JSON.stringify(a.trace)).toBe(JSON.stringify(b.trace));
    expect(JSON.stringify(a.trace)).not.toBe(JSON.stringify(c.trace));
  });

  test('simultaneous events run in scheduling order; messages arrive after their delay', () => {
    const run = simulate(counterModel(), { until: 10 });
    expect(stateAt(run, 10).state.memo.log).toEqual(['first', 'second', 'ping']);
    const ping = run.trace.find((e) => e.message?.type === 'ping')!;
    expect(ping.time).toBe(3);
    expect(causalChain(run, ping.id).map((e) => e.label)).toEqual(['ping', 'start']);
  });

  test('constraints are checked, never enforced', () => {
    const run = simulate(counterModel(), { until: 10, seed: 1 });
    const v = run.violations.find((v) => v.constraint === 'max')!;
    expect(v).toBeDefined();
    expect(v.end).toBeNull(); // tank keeps filling; nothing repairs it
    expect(stateAt(run, 10).state.tank.level as number).toBeGreaterThan(2);
    expect(run.trace[v.startEvent].writes[0].field).toBe('level');
  });

  test('reads record who last wrote the field; foreign writes are reported', () => {
    const m = counterModel();
    m.modules.push({
      id: 'rogue',
      label: 'Rogue',
      setup(ctx) {
        ctx.after(5, 'meddle', () => ctx.set('memo', { log: [] }));
      },
    });
    const run = simulate(m, { until: 10 });
    const second = run.trace.find((e) => e.label === 'second')!;
    const first = run.trace.find((e) => e.label === 'first')!;
    expect(second.reads).toEqual([{ field: 'memo.log', writtenBy: first.id }]);
    const kinds = coherence(run).findings.map((f) => `${f.kind}:${f.modules.join(',')}`);
    expect(kinds).toContain('foreign-write:rogue,ctl');
    expect(kinds).toContain('shared-writer:ctl,rogue');
  });
});
