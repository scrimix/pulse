// Units: what numbers measure, what does not fit, and how values are written and shown.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { formatRun } from '../src/core/report';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';

/** A battery that is told what to do, with more fields, constraints and story lines. */
const battery = ({ fields = '', more = '', given = '', lines = '' } = {}) => {
  const files = {
    '../x.pulse': `system X {
      unit MW;
      unit MWh = MW * h;
      unit EUR;
      knowledge All {
        entity Battery { capacity: MWh; power: MW; price: EUR / MWh; readAt: Time; worn: Number; ${fields} }
        entity Lamp;
        message Reading { battery: id Battery; charge: MWh; at: Time; }
        message Sold { lamp: id Lamp; pieces: Number; }
        ${more}
      }
      module A { knows: All; writes: Battery; }
      module B { knows: All; reads: Battery; }
    }`,
    's.pulse': `scenarios for "../x.pulse" { scenario S { run until 1h; Lamp Desk; Battery Big { capacity: 6; power: 3; price: 100; readAt: 1d + 2h; worn: 2; ${given} }
      story T at 1s { ${lines} } } }`,
  };
  return compile({ scenarioFile: 's.pulse', files });
};
const findings = (parts: Parameters<typeof battery>[0]) => battery(parts).findings.map((f) => f.detail);
/** What a calculated field of the battery comes to, as the report shows it. */
const worksOut = (type: string, formula: string) => {
  const model = battery({ fields: `x: ${type} = ${formula};`, lines: 'A -> Reading(Big, 1, now()) -> B', more: 'constraint Never { kind: quality; formula { forall b in Battery: b.x != b.x } }' });
  expect(model.findings).toEqual([]);
  const run = simulate(model);
  return /b\.x != b\.x: (.*) != /.exec(run.violations.map((v) => v.detail).join())![1];
};

describe('units', () => {
  test('a number is written in the unit of its field, or with its own', () => {
    const at = (given: string) => simulate(battery({ fields: 'left: MWh; all: list MWh;', given })).views.at(-1)!.state.get('Big')!.fields;
    expect(at('left: 2; all: [1, 2];')).toMatchObject({ left: 7200, all: [3600, 7200] });
    expect(at('left: 2 MWh; all: [1 MWh, 2];')).toMatchObject({ left: 7200, all: [3600, 7200] });
    expect(at('left: 4 MW * 30min;')).toMatchObject({ left: 7200 });
  });

  test('units convert by themselves, and values are shown in theirs', () => {
    expect(worksOut('MWh', 'power * 15min')).toBe('0.75 MWh');
    expect(worksOut('Duration', 'capacity / power')).toBe('2h');
    expect(worksOut('EUR', 'capacity * price')).toBe('600 EUR');
    expect(worksOut('EUR', 'capacity * 25 EUR / MWh')).toBe('150 EUR');
    expect(worksOut('Number', 'capacity / 1 MWh')).toBe('6');
    expect(worksOut('list MW', '[1, 2]')).toBe('[1, 2] MW');
    expect(worksOut('MW', 'if worn > 1 then 2 else power')).toBe('2 MW');
    expect(worksOut('Time', 'readAt + 90min')).toBe('1d 3h 30min');
    expect(worksOut('Time', 'readAt - 2h')).toBe('1d');
  });

  test('what does not fit is found', () => {
    expect(findings({ fields: 'x: MWh = capacity + power;' })).toEqual(['capacity + power: adds MWh and MW']);
    expect(findings({ fields: 'x: MWh = power;' })).toEqual(['is MWh; given MW (power)']);
    expect(findings({ fields: 'x: Bool = capacity > 5;' })).toEqual(['capacity > 5: the number has no unit; the other is MWh']);
    expect(findings({ fields: 'x: Bool = capacity > 0;' })).toEqual([]);
    expect(findings({ fields: 'x: MWh = sum(b in Battery: b.power);' })).toEqual(['is MWh; given MW (sum(b in Battery: b.power))']);
    expect(findings({ lines: 'A -> Reading(Big, Big.power, now()) -> B' })).toEqual(['Reading.charge is MWh; given MW']);
    expect(findings({ lines: 'A -> Reading(Big, 5 MW, now()) -> B' })).toEqual(['Reading.charge is MWh; given MW']);
    expect(findings({ fields: 'x: Number = floor(capacity);' })).toEqual(['floor(capacity): whole what? Divide MWh by a unit first']);
  });

  test('a moment is not a length of time', () => {
    expect(findings({ fields: 'x: Duration = now() - readAt;' })).toEqual([]);
    expect(findings({ fields: 'x: Time = now() + readAt;' })).toEqual(['now() + readAt: adds two moments']);
    expect(findings({ fields: 'x: Duration = readAt;' })).toEqual(['is Duration; given Time (readAt)']);
    expect(findings({ fields: 'x: Bool = now() > capacity / power;' })).toEqual(['now() > capacity / power: compares Time and Duration']);
    // Written out it is a length of time, and in the place of a moment it counts from the start of the scenario.
    expect(findings({ fields: 'x: Time = 1d + 2h;', lines: 'A -> Reading(Big, 1, 2h) -> B' })).toEqual([]);
    expect(findings({ fields: 'x: Bool = now() > 1d + 2h;' })).toEqual(['now() > 1d + 2h: compares Time and Duration']);
    expect(findings({ fields: 'x: Duration = 1d - readAt;' })).toEqual(['1d - readAt: takes a moment from a Duration']);
    expect(findings({ fields: 'x: Number = readAt;' })).toEqual(['is Number; given Time (readAt)']);
  });

  test('a unit that does not exist, or goes round in a circle', () => {
    expect(findings({ fields: 'x: MHw;' })).toEqual(['is MHw, which is not defined']);
    expect(findings({ fields: 'x: EUR / MHw;' })).toEqual(['MHw is not a unit']);
    expect(findings({ fields: 'x: MWh = 5 MHw;' })).toEqual(['5 MHw: MHw is not a unit']);
    expect(findings({ more: 'unit A1 = B1 * h; unit B1 = A1 / h;' })).toEqual(['is made of something that is not a unit', 'is made of something that is not a unit']);
    expect(findings({ more: 'unit h;' })).toEqual(['h is already a unit']);
  });

  test('`10 Desk` is still a thing and how many', () => {
    const model = battery({ lines: 'A -> Sold(10 Desk) -> B' });
    expect(model.findings).toEqual([]);
    expect(simulate(model).messages[0].payload).toEqual({ lamp: { ref: 'Desk' }, pieces: 10 });
  });

  test('a message is kept in the field of the same measure', () => {
    expect(findings({ fields: 'left: MWh from Reading;', lines: 'A -> Reading(Big, 1, now()) -> B' })).toEqual([]);
    expect(findings({ fields: 'left: MW from Reading;', lines: 'A -> Reading(Big, 1, now()) -> B' })).toEqual(['Reading carries no values it could keep; one is needed']);
  });

  test('the report shows units, and formatting keeps them', () => {
    expect(formatRun(simulate(battery({ lines: 'A -> Reading(Big, Big.capacity, now()) -> B' })))).toContain('Reading(Big, Big.capacity = 6 MWh, now())');
    const source = 'system X {\n  unit MWh = MW * h;\n  type T { price: list EUR / MWh; left: MWh = 25 MWh + 15min * x; }\n}\n';
    expect(formatPulse(source)).toBe(source);
  });
});
