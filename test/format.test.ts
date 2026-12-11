import { describe, expect, test } from 'vitest';
import { formatPulse, PulseFormatError, pulseTokens } from '../src/language/format';
import { modelFiles } from './helpers';

// Every model file in the repo, not only the furniture line.
const files = Object.entries(modelFiles).map(([path, source]) => [path.replace('../src/models/', ''), source] as const);

describe('Pulse formatter', () => {
  test.each(files)('%s is formatted (run pnpm format)', (_name, source) => {
    expect(formatPulse(source)).toBe(source);
  });

  test.each(files)('%s: formatting only changes whitespace and is idempotent', (_name, source) => {
    // Join continuation lines back onto the line before (never into a comment), then reformat.
    const lines = source.split('\n');
    const joined = lines.reduce<string[]>((out, line) => {
      const previous = out[out.length - 1];
      if (previous !== undefined && !previous.includes('//') && /^\s+(and |or |=> |\.)/.test(line)) out[out.length - 1] = `${previous} ${line.trim()}`;
      else out.push(line);
      return out;
    }, []);
    const squashed = formatPulse(joined.join('\n'));
    expect(pulseTokens(squashed)).toEqual(pulseTokens(source));
    expect(formatPulse(squashed)).toBe(squashed);
  });

  test('keeps short one-line blocks and expands long ones', () => {
    const long = Array.from({ length: 12 }, (_, k) => `Message${k}`).join(', ');
    const source = `system S {\n  module A { needs: X; sends: Y; }\n  module B { needs: X; receives: ${long}; }\n}\n`;
    expect(formatPulse(source)).toBe([
      'system S {',
      '  module A { needs: X; sends: Y; }',
      '  module B {',
      '    needs: X;',
      '    receives: Message0, Message1, Message2, Message3, Message4, Message5, Message6, Message7,',
      '      Message8, Message9, Message10, Message11;',
      '  }',
      '}',
      '',
    ].join('\n'));
  });

  test('breaks formulas at operators and keeps a quantifier body together', () => {
    const source = 'constraint C {\n  formula { forall plan in Plan: plan.pallet.complete => length(plan.pallet.history) == length(plan.expected) and forall c in plan.expected: c.blank == c.part.blank and c.done }\n}\n';
    expect(formatPulse(source)).toBe([
      'constraint C {',
      '  formula {',
      '    forall plan in Plan:',
      '      plan.pallet.complete',
      '      => length(plan.pallet.history) == length(plan.expected)',
      '        and forall c in plan.expected: c.blank == c.part.blank and c.done',
      '  }',
      '}',
      '',
    ].join('\n'));
  });

  test('keeps comments, collapses blank runs, and respects a break before =>', () => {
    const source = [
      'scenario S {',
      '  // first',
      '  run until 8s;   // trailing',
      '',
      '',
      '  A: on Ping(x: $x)',
      '      => send B.Pong(x: $x);',
      '  A: on Ping(x: 1) after 10ms => send B.Pong(x: 1);',
      '}',
    ].join('\n');
    expect(formatPulse(source)).toBe([
      'scenario S {',
      '  // first',
      '  run until 8s; // trailing',
      '',
      '  A: on Ping(x: $x)',
      '    => send B.Pong(x: $x);',
      '  A: on Ping(x: 1) after 10ms => send B.Pong(x: 1);',
      '}',
      '',
    ].join('\n'));
  });

  test('reports text it cannot place', () => {
    expect(() => formatPulse('system S {\n  entity A { x: Y;\n')).toThrow(PulseFormatError);
    expect(() => formatPulse('system S { # }')).toThrow(/unexpected character/);
  });
});
