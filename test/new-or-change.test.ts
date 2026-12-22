// `new or change Command[q] by Planner { … }`: makes the thing if it is not there, and changes it if it is.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { base } from './helpers';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';

const system = `system Fleet {
  unit MW;
  knowledge Steering {
    entity Battery { limit: MW; }
    entity Command[battery: id Battery, slot: Number] {
      power: MW;
      double: MW = power * 2;
    }
    entity Log { commands: List<Command>; }
    message Trade { battery: id Battery; slot: Number; power: MW; }
    message Follow { command: Command; }
    message Price { power: MW; }
  }
  module Market { knows: Steering; }
  module Planner { knows: Steering; writes: Command, Log; }
  module Reserve { knows: Steering; }
  module Site { knows: Steering; }
}`;
const play = (stories: string, power = 'power: MW;') => {
  const scenario = `scenarios for "x.pulse" { scenario S { run until 1h; Battery North { limit: 5; } ${stories} } }`;
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system.replace('power: MW;', power), 's.pulse': scenario } }));
  return {
    run, end: run.views.at(-1)!.state,
    problems: run.model.problems.map((p) => `${p.kind}: ${p.detail}`),
    odd: run.knowledgeViolations.flatMap((v) => v.problems),
  };
};
const trade = (at: string, power: number, by = 'Planner') => `story T${at.replace(/\W/g, '')} at ${at} {
  Market -> Trade(North, 1, ${power}) -> ${by}
  new or change Command[North, 1] by ${by} from Trade { power; }
  ${by} -> Follow(Command[North, 1]) -> Site
}`;

test('the first line makes it, every later one changes it, and the trace says which', () => {
  const r = play(`${trade('1min', 2)} ${trade('2min', 3)}`);
  expect([r.problems, r.odd]).toEqual([[], []]);
  expect(base(r.end.get('Command[North, 1]')!.fields.power)).toBe(3);
  const made = r.run.events.filter((e) => e.label.startsWith('Command[North, 1]')).map((e) => e.kind);
  expect(made).toEqual(['new', 'change']);
});

test('a repeating story or a loop may make it once and change it after', () => {
  const r = play(`story Trades at 1min every 1min until 3min {
    Market -> Trade(North, 1, 2) -> Planner
    new or change Command[North, 1] by Planner from Trade { power; }
  }`);
  expect([r.problems, r.odd]).toEqual([[], []]);
  expect(r.run.events.filter((e) => e.label.startsWith('Command[North, 1]')).map((e) => e.kind)).toEqual(['new', 'change', 'change']);
});

test('a position that adds up trades: what it was is its default the first time, and without one that is an error', () => {
  const position = (field: string) => play(`story A at 1min {
    Market -> Trade(North, 1, 2) -> Planner
    new or change Command[North, 1] by Planner from Trade { power: self.power + Trade.power; }
  } story B at 2min {
    Market -> Trade(North, 1, 1) -> Planner
    new or change Command[North, 1] by Planner from Trade { power: self.power + Trade.power; }
  }`, field);
  const added = position('state power: MW = 0;');
  expect([added.problems, added.odd]).toEqual([[], []]);
  expect(base(added.end.get('Command[North, 1]')!.fields.power)).toBe(3);
  expect(position('power: MW;').problems).toContain('error: Command[North, 1].power: self.power + Trade.power uses power, which has no value yet: only this line gives it one');
});

test('it passes the checks of a change: the message says which one it is about', () => {
  const r = play(`story T at 1min {
    Market -> Price(1) -> Planner
    new or change Command[North, 1] by Planner from Price { power; }
  }`);
  expect(r.problems).toContainEqual(expect.stringContaining('Command[North, 1] is changed from Price, which does not say which Command it is about'));
});

test('two parties of one kind: whoever comes first owns it, reported before the run, also where they do not meet on one thing', () => {
  const r = play(`${trade('1min', 2)} ${trade('2min', 3, 'Reserve')}`);
  const twice = 'owner: is made or changed by Planner and by Reserve: whoever comes first owns the one they meet on, and the other changes somebody else\'s';
  expect(r.problems).toContain(twice);
  expect(r.odd).toContain("changes Command[North, 1], which is Planner's: only Planner changes it");
  const apart = play(`${trade('1min', 2)} story Other at 2min {
    Market -> Trade(North, 2, 3) -> Reserve
    new or change Command[North, 2] by Reserve from Trade { power; }
  }`);
  expect(apart.problems).toContain(twice);
});

test('a copy held after it changes is noticed before the run, as after a change', () => {
  const r = play(`${trade('1min', 2)} story Logs at 90s {
    new Log Day by Planner { commands: [Command[North, 1]]; }
    change Day by Planner { commands: self.commands + [Command[North, 1]]; }
  } ${trade('2min', 3)}`);
  expect(r.problems.filter((p) => p.startsWith('stale-copy'))).toHaveLength(1);
});

test('who makes or changes it is said; the formatter keeps the line as it reads', () => {
  expect(() => play('story T at 1min { new or change Command[North, 1] { power: 1; } }')).toThrow('say who makes or changes it: new or change Command[North, 1] by …');
  expect(formatPulse('new  or change Command[North, 1] by Planner from Trade {power;}\n')).toBe('new or change Command[North, 1] by Planner from Trade { power; }\n');
});
