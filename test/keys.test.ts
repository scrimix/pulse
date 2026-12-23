// `entity Command[battery: id Battery, slot: Number]`: a thing known by its key, `Command[North, 3]`, in stories and in formulas.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { base } from './helpers';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';

const system = (patch: (s: string) => string = String) => patch(`system Fleet {
  unit MW;
  knowledge Steering {
    entity Battery { limit: MW; }
    entity Command[battery: id Battery, slot: Number] {
      power: MW;
    }
    message Follow { command: Command; }
    message Done { battery: id Battery; slot: Number; power: MW; }
    constraint NoJump {
      kind: quality;
      formula { forall c in Command: if Command[c.battery, c.slot - 1] != none then c.power - Command[c.battery, c.slot - 1].power <= 2 MW }
    }
  }
  module Planner { knows: Steering; writes: Command; }
  module Site { knows: Steering; }
}`);
const play = (body: string, patch?: (s: string) => string) => {
  const scenario = `scenarios for "x.pulse" { scenario S { run until 1h; Battery North { limit: 5; } Battery South { limit: 5; } ${body} } }`;
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system(patch), 's.pulse': scenario } }));
  return { run, end: run.views.at(-1)!.state, errors: run.model.problems.map((p) => p.detail), odd: run.knowledgeViolations.flatMap((v) => v.problems), broken: run.violations.map((v) => `${v.constraint}/${v.key}`) };
};
const command = (key: string, power: number) => `new Command[${key}] by Planner { power: ${power}; } Planner -> Follow(Command[${key}]) -> Site`;
const story = (lines: string) => `story Plan at 5s { ${lines} }`;

describe('a thing known by its key', () => {
  test('has the values of its key, and is sent and changed like any other', () => {
    const r = play(story(`${command('North, 1', 2)} change Command[North, 1] by Planner { power: 3; } Planner -> Done(North, 1, Command[North, 1].power) -> Site`));
    expect([r.errors, r.odd, r.broken]).toEqual([[], [], []]);
    expect(base(r.end.get('Command[North, 1]')!.fields)).toEqual({ battery: { ref: 'North' }, slot: 1, power: 3 });
    expect(r.run.events.filter((e) => e.kind === 'new').map((e) => e.label)).toEqual(['Command[North, 1] { battery: North, slot: 1, power: 2 MW }']);
  });

  test('in a loop, only what differs is in the list', () => {
    const r = play(story('for (battery, slot, power) in [(North, 1, 2), (North, 2, 3), (South, 1, 5)] { new Command[battery, slot] by Planner { power: power; } Planner -> Follow(Command[battery, slot]) -> Site }'));
    expect(r.errors).toEqual([]);
    expect([...r.end.keys()].filter((id) => id.startsWith('Command'))).toEqual(['Command[North, 1]', 'Command[North, 2]', 'Command[South, 1]']);
  });

  test('a second one is a problem that the run reports, and the first one stays', () => {
    const r = play(story(`${command('North, 1', 2)} ${command('North, 1', 4)}`));
    expect(r.errors).toEqual([]);
    expect(r.odd).toContain('Command[North, 1] already exists: there is one Command per battery, slot');
    expect(base(r.end.get('Command[North, 1]')!.fields.power)).toBe(2);
    // Also where a loop makes it.
    const looped = play(story(`for power in [2, 4] { new Command[North, 1] by Planner { power: power; } Planner -> Follow(Command[North, 1]) -> Site }`));
    expect([looped.errors, looped.odd]).toEqual([[], ['Command[North, 1] already exists: there is one Command per battery, slot']]);
  });

  test('a formula looks it up by values, and gets none while there is no such thing', () => {
    const jump = (key: string) => play(story(`${command('North, 1', 1)} ${command(key, 4)}`)).broken;
    expect(jump('North, 2')).toEqual(['NoJump/Command[North, 2]']);
    expect(jump('South, 2')).toEqual([]); // another battery
    expect(jump('North, 3')).toEqual([]); // nothing in slot 2
  });

  test('is there from the start when the scenario declares it', () => {
    const r = play(`Command[North, 1] { power: 1; } ${story(command('North, 2', 4))}`);
    expect([r.errors, r.broken]).toEqual([[], ['NoJump/Command[North, 2]']]);
  });
});

describe('what is wrong with a key', () => {
  const errors = (lines: string, patch?: (s: string) => string) => play(story(lines), patch).errors;
  test('in a scenario', () => {
    expect(errors('new Command First by Planner { power: 1; } Planner -> Follow(First) -> Site')).toContain('Command is known by its key: write Command[battery, slot] with the values, not the name First');
    expect(errors(command('North', 1))).toContain('the key of Command is battery, slot; given 1 value');
    expect(errors(command('Nort, 1', 1))).toContain('Command.battery is a Battery; there is no Nort');
    expect(errors(command('Planner, 1', 1))).toContain('Command.battery is a Battery; there is no Planner');
    expect(errors('new Command[North, 1] by Planner { slot: 1; power: 1; } Planner -> Follow(Command[North, 1]) -> Site')).toContain('Command[North, 1] is given slot twice: it is in the brackets');
    expect(errors(`${command('North, 1', 1)} change Command[North, 1] by Planner { slot: 2; }`)).toContain('Command[North, 1].slot says which one it is: it does not change');
    expect(errors(`${command('North, 1', 1)} Planner -> Follow(Command[North, 2]) -> Site`)).toContain('Command[North, 2] never comes into being');
    expect(play('Battery[1] { limit: 5; }').errors).toContain('Battery[1]: Battery has no key. Give it a name, or the entity a key: entity Battery[…]');
    expect(() => errors('new Command[North, now()] by Planner { power: 1; }')).toThrow(/a key is written out here.*not now\(\)/);
  });

  test('in the system', () => {
    const none = 'wait 1s;';
    expect(errors(none, (s) => s.replace('slot: Number]', 'slot: List<Number>]'))).toContain('slot cannot be in a key: a key is a thing, a choice, a Number, a Text, a Time or a type with a split');
    // The leading fields alone are a lookup: the commands of that battery.
    expect(errors(none, (s) => s.replace('Command[c.battery, c.slot - 1] != none', 'count(x in Command[c.battery]) > 0'))).toEqual([]);
    expect(errors(none, (s) => s.replace('Command[c.battery, c.slot - 1] != none', 'count(x in Command[c.battery, 1, 2]) > 0'))).toContain('Command[c.battery, 1, 2]: the key of Command is battery, slot; given 3 values');
    expect(errors(none, (s) => s.replace('Command[c.battery, c.slot - 1] != none', 'Command[c, c.slot] != none'))).toContain('Command[c, c.slot]: Command.battery is a Battery; c is a Command');
    expect(() => play('', (s) => s.replace('power: MW;\n    }', 'power: MW; slot: Number;\n    }'))).toThrow(/slot is already in the key of Command/);
    expect(() => play('', (s) => s.replace('  module Planner', '  knowledge K { device D[a: Number]; }\n  module Planner'))).toThrow(/only an entity has a key/);
  });
});

test('another knowledge block has to say that it knows what it looks up', () => {
  const r = play('', (s) => s.replace('  module Planner', '  knowledge Checking { constraint Some { kind: quality; formula { Command["x", 1] == none } } }\n  module Planner'));
  expect(r.errors).toContainEqual(expect.stringMatching(/^does not know Steering, but uses it: .*looks up Command/));
});

test('formatting', () => {
  const once = formatPulse(system());
  expect(formatPulse(once)).toBe(once);
  expect(once).toContain('    entity Command[battery: id Battery, slot: Number] {\n');
});
