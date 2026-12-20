// `x for 20min`: it has been so without a break for that long. A name given with `let` is what it was at each moment.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';

const run = (formula: string) => simulate(compile({
  scenarioFile: 's.pulse',
  files: {
    'x.pulse': `system X {
      knowledge Lamps { entity Lamp { price: Number; } message Reprice { lamp: id Lamp; price: Number; } }
      module Catalog { knows: Lamps; writes: Lamp; }
      constraint C { kind: quality; formula { ${formula} } }
    }`,
    's.pulse': `scenarios for "x.pulse" { scenario A {
      run until 1h;
      Lamp Desk { price: 80; }
      story S at 10min { Catalog -> Reprice(Desk, 95) -> Catalog change Desk by Catalog from Reprice { price; } }
      story T at 30min { Catalog -> Reprice(Desk, 70) -> Catalog change Desk by Catalog from Reprice { price; } }
    } }`,
  },
}));

// The price is 80, from 10min on 95, and from 30min on 70.
const broken = (formula: string) => run(formula).violations.map((v) => [v.start.time / 60, v.end && v.end.time / 60]);

test('for: so without a break, judged at each event', () => {
  expect(broken('forall l in Lamp: not (l.price > 90 for 19min)')).toEqual([[30, expect.any(Number)]]);
  // Broken off at 30min.
  expect(broken('forall l in Lamp: not (l.price > 90 for 25min)')).toEqual([]);
  // Until the end.
  expect(broken('forall l in Lamp: not (l.price == 70 for 25min)')).toEqual([[60, undefined]]);
  // From the start: the run begins at 0.
  expect(broken('forall l in Lamp: not (l.price < 90 for 10min)')).toHaveLength(2);
});

test('for: a let name is what it was then, and how long is a length of time', () => {
  const direct = broken('forall l in Lamp: not (l.price > 90 for 19min)');
  expect(broken('forall l in Lamp: let price = l.price in let high = price > 90 in not (high for 19min)')).toEqual(direct);
  expect(run('forall l in Lamp: not (l.price > 90 for now())').model.problems.map((f) => f.detail)).toEqual([expect.stringContaining('is no length of time')]);
});
