// What a message says about a thing it names is compared with the record; the field that brings the thing is no claim about it.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';

const play = (docFields: string, message: string, lines: string) => {
  const run = simulate(compile({ scenarioFile: 's.pulse', files: {
    'x.pulse': `system Repro {
      knowledge Docs { entity Doc { ${docFields} } message Send { ${message} } }
      module Writer { knows: Docs; writes: Doc; sends: Send; }
      module Reader { knows: Docs; receives: Send; }
    }`,
    's.pulse': `scenarios for "x.pulse" { scenario S { run until 1h; story Go at 1s { ${lines} } } }`,
  } }));
  expect(run.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  return run.knowledgeViolations.flatMap((v) => v.problems);
};
const two = 'new Doc D1 by Writer { version: 1; } new Doc D2 by Writer { version: 2; }';
const linked = 'new Doc D1 by Writer { } new Doc D2 by Writer { previous: D1; }';

describe('a message field named like a field of the thing it carries', () => {
  test('is no claim about that thing, whole, by id or in a list', () => {
    expect(play('version: Number;', 'version: Doc;', `${two} Writer -> Send(D2) -> Reader`)).toEqual([]);
    expect(play('version: Number;', 'version: id Doc;', `${two} Writer -> Send(D2) -> Reader`)).toEqual([]);
    expect(play('version: Number;', 'version: list of Doc;', `${two} Writer -> Send([D1, D2]) -> Reader`)).toEqual([]);
  });

  test('nor about another thing in the message', () => {
    expect(play('version: Number;', 'version: Doc; other: Doc;', `${two} Writer -> Send(D2, D1) -> Reader`)).toEqual([]);
  });

  test('a field of the same type speaks of the other thing, not of the one it names', () => {
    const send = (previous: string) => play('previous: id Doc?;', 'doc: id Doc; previous: id Doc;', `${linked} Writer -> Send(D2, ${previous}) -> Reader`);
    expect(send('D1')).toEqual([]);
    expect(send('D2')).toEqual(['says D2.previous is D2; the record says D1']);
  });

  test('a real claim is still compared', () => {
    expect(play('version: Number;', 'doc: id Doc; version: Number;', `${two} Writer -> Send(D2, 7) -> Reader`)).toEqual(['says D2.version is 7; the record says 2']);
  });
});
