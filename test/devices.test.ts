// Devices that run: a command is a message with an `on`, a loop goes round on the device's own cycle, `let` and `if` are steps.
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
    device Battery {
      state charge: MWh;
      state power: MW = 0;
      state wanted: MW = 0;
      ${battery}
    }
    entity Plan { power: MW; }
    message Setpoint { power: MW; }
    message Empty;
  }
  module Controller { knows: Site; writes: Plan; }
  ${more}
}`;

const holds = `on Setpoint(power) => hold(power);
      action hold(p: MW) { wanted = p; }
      every 1min {
        let next = charge - wanted * 1min;
        if next < 0 MWh then { power = 0; } else { power = wanted; charge = next; }
      }`;

const play = (battery: string, stories: string, more = '', until = '10min') => simulate(compile({
  scenarioFile: 's.pulse',
  files: {
    'x.pulse': system(battery, more),
    's.pulse': `scenarios for "x.pulse" { scenario A {
      run until ${until};
      Battery Bess { charge: 0.1; }
      ${stories}
    } }`,
  },
}));

const charge = (r: ReturnType<typeof play>, minute: number) => {
  const view = [...r.views].reverse().find((v) => v.time <= minute * 60)!;
  return Math.round(baseOf(view.state.get('Bess')!.fields.charge)! / 3600 * 1000) / 1000;
};

test('a loop holds a setpoint until the battery is empty, and the command carries no end; saying nothing, it is reported', () => {
  const r = play(holds, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }');
  // A rate says it exactly (see rates.test.ts); the loop only samples it.
  expect(r.model.problems.map((p) => p.kind)).toEqual(['sampled']);
  // 3 MW for a minute is 0.05 MWh: two rounds, then empty.
  expect(charge(r, 2)).toBe(0.05);
  expect(charge(r, 3)).toBe(0);
  expect(charge(r, 9)).toBe(0);
  expect(show(r.views.at(-2)!.state.get('Bess')!.fields.power)).toBe('0 MW');
});

test('at one moment the story and the action it starts come first, then the loops in the order they are declared', () => {
  const r = play(`${holds}
      every 1min { wanted = wanted; }`, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }');
  const at2 = r.events.filter((e) => e.time === 120).map((e) => e.kind);
  expect(at2).toEqual(['message', 'loop']);
  // The round at 2min already uses the new setpoint.
  expect(charge(r, 2)).toBe(0.05);
});

test('a round that changes nothing is no event, and a loop runs to the horizon, which it includes', () => {
  const r = play(`every 1min { if charge > 1 MWh then { charge = 0; } }`, '');
  expect(r.events.filter((e) => e.kind === 'loop')).toEqual([]);
  const counted = play(`state rounds: Number = 0;
      every 1min { rounds = rounds + 1; }`, '');
  expect(counted.views.at(-1)!.state.get('Bess')!.fields.rounds).toBe(11);
});

test('a loop that reads what a module made is reported, like anybody', () => {
  const r = play('every 1min { power = last(map(p in Plan: p.power)); }',
    'story Plans at 1min { new Plan Evening by Controller { power: 2; } Controller -> Setpoint(2) -> Bess }');
  expect(r.knowledgeViolations.flatMap((v) => v.problems)).toContainEqual(expect.stringContaining("which is Controller's"));
});

test('what takes time is an action, not a loop; behaviour in a module is an error', () => {
  const r = play('every 1min { wait 10s; }', '');
  expect(r.model.problems.filter((p) => p.kind === 'error').map((p) => p.detail)).toEqual(['wait 10s: a loop does what it does at once; what takes time is an action, started by a message']);
  expect(() => parseSystem(system('', 'module Other { knows: Site; every 1min { } }'))).toThrow(/a module has no behaviour \(`every`\)/);
  expect(() => parseSystem(system('', 'module Other { on Setpoint(p) => hold(p); }'))).toThrow(/a module has no behaviour \(`on`\)/);
});

test('a loop says what a story waits for', () => {
  const r = play(`${holds}
      state said: Bool = false;
      every 1min { if charge <= 0 MWh and not said then { said = true; emit Empty(); } }`,
  `story Call at 2min { Controller -> Setpoint(3) -> Bess }
      story Told at 0s { Bess -> Empty() -> Controller }`);
  expect(r.stuck).toEqual([]);
  expect(r.messages.find((m) => m.type === 'Empty')!.time).toBe(3 * 60);
});

test('the formatter keeps `on`, `every` and the steps of an `if` as they read', () => {
  const written = 'device B {\n  on Setpoint(power)=>hold( power );\n  every 1s {\n    let next = charge-1;\n    if next < 0 then  { power = 0; }\n    else { charge = next; }\n  }\n}\n';
  expect(formatPulse(written)).toBe('device B {\n  on Setpoint(power) => hold(power);\n  every 1s {\n    let next = charge - 1;\n    if next < 0 then { power = 0; } else { charge = next; }\n  }\n}\n');
});

test('run from: the run and the loops begin there, and no story starts before it', () => {
  const counted = (stories: string) => simulate(compile({
    scenarioFile: 's.pulse',
    files: {
      'x.pulse': system(`state rounds: Number = 0;
      every 1min { rounds = rounds + 1; }`),
      's.pulse': `scenarios for "x.pulse" {
        scenario A { run from 14:30 until 14:40; Battery Bess { charge: 0.1; } ${stories} }
        scenario B extends A { }
      }`,
    },
  }));
  const r = counted('');
  expect(r.begins).toBe(14.5 * 3600);
  expect(r.views[0].time).toBe(14.5 * 3600);
  expect(r.events.find((e) => e.kind === 'loop')!.time).toBe(14.5 * 3600);
  expect(r.views.at(-1)!.state.get('Bess')!.fields.rounds).toBe(11);
  expect(() => counted('story Early at 14:00 { Controller -> Setpoint(1) -> Bess }')).toThrow('story Early starts at 14:00, before the run begins at 14:30');
});

test('a device says only when a line of a story happens: what no story has, or an action says while nobody waits, is reported once', () => {
  const empties = `${holds}
      every 1min { if charge <= 0 MWh then { emit Empty(); } }`;
  const call = 'story Call at 2min { Controller -> Setpoint(3) -> Bess }';
  const said = (r: ReturnType<typeof play>) => r.knowledgeViolations.flatMap((v) => v.problems.map((p) => `${v.module} ${p}`));
  expect(said(play(empties, call))).toEqual(['Bess says Empty, and no story has that line']);
  // A loop goes round whatever the stories do: while nobody waits, it says it for nobody. An action is started by the design, and is reported.
  expect(said(play(empties, `${call}\n      story Told at 0s { Bess -> Empty() -> Controller }`))).toEqual([]);
  const told = `${holds.replace('action hold(p: MW) { wanted = p; }', 'action hold(p: MW) { wanted = p; emit Empty(); }')}`;
  expect(said(play(told, `${call}\n      story Told at 5min { Bess -> Empty() -> Controller }`))).toEqual(['Bess says Empty, and no story waits for it then']);
});

test('a part of a list: from one place until another, either end open, and below zero from the end', () => {
  const sums = (formula: string) => play(`state sum: Number = 0;
      state power: list of Number = [1, 2, 3, 4, 5];
      every 1min { sum = sum(${formula}); }`, '', '', '0s').views.at(-1)!.state.get('Bess')!.fields.sum;
  expect(['power[1..3]', 'power[..2]', 'power[3..]', 'power[-2..]', 'power[-10..2]', 'power[4..9]', 'power[2..2]'].map(sums)).toEqual([5, 3, 9, 9, 3, 5, 0]);
  expect(formatPulse('x = power[ 1 .. 3 ] + a[-60 ..] + b[..i + 1];\n')).toBe('x = power[1..3] + a[-60..] + b[..i + 1];\n');
  expect(play('every 1min { charge = sum([charge][0 MWh..]); }', '').model.problems.map((p) => p.detail)).toContainEqual(expect.stringContaining('a place in a list is a Number, not MWh'));
});
