// What the trace prints for a message: each value that is worked out, with what came out.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';

const system = `system Meters {
  unit MW;
  unit MWh = MW * h;
  knowledge Metering {
    type Mtu = Interval every 15min;
    enum Direction { Generation, Consumption }
    entity Measurement[quarter: Mtu] { energy: MWh; }
    message Submit { quarter: Mtu; bought: MWh; sold: MWh; }
    message Check { direction: Direction; energy: MWh; }
    message Day { energy: Dict<Mtu, MWh>; }
  }
  module Meter { knows: Metering; writes: Measurement; }
  module Operator { knows: Metering; }
}`;
const said = (line: string) => {
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': `scenarios for "x.pulse" { scenario S { run until 15:00; story A at 14:00 { new Measurement[14:30] by Meter { energy: -0.4994; } Meter -> ${line} -> Operator } } }` } }));
  expect(run.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  return run.events.find((e) => e.kind === 'message')!.label.replace(/^Meter -> | -> Operator$/g, '');
};
const it = 'Measurement[14:30].energy';

test('a value that is worked out is printed with what came out', () => {
  expect(said(`Submit(14:30, max(0, -${it}), max(0, ${it}))`)).toBe(`Submit(14:30, max(0, -${it}) = 0.499 MWh, max(0, ${it}) = 0 MWh)`);
  expect(said(`Check(if ${it} < 0 MWh then Consumption else Generation, -${it})`)).toBe(`Check(if ${it} < 0 MWh then Consumption else Generation = Consumption, -${it} = 0.499 MWh)`);
  expect(said(`Day(dict(q: Mtu in 14:30..14:45: ${it}))`)).toBe(`Day(dict(q: Mtu in 14:30..14:45: ${it}) = {14:30: -0.499 MWh})`);
});

test('each result stands after its own value, also when one is part of another or they are given by name', () => {
  expect(said(`Submit(14:30, -${it}, ${it})`)).toBe(`Submit(14:30, -${it} = 0.499 MWh, ${it} = -0.499 MWh)`);
  expect(said(`Submit(sold: ${it} + 1 MWh, quarter: 14:30, bought: ${it})`)).toBe(`Submit(sold: ${it} + 1 MWh = 0.501 MWh, quarter: 14:30, bought: ${it} = -0.499 MWh)`);
});

test('what is written out is not said twice', () => {
  for (const line of ['Submit(14:30, -2, 1 MWh)', 'Check(Generation, 1)', 'Day({ 14:30: -1, 14:45: 2 })']) expect(said(line)).toBe(line);
});
