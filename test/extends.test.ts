// A scenario that starts from one in another file.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { codeFiles } from '../src/player/code';
import { modelEntries } from '../src/player/models';

const system = (name = 'X') => `system ${name} {
  knowledge All { entity Person; message Hello { to: id Person; } message Bye { to: id Person; } }
  module A { knows: All; sends: Hello, Bye; }
}`;
const scenarios = (body: string, of = '../x.pulse', imports = '') => `${imports}scenarios for "${of}" {\n${body}\n}`;
const setUp = scenarios(`scenario SetUp { run until 1h; Person Ann;
  story Greet at 1s { A -> Hello(Ann) -> Ann } }`);
/** `body` may begin with imports. */
const file = (body: string) => { const [, imports, rest] = /^((?:import [^;]*;\s*)*)([^]*)$/.exec(body)!; return scenarios(rest, undefined, imports.replace(/\n/g, '')); };
const play = (body: string, more: Record<string, string> = {}, scenario?: string) => {
  const sources = { scenarioFile: 's.pulse', files: { '../x.pulse': system(), 'set-up.pulse': setUp, 's.pulse': file(body), ...more } };
  return { sources, run: simulate(compile(sources, scenario)) };
};
const part = 'story Part after Greet { A -> Bye(Ann) -> Ann }';
const said = (run: ReturnType<typeof simulate>) => run.messages.map((m) => m.type);

describe('a scenario that extends one from another file', () => {
  test('its things, stories and horizon are there, and one can follow its stories', () => {
    const { run } = play(`import SetUp from "set-up.pulse"; scenario Leave extends SetUp { ${part} }`);
    expect(run.model.problems).toEqual([]);
    expect(said(run)).toEqual(['Hello', 'Bye']);
    expect(run.until).toBe(3600);
  });

  test('a chain of files, each path seen from the file it is in', () => {
    const { run } = play('import B from "../more/b.pulse"; scenario C extends B { story Last after Part { A -> Hello(Ann) -> Ann } }', {
      '../more/b.pulse': file(`import SetUp from "../scenarios/../set-up.pulse"; scenario B extends SetUp { ${part} }`),
      '../set-up.pulse': setUp.replace('../x.pulse', 'x.pulse'),
    });
    expect(said(run)).toEqual(['Hello', 'Bye', 'Hello']);
  });

  test('a name stands for one thing in a file', () => {
    expect(() => play(`import SetUp from "set-up.pulse"; scenario SetUp { ${part} }`)).toThrow('there are two SetUp');
    expect(() => play('import SetUp from "set-up.pulse"; import SetUp from "other.pulse"; scenario B {}')).toThrow('SetUp is imported twice');
  });

  test('what is wrong is said: no file, no such scenario, in a circle, another system', () => {
    expect(() => play('import SetUp from "nope.pulse"; scenario B extends SetUp {}')).toThrow('missing file nope.pulse');
    expect(() => play('import Nope from "set-up.pulse"; scenario B extends Nope {}')).toThrow('set-up.pulse has no scene or scenario Nope');
    expect(() => play('import C from "c.pulse"; scenario B extends C {}', { 'c.pulse': file('import B from "s.pulse"; scenario C extends B {}') })).toThrow('scenario B extends itself');
    expect(() => play('import SetUp from "set-up.pulse"; scenario B extends SetUp {}', { '../y.pulse': system('Y'), 'set-up.pulse': setUp.replace('x.pulse', 'y.pulse') })).toThrow('set-up.pulse plays ../y.pulse, another system than s.pulse');
  });

  test('a line says which file it is in', () => {
    const { run, sources } = play(`import SetUp from "set-up.pulse"; scenario Leave extends SetUp { ${part} }`, { 'set-up.pulse': setUp.replace('Hello(Ann)', 'Hello()') });
    expect(run.model.problems.map((f) => f.subject)).toContain('Greet, set-up.pulse line 3');
    expect(run.events.filter((e) => e.kind === 'message').map((e) => [e.file, e.line])).toEqual([['set-up.pulse', 3], [undefined, 2]]);
    expect(codeFiles(sources).map((f) => [f.what, f.path])).toEqual([['system', '../x.pulse'], ['scenarios', 's.pulse'], ['start', 'set-up.pulse']]);
  });

  test('the player finds the file, in another folder of the model too', () => {
    const [entry] = modelEntries({ 'm/x.pulse': system(), 'm/common/set-up.pulse': setUp, 'm/scenarios/s.pulse': file(`import SetUp from "../common/set-up.pulse"; scenario Leave extends SetUp { ${part} }`) });
    expect(said(simulate(compile(entry.sources)))).toEqual(['Hello', 'Bye']);
  });
});
