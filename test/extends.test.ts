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
const scenarios = (body: string, of = '../x.pulse') => `scenarios for "${of}" {\n${body}\n}`;
const setUp = scenarios(`scenario SetUp { run until 1h; Person Ann;
  story Greet at 1s { A -> Hello(Ann) -> Ann } }`);
const play = (body: string, more: Record<string, string> = {}, scenario?: string) => {
  const sources = { scenarioFile: 's.pulse', files: { '../x.pulse': system(), 'set-up.pulse': setUp, 's.pulse': scenarios(body), ...more } };
  return { sources, run: simulate(compile(sources, scenario)) };
};
const part = 'story Part after Greet { A -> Bye(Ann) -> Ann }';
const said = (run: ReturnType<typeof simulate>) => run.messages.map((m) => m.type);

describe('extends … from another file', () => {
  test('its things, stories and horizon are there, and one can follow its stories', () => {
    const { run } = play(`scenario Leave extends SetUp from "set-up.pulse" { ${part} }`);
    expect(run.model.findings).toEqual([]);
    expect(said(run)).toEqual(['Hello', 'Bye']);
    expect(run.until).toBe(3600);
  });

  test('a chain of files, each path seen from the file it is in', () => {
    const { run } = play('scenario C extends B from "../more/b.pulse" { story Last after Part { A -> Hello(Ann) -> Ann } }', {
      '../more/b.pulse': scenarios(`scenario B extends SetUp from "../scenarios/../set-up.pulse" { ${part} }`),
      '../set-up.pulse': setUp.replace('../x.pulse', 'x.pulse'),
    });
    expect(said(run)).toEqual(['Hello', 'Bye', 'Hello']);
  });

  test('the same name in both files is two scenarios', () => {
    expect(said(play(`scenario SetUp extends SetUp from "set-up.pulse" { ${part} }`).run)).toEqual(['Hello', 'Bye']);
  });

  test('what is wrong is said: no file, no such scenario, in a circle, another system', () => {
    expect(() => play('scenario B extends SetUp from "nope.pulse" {}')).toThrow('missing file nope.pulse');
    expect(() => play('scenario B extends Nope from "set-up.pulse" {}')).toThrow('scenario B extends unknown Nope from set-up.pulse');
    expect(() => play('scenario B extends C from "c.pulse" {}', { 'c.pulse': scenarios('scenario C extends B from "s.pulse" {}') })).toThrow('scenario B extends itself');
    expect(() => play('scenario B extends SetUp from "set-up.pulse" {}', { '../y.pulse': system('Y'), 'set-up.pulse': setUp.replace('x.pulse', 'y.pulse') })).toThrow('set-up.pulse plays ../y.pulse, another system than s.pulse');
  });

  test('a line says which file it is in', () => {
    const { run, sources } = play(`scenario Leave extends SetUp from "set-up.pulse" { ${part} }`, { 'set-up.pulse': setUp.replace('Hello(Ann)', 'Hello()') });
    expect(run.model.findings.map((f) => f.subject)).toContain('Greet, set-up.pulse line 3');
    expect(run.events.filter((e) => e.kind === 'message').map((e) => [e.file, e.line])).toEqual([['set-up.pulse', 3], [undefined, 2]]);
    expect(codeFiles(sources).map((f) => [f.what, f.path])).toEqual([['system', '../x.pulse'], ['scenarios', 's.pulse'], ['start', 'set-up.pulse']]);
  });

  test('the player finds the file, in another folder of the model too', () => {
    const [entry] = modelEntries({ 'm/x.pulse': system(), 'm/common/set-up.pulse': setUp, 'm/scenarios/s.pulse': scenarios(`scenario Leave extends SetUp from "../common/set-up.pulse" { ${part} }`) });
    expect(said(simulate(compile(entry.sources)))).toEqual(['Hello', 'Bye']);
  });
});
