// Things known by a key are found by it: the whole key (one or none), its leading fields (`Telemetry[North]`), a key by
// name (`Telemetry[minute: 0:01]`) or a range (`Telemetry[North, 0:00..0:04]`, open ends allowed), in the order of their keys.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { base } from './helpers';

const system = `system X {
  unit MWh;
  type Minute = Interval every 1min;
  knowledge Sites {
    entity Site { battery: Battery; }
    entity Telemetry[site: id Site, minute: Minute] { charge: MWh; }
    message Reading { charge: MWh; }
    message Count { n: Number; }
    message Charge { charge: MWh; }
  }

  device Battery { knows: Sites; state charge: MWh; }
  module Monitor[site: id Site] { knows: Sites; writes: Telemetry; }
  module Dispatch { knows: Sites; }
}`;

const play = (asks: string) => simulate(compile({
  scenarioFile: 's.pulse',
  files: {
    'x.pulse': system,
    's.pulse': `scenarios for "x.pulse" { scenario A {
      run until 10min;
      Battery NorthBattery { charge: 1; }
      Battery SouthBattery { charge: 2; }
      Site North { battery: NorthBattery; }
      Site South { battery: SouthBattery; }
      // Minute 0:02 is missing.
      story Readings for s in [North, South] at 0:00 {
        for m in [0:03, 0:00, 0:01] {
          s.battery -> Reading(s.battery.charge) -> Monitor[s]
          new Telemetry[s, m] by Monitor[s] from Reading { charge; }
        }
      }
      story Ask at 5min { ${asks} }
    } }`,
  },
}));

const said = (r: ReturnType<typeof play>) => r.messages.filter((m) => m.from !== 'NorthBattery' && m.from !== 'SouthBattery').map((m) => base(Object.values(m.payload)[0]));
const problems = (r: ReturnType<typeof play>) => r.knowledgeViolations.flatMap((v) => v.problems.map((p) => `${v.module}: ${p}`));

test('the leading fields, a key by name, and a range with an open end', () => {
  const r = play(`Monitor[North] -> Count(count(t in Telemetry[North])) -> Dispatch
      Monitor[North] -> Count(count(t in Telemetry[North, 0:01..])) -> Dispatch
      Monitor[North] -> Count(count(t in Telemetry[North, ..0:01])) -> Dispatch
      Dispatch -> Count(count(t in Telemetry[minute: 0:01])) -> Dispatch`);
  expect(r.model.problems).toEqual([]);
  expect(said(r)).toEqual([3, 2, 1, 2]);
});

test('what is found comes in the order of its keys, not of when it was made', () => {
  const r = play('Monitor[North] -> Count(first(map(t in Telemetry[North]: t.minute.start)) / 1min) -> Dispatch');
  expect(said(r)).toEqual([0]);
});

test('a range over minutes says which minute is missing', () => {
  const r = play('Monitor[North] -> Charge(sum(t in Telemetry[North, 0:00..0:04]: t.charge)) -> Dispatch');
  expect(said(r)).toEqual([3]);
  expect(problems(r)).toEqual(['Monitor[North]: uses Telemetry[North, 0:00..0:04], which has no minute 0:02']);
});

test('a lookup reads what it finds: one monitor finding another site\'s telemetry is reported', () => {
  const r = play('Monitor[North] -> Count(count(t in Telemetry[minute: 0:01])) -> Dispatch');
  expect(problems(r)).toEqual(['Monitor[North]: reads Telemetry[South, 0:01].minute = 0:01, which is Monitor[South]\'s: it is sent a copy, or asks']);
});

test('a key by name is one of the key\'s fields, and the positional ones come first', () => {
  const details = (asks: string) => play(asks).model.problems.map((p) => p.detail);
  expect(details('Dispatch -> Count(count(t in Telemetry[charge: 1])) -> Dispatch')).toContainEqual('Telemetry[charge: 1]: Telemetry is known by site, minute; charge is not one of them');
  expect(details('Dispatch -> Count(count(t in Telemetry[minute: 0:01, North])) -> Dispatch')).toContainEqual('Telemetry[minute: 0:01, North]: after a key by name (minute: …), every key is named');
});
