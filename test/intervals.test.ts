// Intervals: `12:45..13:20`, and types whose intervals sit on a split (`type Quarter = Interval every 15min;`).
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { clockText, intervalText } from '../src/language/clock';
import { coloured } from '../src/language/colours';
import { formatPulse } from '../src/language/format';
import { base } from './helpers';

const system = (more = '') => `system Grid {
  unit MW;
  unit MWh = MW * h;
  type Quarter = Interval every 15min;
  type Shift = Interval every 8h from 6:00;
  knowledge Balancing {
    entity Battery;
    entity Command[battery: id Battery, quarter: Quarter] {
      power: MW;
      before: MW? = Command[battery, quarter.previous].power;
      delivered: MWh = sum(f in Fulfilment: f.power * overlap(f.period, quarter));
    }
    entity Fulfilment { period: Interval; power: MW; }
    entity Note { at: Time; quarter: Quarter = Quarter(at); shift: Shift = Shift(at); inTime: Bool = at in quarter; }
    message Follow { command: Command; }
    message Tick { quarter: Quarter; end: Time; }
    ${more}
  }
  module Planner { knows: Balancing; writes: Command, Fulfilment, Note; }
  module Site { knows: Balancing; }
}`;
const play = (body: string, more?: string, scene = '') => {
  const scenario = `scenarios for "x.pulse" { ${scene} scenario S { run until 2d; Battery North; ${body} } }`;
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system(more), 's.pulse': scenario } }));
  const state = run.views.at(-1)!.state;
  return { run, at: (name: string) => base(state.get(name)?.fields), names: [...state.keys()], errors: run.model.problems.map((p) => p.detail), odd: run.knowledgeViolations.flatMap((v) => v.problems), said: run.events.filter((e) => e.kind === 'message').map((e) => `${clockText(e.time)} ${e.label}`) };
};
const h = 3600;

describe('times of day', () => {
  test('are moments, counted from the start of the scenario', () => {
    const r = play('story A at 1d + 8:30 { Planner -> Tick(8:30, 1d + 12:45) -> Site }');
    expect([r.errors, r.run.messages.map((m) => [m.time, base(m.payload.end)])]).toEqual([[], [[32.5 * h, 36.75 * h]]]);
    expect(play('story A at 1:00 { wait 12:45; }').errors).toEqual(['is Duration; given Time (12:45)']);
    expect(() => play('story A at 12:75 { }')).toThrow('12:75 is no time of day');
  });

  test('as text', () => {
    expect([0, 12.75 * h, 41 * h, 45 * 60 + 5].map(clockText)).toEqual(['0:00', '12:45', '1d + 17:00', '0:45 + 5s']);
    expect([intervalText([41 * h, 43 * h]), intervalText([23 * h, 25 * h])]).toEqual(['1d + 17:00..19:00', '23:00..1d + 1:00']);
  });
});

describe('an interval', () => {
  test('can be any, and overlaps the quarters it touches', () => {
    // Called at 12:45, it runs from 12:53 to 13:20.
    const r = play(`story Call at 12:45 {
      new Fulfilment First by Planner { period: 12:45 + 8min .. 12:45 + 35min; power: 4; }
      for q: Quarter in 12:45..13:30 { new Command[North, q] by Planner { power: 4; } Planner -> Follow(Command[North, q]) -> Site }
    }`);
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.at('First')!.period).toEqual({ interval: [12 * h + 53 * 60, 13 * h + 20 * 60] });
    expect(['12:45', '13:00', '13:15'].map((q) => Number(r.at(`Command[North, ${q}]`)!.delivered) / 4 / 60)).toEqual([7, 15, 5]);
    expect(r.run.events.find((e) => e.kind === 'new')!.label).toContain('12:53..13:20');
  });

  test('its end is not in it, and an interval is in one that holds all of it', () => {
    const holds = (formula: string) => play('', `constraint C { kind: quality; formula { ${formula} } }`).run.violations.length === 0;
    expect(['12:45 in 12:45..13:00', '13:00 in 12:45..13:00', '12:45..13:00 in 12:00..13:00', '12:45..13:01 in 12:00..13:00', 'Quarter(12:50) in 12:00..13:00'].map(holds)).toEqual([true, false, true, false, true]);
  });
});

describe('the quarters of an interval, in a formula', () => {
  const lasts = (formula: string) => play('Fulfilment F { period: 12:53..13:20; power: 1; }', `constraint C { kind: quality; formula { ${formula} } }`);
  const holds = (formula: string) => { const r = lasts(formula); expect(r.errors).toEqual([]); return r.run.violations.length === 0; };
  test('are those that have a part of it, in order', () => {
    expect(holds('forall f in Fulfilment: map(q: Quarter in f.period: q) == map(q in [12:45, 13:00, 13:15]: Quarter(q))')).toBe(true);
    expect(holds('forall f in Fulfilment: map(q: Quarter, i in f.period: overlap(q, f.period)) == [7min, 15min, 5min]')).toBe(true);
    expect(holds('forall q: Quarter in 12:00..13:00: q.length == 15min')).toBe(true);
    expect(holds('count(q: Quarter in 12:00..13:00 where q.start > 12:15) == 2')).toBe(true);
  });
  test('what they are of has to be said', () => {
    expect(lasts('count(q in 12:00..13:00) == 4').errors).toEqual(['q in 12:00..13:00: say what of it: q: Quarter in 12:00..13:00']);
    expect(lasts('count(q: Battery in 12:00..13:00) == 4').errors).toContain('q: Battery: Battery is not a type with a split (type Quarter = Interval every 15min;)');
    expect(lasts('count(q: Quarter in Fulfilment) == 4').errors).toEqual(['q: Quarter in Fulfilment: Fulfilment is not an Interval']);
  });
});

describe('a type with a split', () => {
  test('the one a moment falls in; the split can start later than midnight', () => {
    const r = play('Note Noon { at: 12:50; } Note Night { at: 1d + 5:00; }');
    expect(r.errors).toEqual([]);
    expect(r.at('Noon')).toMatchObject({ quarter: { interval: [12.75 * h, 13 * h] }, shift: { interval: [6 * h, 14 * h] }, inTime: true });
    expect(r.at('Night')!.shift).toEqual({ interval: [22 * h, 30 * h] });
  });

  test('is a key, written by its start, and the one before it is found', () => {
    const r = play(`story A at 12:00 { ${['12:45', '12:30 + 30min'].map((q, k) => `new Command[North, ${q}] by Planner { power: ${k + 1}; } Planner -> Follow(Command[North, ${q}]) -> Site`).join(' ')} }`);
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.names.filter((n) => n.startsWith('Command'))).toEqual(['Command[North, 12:45]', 'Command[North, 13:00]']);
    expect([r.at('Command[North, 12:45]')!.before, r.at('Command[North, 13:00]')!.before]).toEqual([null, 1]);
  });

  test('a second one for the same quarter is reported', () => {
    const one = 'new Command[North, 12:45] by Planner { power: 1; } Planner -> Follow(Command[North, 12:45]) -> Site';
    expect(play(`story A at 12:00 { ${one} } story B at 12:10 { ${one.replaceAll('12:45', '12:30 + 15min')} }`).odd).toContain('Command[North, 12:45] already exists: there is one Command per battery, quarter');
  });
});

describe('a loop through a range', () => {
  test('a story for each quarter, when it ends', () => {
    const r = play('story Measured for q: Quarter in 12:15..13:00 at q.end { Planner -> Tick(q, q.end) -> Site } story After after Measured[12:30] { Planner -> Tick(13:00, 13:15) -> Site }');
    expect(r.errors).toEqual([]);
    expect(r.run.model.scenario.stories.map((s) => s.name)).toEqual(['Measured[12:15]', 'Measured[12:30]', 'Measured[12:45]', 'After']);
    expect(r.said).toEqual([
      '12:30 Planner -> Tick(12:15, Quarter(12:15).end = 12:30) -> Site', '12:45 Planner -> Tick(12:30, Quarter(12:30).end = 12:45) -> Site',
      '12:45 + 1s Planner -> Tick(13:00, 13:15) -> Site', '13:00 Planner -> Tick(12:45, Quarter(12:45).end = 13:00) -> Site',
    ]);
  });

  test('pairs with a quarter, over a day later, and things that are there from the start', () => {
    const r = play(`for q: Quarter in 1d + 17:00..1d + 17:30 { Command[North, q] { power: 1; } }
      story A at 0:00 { for (q: Quarter, power) in [(12:00, 2), (12:15, 3)] { new Command[North, q] by Planner { power: power; } Planner -> Follow(Command[North, q]) -> Site } }`);
    expect(r.errors).toEqual([]);
    expect(r.names.filter((n) => n.startsWith('Command'))).toEqual(['Command[North, 1d + 17:00]', 'Command[North, 1d + 17:15]', 'Command[North, 12:00]', 'Command[North, 12:15]']);
  });

  const made = (lines: string, scene = '') => play(`story A at 0:00 { ${lines} }`, undefined, scene);
  const commands = (r: ReturnType<typeof play>) => r.names.filter((n) => n.startsWith('Command'));

  test('from the quarter of the loop around it, by itself or by its start and end', () => {
    for (const range of ['q..q + 30min', 'q.start..q.start + 30min', 'q..q.next.end']) {
      const r = made(`for q: Quarter in 12:00..12:15 { for r: Quarter in ${range} { new Command[North, r] by Planner { power: 1; } } }`);
      expect([r.errors, commands(r)]).toEqual([[], ['Command[North, 12:00]', 'Command[North, 12:15]']]);
    }
    expect(() => made('for q: Quarter in 12:00..12:15 { for r: Quarter in q..q + 20min { } }')).toThrow('12:20 is not where a Quarter starts or ends');
  });

  test('the next quarter is a key like any other: made, sent, changed and read', () => {
    const r = made(`for q: Quarter in 12:00..12:15 {
      new Command[North, q.next] by Planner { power: 1; }
      Planner -> Follow(Command[North, q.next]) -> Site
      change Command[North, q.next] by Planner { power: 3; }
    }`);
    expect([r.errors, r.odd, commands(r), r.at('Command[North, 12:15]')!.power]).toEqual([[], [], ['Command[North, 12:15]'], 3]);
    const twice = made('for q: Quarter in 12:00..12:30 { new Command[North, q] by Planner { power: 1; } new Command[North, q.next] by Planner { power: 1; } }');
    expect(twice.odd).toEqual(['Command[North, 12:15] already exists: there is one Command per battery, quarter']);
    expect(() => made('for q: Quarter in 12:00..12:15 { new Command[North, q.nxt] by Planner { power: 1; } }')).toThrow('not Quarter(12:00).nxt');
  });

  test('a scene and a list are given the next quarter too', () => {
    const scene = 'scene Both(q: Quarter) { new Command[North, q] by Planner { power: 1; } new Command[North, q.next] by Planner { power: 1; } }';
    expect(commands(made('for q: Quarter in 12:00..12:15 { play Both(q.next) }', scene))).toEqual(['Command[North, 12:15]', 'Command[North, 12:30]']);
    expect(commands(made('for q: Quarter in 12:00..12:15 { for r: Quarter in [q, q.next] { new Command[North, r] by Planner { power: 1; } } }'))).toEqual(['Command[North, 12:00]', 'Command[North, 12:15]']);
  });

  test('says what is wrong', () => {
    const wrong = (loop: string) => () => play(`story A at 0:00 { for ${loop} { Planner -> Tick(q, 1:00) -> Site } }`);
    expect(wrong('q: Quarter in 12:10..13:00')).toThrow('12:10 is not where a Quarter starts or ends');
    expect(wrong('q: Quarter in 13:00..12:00')).toThrow('there is no Quarter in 13:00..12:00');
    expect(wrong('q: Battery in 12:00..13:00')).toThrow('Battery is not a type with a split (type Quarter = Interval every 15min); say only the name: q');
    expect(wrong('q: Quarter in now()..13:00')).toThrow('say from when until when, written out: 12:00..13:00, or a list: [12:00, 12:15]');
    expect(wrong('q in 12:00..13:00')).toThrow('the list is written out: for q in [ … ]');
  });
});

describe('what does not fit', () => {
  const given = (fields: string) => play(`Note N { at: 1:00; } Fulfilment F { ${fields} }`).errors;
  const formula = (text: string) => play('', `constraint C { kind: quality; formula { forall c in Command: ${text} } }`).errors;
  test('in what is given', () => {
    expect(given('period: 12:45; power: 1;')).toEqual(['is an Interval, written with both ends (12:45..13:00); given 12:45']);
    expect(given('period: 13:00..12:00; power: 1;')).toEqual(['13:00..12:00 ends before it starts']);
    expect(given('period: 3; power: 1;')).toEqual(['is an Interval; given Number (3)']);
    expect(play('story A at 0:00 { Planner -> Tick(12:50, 13:00) -> Site }').errors).toEqual(['Tick.quarter is Quarter, and none starts at 12:50']);
    expect(play('story A at 0:00 { Planner -> Tick(now(), 13:00) -> Site }').errors).toContain('Tick.quarter is Quarter; given Time (now()): Quarter(…) is the one a moment falls in');
    expect(play('story A at 0:00 { new Command[North, 12:50] by Planner { power: 1; } }').errors).toContain('Command.quarter is a Quarter, and none starts at 12:50');
  });
  test('in formulas', () => {
    expect(formula('c.quarter == 12:45')).toEqual([]);
    expect(formula('c.quarter.start < 12:45')).toEqual([]);
    expect(formula('c.quarter < 12:45')).toEqual(['c.quarter < 12:45: Quarter is no moment: take its start, end or length, or its previous or next']);
    expect(formula('c.quarter.middle == 12:45')).toEqual(['c.quarter.middle: Quarter has no middle; it has start, end, length, previous, next']);
    expect(formula('c.quarter == 12:50')).toEqual(['c.quarter == 12:50 is Quarter, and none starts at 12:50']);
    expect(formula('overlap(c.quarter, c.power) > 5min')).toEqual(['overlap(c.quarter, c.power): c.power is not an Interval']);
    expect(formula('overlap(c.quarter, 12:00..13:00) > 5min')).toEqual([]);
  });
  test('in the type', () => {
    expect(() => play('', 'type Q = Number every 15min;')).toThrow('only an Interval comes every so long');
    expect(() => play('', 'type Q = Interval every 0min;')).toThrow('a split takes some time');
  });
});

test('formatting and colours', () => {
  const once = formatPulse(system().replace('period: Interval; power: MW;', 'period: Interval = 12:00..13:00; power: MW; late: Interval = 12:00+8min..13:00;'));
  expect(formatPulse(once)).toBe(once);
  expect(once).toContain('type Quarter = Interval every 15min;');
  expect(once).toContain('= 12:00..13:00;');
  expect(once).toContain('= 12:00 + 8min .. 13:00;');
  expect(coloured('at 12:45 {')[1]).toMatchObject({ text: '12:45', colour: 'number' });
});
