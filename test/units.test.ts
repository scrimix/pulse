// Units: what numbers measure, what does not fit, and how values are written and shown.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { base } from './helpers';
import { formatRun } from '../src/core/report';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';
import { parseSystem } from '../src/language/parser';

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
      module B { knows: All; }
    }`,
    's.pulse': `scenarios for "../x.pulse" { scenario S { run until 1h; Lamp Desk; Battery Big { capacity: 6; power: 3; price: 100; readAt: 1d + 2h; worn: 2; ${given} }
      story T at 1s { ${lines} } } }`,
  };
  return compile({ scenarioFile: 's.pulse', files });
};
const staticProblems = (parts: Parameters<typeof battery>[0]) => battery(parts).problems.map((f) => f.detail).filter((f) => !f.startsWith('Big has no')); // the fields a test adds are left out
/** What a calculated field of the battery comes to, as the report shows it. */
const worksOut = (type: string, formula: string) => {
  const model = battery({ fields: `x: ${type} = ${formula};`, lines: 'A -> Reading(Big, 1, now()) -> B', more: 'constraint Never { kind: quality; formula { forall b in Battery: b.x != b.x } }' });
  expect(model.problems).toEqual([]);
  const run = simulate(model);
  return /b\.x != b\.x: (.*) != /.exec(run.violations.map((v) => v.detail).join())![1];
};

describe('units', () => {
  test('a number is written in the unit of its field, or with its own', () => {
    const at = (given: string) => base(simulate(battery({ fields: 'left: MWh; all: List<MWh>;', given })).views.at(-1)!.state.get('Big')!.fields);
    expect(at('left: 2; all: [1, 2];')).toMatchObject({ left: 7200, all: [3600, 7200] });
    expect(at('left: 2 MWh; all: [1 MWh, 2];')).toMatchObject({ left: 7200, all: [3600, 7200] });
    expect(at('left: 4 MW * 30min;')).toMatchObject({ left: 7200 });
  });

  test('a 0 has the unit of what it is a 0 of: a sum of nothing, times a while, is an energy', () => {
    const none = 'sum(b in Battery where b.worn > 5: b.power)';
    for (const zero of [none, `(let s = ${none} in s)`, `max(0, ${none})`, '(if worn > 5 then power else 0)']) {
      expect(worksOut('MWh', `capacity - ${zero} * 15min`)).toBe('6 MWh');
      expect(worksOut('MWh', `capacity - 15min * ${zero}`)).toBe('6 MWh');
    }
    expect(worksOut('MWh', 'capacity - sum(b in Battery: b.power) * 15min')).toBe('5.25 MWh');
  });

  test('units convert by themselves, and values are shown in theirs', () => {
    expect(worksOut('MWh', 'power * 15min')).toBe('0.75 MWh');
    expect(worksOut('Duration', 'capacity / power')).toBe('2h');
    expect(worksOut('EUR', 'capacity * price')).toBe('600 EUR');
    expect(worksOut('EUR', 'capacity * 25 EUR / MWh')).toBe('150 EUR');
    expect(worksOut('Number', 'capacity / 1 MWh')).toBe('6');
    expect(worksOut('List<MW>', '[1, 2]')).toBe('[1, 2] MW');
    expect(worksOut('MW', 'if worn > 1 then 2 else power')).toBe('2 MW');
    expect(worksOut('Time', 'readAt + 90min')).toBe('1d + 3:30');
    expect(worksOut('Time', 'readAt - 2h')).toBe('1d + 0:00');
  });

  test('what does not fit is found', () => {
    expect(staticProblems({ fields: 'x: MWh = capacity + power;' })).toEqual(['capacity + power: adds MWh and MW']);
    expect(staticProblems({ fields: 'x: MWh = power;' })).toEqual(['is MWh; given MW (power)']);
    expect(staticProblems({ fields: 'x: Bool = capacity > 5;' })).toEqual(['capacity > 5: the number has no unit; the other is MWh']);
    expect(staticProblems({ fields: 'x: Bool = capacity > 0;' })).toEqual([]);
    expect(staticProblems({ fields: 'x: MWh = sum(b in Battery: b.power);' })).toEqual(['is MWh; given MW (sum(b in Battery: b.power))']);
    expect(staticProblems({ lines: 'A -> Reading(Big, Big.power, now()) -> B' })).toEqual(['Reading.charge is MWh; given MW']);
    expect(staticProblems({ lines: 'A -> Reading(Big, 5 MW, now()) -> B' })).toEqual(['Reading.charge is MWh; given MW']);
    expect(staticProblems({ fields: 'x: Number = floor(capacity);' })).toEqual(['floor(capacity): whole what? Divide MWh by a unit first']);
  });

  test('a unit can be a number of others', () => {
    const of = (type: string, formula: string) => {
      const model = battery({ more: 'unit kW = 0.001 MW; unit kWh = kW * h; unit GWh = 1000 MWh; unit cent = 0.01 EUR; constraint Never { kind: quality; formula { forall b in Battery: b.x != b.x } }', fields: `x: ${type} = ${formula};`, lines: 'A -> Reading(Big, 500 kWh, now()) -> B' });
      expect(model.problems).toEqual([]);
      return /b\.x != b\.x: (.*) != /.exec(simulate(model).violations.map((v) => v.detail).join())![1];
    };
    expect(of('kWh', 'capacity')).toBe('6000 kWh');
    expect(of('MWh', '250 kW * 2h')).toBe('0.5 MWh');
    expect(of('GWh', '500 MWh')).toBe('0.5 GWh');
    expect(of('cent / kWh', 'price')).toBe('10 cent/kWh');
    expect(of('EUR', '40 kWh * 10 cent / kWh')).toBe('4 EUR');
    expect(staticProblems({ more: 'unit kW = 0.001 MW;', fields: 'x: MWh = 5 kW;' })).toEqual(['is MWh; given kW (5 kW)']);
  });

  test('a price for energy is not a price for power kept ready', () => {
    const reserve = (fields: string) => staticProblems({ fields: `ready: EUR / MW / h; ${fields}` });
    expect(reserve('x: EUR / MWh = ready;')).toEqual(['is EUR/MWh; given EUR/MW/h (ready)']);
    expect(reserve('x: Bool = ready > price;')).toEqual(['ready > price: compares EUR/MW/h and EUR/MWh']);
    expect(reserve('x: EUR = capacity * ready;')).toEqual(['capacity * ready: MWh does not go with EUR/MW/h']);
    expect(reserve('x: EUR = (power * 2h - capacity) * ready;')).toEqual(['(power * 2h - capacity) * ready: MWh does not go with EUR/MW/h']);
    expect(reserve('x: Number = ready / price;')).toEqual(['ready / price: EUR/MW/h does not go with EUR/MWh']);
    // Each with what it is for, in any order.
    expect(reserve('x: EUR = power * 2h * ready; y: EUR = ready * power * 2h; z: EUR = ready * 2h * power;')).toEqual([]);
    expect(reserve('x: EUR = power * price * 2h; y: EUR = power * 2h * price; z: EUR / h = price * power;')).toEqual([]);
    expect(reserve('x: Number = capacity / power / 2h; y: Number = capacity / (power * 2h); z: MW = capacity / 2h;')).toEqual([]);
    // What one costs for an hour can be compared.
    expect(reserve('x: EUR / MW = max(ready * 1h, price * 1h);')).toEqual([]);
  });

  test('energy is not power per hour', () => {
    expect(staticProblems({ fields: 'ramp: MW / h; x: MWh = ramp;' })).toEqual(['is MWh; given MW/h (ramp)']);
    expect(staticProblems({ fields: 'ramp: MW / h; x: MW = ramp * 15min;' })).toEqual([]);
  });

  test('a moment is not a length of time', () => {
    expect(staticProblems({ fields: 'x: Duration = now() - readAt;' })).toEqual([]);
    expect(staticProblems({ fields: 'x: Time = now() + readAt;' })).toEqual(['now() + readAt: adds two moments']);
    expect(staticProblems({ fields: 'x: Duration = readAt;' })).toEqual(['is Duration; given Time (readAt)']);
    expect(staticProblems({ fields: 'x: Bool = now() > capacity / power;' })).toEqual(['now() > capacity / power: compares Time and Duration']);
    // Written out it is a length of time, and in the place of a moment it counts from the start of the scenario.
    expect(staticProblems({ fields: 'x: Time = 1d + 2h;', lines: 'A -> Reading(Big, 1, 2h) -> B' })).toEqual([]);
    expect(staticProblems({ fields: 'x: Bool = now() > 1d + 2h;' })).toEqual(['now() > 1d + 2h: compares Time and Duration']);
    expect(staticProblems({ fields: 'x: Duration = 1d - readAt;' })).toEqual(['1d - readAt: takes a moment from a Duration']);
    expect(staticProblems({ fields: 'x: Number = readAt;' })).toEqual(['is Number; given Time (readAt)']);
  });

  test('a unit that does not exist, or goes round in a circle', () => {
    expect(staticProblems({ fields: 'x: MHw;' })).toEqual(['is MHw, which is not defined']);
    expect(staticProblems({ fields: 'x: EUR / MHw;' })).toEqual(['MHw is not a unit']);
    expect(staticProblems({ fields: 'x: MWh = 5 MHw;' })).toEqual(['5 MHw: MHw is not a unit']);
    expect(staticProblems({ more: 'unit A1 = B1 * h; unit B1 = A1 / h;' })).toEqual(['is made of something that is not a unit', 'is made of something that is not a unit']);
    expect(staticProblems({ more: 'unit h;' })).toEqual(['h is already a unit']);
  });

  test('values fill the fields in their order, or by name; `10 Desk` is not two values', () => {
    const payload = (line: string) => {
      const model = battery({ lines: line });
      expect(model.problems).toEqual([]);
      return simulate(model).messages[0].payload;
    };
    expect(payload('A -> Sold(Desk, 10) -> B')).toEqual({ lamp: { ref: 'Desk' }, pieces: 10 });
    expect(payload('A -> Sold(pieces: 10, lamp: Desk) -> B')).toEqual({ lamp: { ref: 'Desk' }, pieces: 10 });
    expect(payload('A -> Sold(Desk, pieces: 10) -> B')).toEqual({ lamp: { ref: 'Desk' }, pieces: 10 });
    expect(staticProblems({ lines: 'A -> Sold(10 Desk) -> B' })).toEqual(['10 Desk: Desk is not a unit', 'Sold carries lamp, pieces; given 1 value']);
  });

  test('a bare word is not a text, and a choice is one of its enum', () => {
    const said = (given: string) => staticProblems({ more: 'enum Place { North, South } type Maker { name: Text; place: Place; }', fields: 'note: Text?; place: Place?; maker: Maker?;', given });
    expect(said('note: "old"; place: North; maker: { name: "Volt"; place: South; };')).toEqual([]);
    expect(said('note: old;')).toEqual(['is Text, written in quotes; given old']);
    expect(said('place: Nort;')).toEqual(['is North, South; given Nort']);
    expect(said('maker: { name: Volt; place: Sout; };')).toEqual(['is Text, written in quotes; given Volt', 'is North, South; given Sout']);
    const told = (value: string) => staticProblems({ more: 'enum Place { North, South } message Told { name: Text; place: Place?; }', lines: `A -> Told(${value}) -> B` });
    expect([told('"Volt", none'), told('"Volt", North'), told('"Volt"')]).toEqual([[], [], []]);
    expect(told('Volt, Nort')).toEqual(['Told.name is Text; given a word', 'Told.place is North, South; given Nort']);
    expect(told('none, North')).toEqual(['Told.name is Text; given none']);
    expect(staticProblems({ fields: 'note: symbol;' })).toEqual(['is symbol, which is not defined']);
  });

  test('a container says in brackets what is in it, and `?` belongs to what it follows', () => {
    expect(staticProblems({ fields: 'all: List<MWh>; some: List<MWh?>?; by: Dict<Number, List<EUR / MWh>>; limit: Range<MWh>?;' })).toEqual([]);
    const field = (type: string) => (parseSystem(`system S { entity A { x: ${type}; } }`).decls[0] as { fields: { type: unknown }[] }).fields[0].type;
    expect(field('List<MWh?>')).toEqual({ t: 'list', of: { t: 'optional', of: { t: 'named', name: 'MWh' } } });
    expect(field('List<MWh>?')).toEqual({ t: 'optional', of: { t: 'list', of: { t: 'named', name: 'MWh' } } });
    expect(field('Dict<Quarter, MW>')).toEqual({ t: 'dict', key: { t: 'named', name: 'Quarter' }, value: { t: 'named', name: 'MW' } });
    expect(() => battery({ fields: 'all: list of MWh;' })).toThrow('a container is written with what is in it in brackets: List<MWh>');
    expect(() => battery({ fields: 'all: range of MWh;' })).toThrow('Range<MWh>');
    expect(() => battery({ fields: 'at: map Quarter to MWh;' })).toThrow('Dict<Part, Location>');
    const formatted = formatPulse('system S { entity A { x: List< EUR/MWh ? > ?; y: Dict<Quarter,List<MW>>; } }');
    expect(formatted).toContain('x: List<EUR / MWh?>?;');
    expect(formatted).toContain('y: Dict<Quarter, List<MW>>;');
  });

  test('a named value names a field of the message, once, and leaves no field out', () => {
    expect(staticProblems({ lines: 'A -> Sold(lamp: Desk, count: 10) -> B' })).toContain('Sold has no count; it carries lamp, pieces');
    expect(staticProblems({ lines: 'A -> Sold(Desk, lamp: Desk, pieces: 1) -> B' })).toContain('Sold.lamp is given twice');
    expect(staticProblems({ lines: 'A -> Sold(pieces: 10) -> B' })).toEqual(['Sold.lamp is not given']);
    expect(staticProblems({ lines: 'A -> Sold(lamp: Desk) -> B' })).toEqual(['Sold carries lamp, pieces; given 1 value']);
    expect(() => battery({ lines: 'A -> Sold(lamp: Desk, 10) -> B' })).toThrow('after a named value (lamp: …), every value is named');
  });

  test('a name alone takes the field of that name, never one because its type fits', () => {
    const given = (line: string) => battery({ fields: 'left: MWh;', lines: `A -> Reading(Big, 1, now()) -> A\n change Big by A from Reading { ${line} }` });
    const told = (line: string) => given(line).problems.filter((f) => f.subject !== 'Big').map((f) => f.detail);
    expect(told('left;')).toEqual(['Reading has no left; it carries battery, charge, at']);
    expect(told('charge;')).toEqual(['Battery has no charge']);
    expect(() => given('...Reading;')).toThrow('name what is taken: { price; description; }');
    expect(() => battery({ lines: 'change Big by A { left; }' })).toThrow('give left a value: left: …, or say what it is taken from');
    expect(() => battery({ lines: 'change Big by A from Reading, Sold { left; }' })).toThrow('say which one it is taken from: left: Reading.left');
    const written = given('left: Reading.charge;');
    expect(told('left: Reading.charge;')).toEqual([]);
    expect(base(simulate(written).views.at(-1)!.state.get('Big')!.fields.left)).toBe(1 * 3600);
  });

  test('the report shows units, and formatting keeps them', () => {
    expect(formatRun(simulate(battery({ lines: 'A -> Reading(Big, Big.capacity, now()) -> B' })))).toContain('Reading(Big, Big.capacity = 6 MWh, now() = 0:00 + 1s)');
    const source = 'system X {\n  unit MWh = MW * h;\n  type T { price: List<EUR / MWh>; left: MWh = 25 MWh + 15min * x; }\n}\n';
    expect(formatPulse(source)).toBe(source);
  });
});
