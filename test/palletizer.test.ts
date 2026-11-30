import { describe, expect, test } from 'vitest';
import { simulate, stateAt } from '../src/core/sim';
import { coherence } from '../src/core/coherence';
import { palletizerSteps } from '../src/models/palletizer';
import { palletizerWorld, type Command, type Result } from '../src/models/palletizer/world';

const [step1, step2] = palletizerSteps();
const kinds = (run: ReturnType<typeof simulate>) => [...new Set(run.violations.map((v) => v.constraint))].sort();

describe('palletizer', () => {
  test('a world without controllers reports the backlog deadline at its exact time', () => {
    const model = { ...step1.model, ...palletizerWorld };
    const run = simulate(model, { until: 100, seed: 7 });
    const firstArrival = run.trace.find((event) => event.label.startsWith('part arrives'))!;
    const progress = run.violations.filter((v) => v.constraint === 'progress');
    expect(progress).toHaveLength(1);
    expect(progress[0].start).toBeCloseTo(firstArrival.time + 60, 6);
    expect(run.trace[progress[0].startEvent].label).toBe('pallet progress deadline');
  });

  test.each(['pick', 'place'] as const)('an empty %s result cannot advance the plan', (emptyOperation) => {
    const part = { id: 'A1', type: 'A' } as const;
    const model = {
      ...step2.model,
      entities: step2.model.entities.map((entity) => entity.id === 'track1'
        ? { ...entity, state: { ...entity.state, queue: [part] } }
        : entity),
      modules: step2.model.modules.map((module) => module.id === 'cell' ? {
        ...module,
        setup: ((ctx) => {
          ctx.on('cmd', (msg) => {
            const { robot, op } = msg.payload as Command;
            ctx.send(msg.from, 'result', {
              robot, op, status: 'done', part: op === emptyOperation ? null : part,
            } satisfies Result, 0.1);
          });
        }) satisfies typeof module.setup,
      } : module),
    };
    const run = simulate(model, { until: 5, seed: 7 });
    expect(stateAt(run, 5).state.plan).toMatchObject({ placed: 0, fault: `Robot A ${emptyOperation} reported no part` });
    const commands = run.trace.filter((event) => event.message?.type === 'cmd').map((event) => (event.message?.payload as Command).op);
    expect(commands).toEqual(emptyOperation === 'pick' ? ['pick'] : ['pick', 'place']);
  });

  test('step 1: independent controllers collide in the overlap and deadlock', () => {
    const run = simulate(step1.model, { until: 900, seed: 7 });
    expect(kinds(run)).toEqual(expect.arrayContaining(['overlap', 'progress', 'buffer']));
    expect(coherence(run).findings.map((f) => f.kind)).toContain('duplicated-knowledge');
  });

  test.each([1, 2, 3, 4, 5, 6, 7, 8])('step 2: no collisions, pattern errors, stalls or coherence findings (seed %i)', (seed) => {
    const run = simulate(step2.model, { until: 900, seed });
    const fixed = run.violations.filter((v) => v.constraint !== 'buffer');
    expect(fixed.map((v) => `${v.start.toFixed(1)} ${v.detail}`)).toEqual([]);
    expect(coherence(run).findings).toEqual([]);
  });

  test('step 2 open finding: bursts on track 2 still overflow its buffer (seed 3)', () => {
    const run = simulate(step2.model, { until: 900, seed: 3 });
    expect(run.violations.map((v) => v.key)).toEqual(['track2']);
  });
});
