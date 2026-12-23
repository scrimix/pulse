// Devices that are told: a command is a message with an `on`, `let` and `if` are steps, a state says itself, and nothing runs on a cycle of its own.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { baseOf, show } from '../src/core/values';
import { parseSystem } from '../src/language/parser';
import { formatPulse } from '../src/language/format';

const system = (battery: string, more = '') => `system X {
  unit MW;
  unit MWh = MW * h;
  knowledge Site {
    entity Plan { power: MW; }
    message Setpoint { power: MW; }
    message Empty;
  }

  device Battery {
    knows: Site;
    state charge: MWh;
    state power: MW = 0;
    state wanted: MW = 0;
    ${battery}
  }
  module Controller { knows: Site; writes: Plan; }
  ${more}
}`;

const holds = `on Setpoint(asked) => hold(asked);
      action hold(p: MW) {
        let next = charge - p * 1min;
        if next < 0 MWh then { power = 0; Empty; } else { power = p; charge = next; }
      }
      in Giving {}
      in Empty {}`;

const build = (battery: string, stories: string, more = '', until = '10min') => compile({
  scenarioFile: 's.pulse',
  files: {
    'x.pulse': system(battery, more),
    's.pulse': `scenarios for "x.pulse" { scenario A {
      run until ${until};
      Battery Bess { charge: 0.1; }
      ${stories}
    } }`,
  },
});
const play = (...args: Parameters<typeof build>) => simulate(build(...args));

const charge = (r: ReturnType<typeof play>, minute: number) => {
  const view = [...r.views].reverse().find((v) => v.time <= minute * 60)!;
  return Math.round(baseOf(view.state.get('Bess')!.fields.charge)! / 3600 * 1000) / 1000;
};

test('`let` and `if` are steps of an action; nothing runs on a cycle of its own', () => {
  const r = play(holds, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }\n      story Again at 3min { Controller -> Setpoint(3) -> Bess }');
  expect(charge(r, 2)).toBe(0.05);
  expect(charge(r, 3)).toBe(0);
  expect(() => parseSystem(system('every 1min { charge = 0; }'))).toThrow(/nothing runs on a cycle of its own: .* until something holds .* is a story/);
});

test('an action that reads what a module made is reported, like anybody', () => {
  const r = play('on Setpoint(asked) => hold(asked); action hold(p: MW) { power = last(map(x in Plan: x.power)); }',
    'story Plans at 1min { new Plan Evening by Controller { power: 2; } Controller -> Setpoint(2) -> Bess }');
  expect(r.knowledgeViolations.map((v) => [v.module, v.rule])).toContainEqual(['Bess', 'Bess: on Setpoint(asked) => hold(asked)']);
  expect(r.knowledgeViolations.flatMap((v) => v.problems)).toContainEqual(expect.stringContaining("which is Controller's"));
  // What it reads after a wait is judged too.
  const later = play('on Setpoint(asked) => hold(asked); action hold(p: MW) { wait 10s; power = last(map(x in Plan: x.power)); }',
    'story Plans at 1min { new Plan Evening by Controller { power: 2; } Controller -> Setpoint(2) -> Bess }');
  expect(later.knowledgeViolations.find((v) => v.rule === 'Bess: on Setpoint(asked) => hold(asked)')!.time).toBe(70);
});

test('behaviour in a module is an error', () => {
  expect(() => parseSystem(system('', 'module Other { knows: Site; every 1min { } }'))).toThrow(/a module has no behaviour \(`every`\)/);
  expect(() => parseSystem(system('', 'module Other { on Setpoint(p) => hold(p); }'))).toThrow(/a module has no behaviour \(`on`\)/);
});

test('going into a state says it, and a story that waits for it goes on', () => {
  const r = play(holds, `story Call at 2min { Controller -> Setpoint(7) -> Bess }
      story Told at 0s { Bess -> Empty() -> Controller }`);
  expect(r.stuck).toEqual([]);
  expect(r.messages.find((m) => m.type === 'Empty')!.time).toBe(2 * 60);
});

test('the formatter keeps `on` and the steps of an `if` as they read', () => {
  const written = 'device B {\n  on Setpoint(asked)=>hold( asked );\n  action hold(p: MW) {\n    let next = charge-1;\n    if next < 0 then  { power = 0; }\n    else { charge = next; }\n  }\n}\n';
  expect(formatPulse(written)).toBe('device B {\n  on Setpoint(asked) => hold(asked);\n  action hold(p: MW) {\n    let next = charge - 1;\n    if next < 0 then { power = 0; } else { charge = next; }\n  }\n}\n');
});

test('run from: the run begins there, and no story starts before it', () => {
  const run = (stories: string) => simulate(compile({
    scenarioFile: 's.pulse',
    files: {
      'x.pulse': system(''),
      's.pulse': `scenarios for "x.pulse" {
        scenario A { run from 14:30 until 14:40; Battery Bess { charge: 0.1; } ${stories} }
        scenario B extends A { }
      }`,
    },
  }));
  const r = run('');
  expect(r.begins).toBe(14.5 * 3600);
  expect(r.views[0].time).toBe(14.5 * 3600);
  expect(() => run('story Early at 14:00 { Controller -> Setpoint(1) -> Bess }')).toThrow('story Early starts at 14:00, before the run begins at 14:30');
});

test('a story that gets to the line later, while the device is still in that state, goes on at once', () => {
  const r = play(holds, 'story Call at 2min { Controller -> Setpoint(7) -> Bess }\n      story Told at 5min { Bess -> Empty() -> Controller }');
  expect([r.knowledgeViolations, r.stuck]).toEqual([[], []]);
  expect(r.messages.find((m) => m.type === 'Empty')!.time).toBe(5 * 60);
  // A reading is said when the story says it: a message that is none of its states.
  const read = play(holds, 'story Reads at 1min { Bess -> Setpoint(Bess.power) -> Controller }');
  expect([read.model.problems, read.stuck, read.messages.map((m) => m.time)]).toEqual([[], [], [60]]);
});

test('a part of a list: from one place until another, either end open, and below zero from the end', () => {
  const sums = (formula: string) => play(`state power: List<Number> = [1, 2, 3, 4, 5];
      total: Number = sum(${formula});`, '', '', '0s').views.at(-1)!.state.get('Bess')!.fields.total;
  expect(['power[1..3]', 'power[..2]', 'power[3..]', 'power[-2..]', 'power[-10..2]', 'power[4..9]', 'power[2..2]'].map(sums)).toEqual([5, 3, 9, 9, 3, 5, 0]);
  expect(formatPulse('x = power[ 1 .. 3 ] + a[-60 ..] + b[..i + 1];\n')).toBe('x = power[1..3] + a[-60..] + b[..i + 1];\n');
  expect(build('bad: MWh = sum([charge][0 MWh..]);', '').problems.map((p) => p.detail)).toContainEqual(expect.stringContaining('a place in a list is a Number, not MWh'));
});
