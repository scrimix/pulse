import { describe, expect, test } from 'vitest';
import { formatPulse, PulseFormatError, pulseTokens } from '../src/language/format';
import { modelFiles } from './helpers';

// Every model file in the repo.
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

  test('a path or one of a module for each, as sender or receiver, keeps each line on its own', () => {
    const lines = ['s.battery -> Reading(s.battery.charge) -> Monitor[s]', 'new Telemetry[s, m] by Monitor[s] from Reading { charge; }', 'Dispatch -> Activate(NorthOrder) -> Monitor[NorthOrder.site]', 'Monitor[North] -> Setpoint(0) -> North.battery, South.battery'];
    const source = `scenarios for "x.pulse" {\n  scenario S {\n    story A at 0:00 {\n${lines.map((l) => `      ${l}\n`).join('')}    }\n  }\n}\n`;
    expect(formatPulse(source)).toBe(source);
    expect(formatPulse(source.replace(/\n {6}/g, ' '))).toBe(source);
  });

  test('keeps short one-line blocks and expands long ones', () => {
    const long = Array.from({ length: 12 }, (_, k) => `Message${k}`).join(', ');
    const source = `system S {\n  module A { reads: X; sends: Y; }\n  module B { reads: X; receives: ${long}; }\n}\n`;
    expect(formatPulse(source)).toBe([
      'system S {',
      '  module A { reads: X; sends: Y; }',
      '  module B {',
      '    reads: X;',
      '    receives: Message0, Message1, Message2, Message3, Message4, Message5, Message6, Message7,',
      '      Message8, Message9, Message10, Message11;',
      '  }',
      '}',
      '',
    ].join('\n'));
  });

  test('a minus sign stays with its number, a subtraction has spaces', () => {
    const source = 'device D {\n  action a(x: Number) {\n    y = - 90;\n    y = f(- x, 3) - 1;\n    y = if x > 0 then - x else 2 * - 1 - (x) - 3;\n  }\n}\n';
    expect(formatPulse(source).split('\n').slice(2, 5).map((l) => l.trim())).toEqual(['y = -90;', 'y = f(-x, 3) - 1;', 'y = if x > 0 then -x else 2 * -1 - (x) - 3;']);
  });

  test('breaks formulas at operators and keeps a quantifier body together', () => {
    const source = 'constraint C {\n  formula { forall plan in Plan: if plan.pallet.complete then length(plan.pallet.history) == length(plan.expected) and forall c in plan.expected: c.blank == c.part.blank and c.done }\n}\n';
    expect(formatPulse(source)).toBe([
      'constraint C {',
      '  formula {',
      '    forall plan in Plan:',
      '      if plan.pallet.complete then',
      '        length(plan.pallet.history) == length(plan.expected)',
      '        and forall c in plan.expected: c.blank == c.part.blank and c.done',
      '  }',
      '}',
      '',
    ].join('\n'));
  });

  test('keeps comments, collapses blank runs, and respects a break before do', () => {
    const source = [
      'device D {',
      '  // first',
      '  speed: Number;   // trailing',
      '',
      '',
      '  when $m.location == entry',
      '      do $m.done = true;',
      '  when $m.location == end after 10ms do $m.done = false;',
      '}',
    ].join('\n');
    expect(formatPulse(source)).toBe([
      'device D {',
      '  // first',
      '  speed: Number; // trailing',
      '',
      '  when $m.location == entry',
      '    do $m.done = true;',
      '  when $m.location == end after 10ms do $m.done = false;',
      '}',
      '',
    ].join('\n'));
  });

  /** Formats one field of an entity, or one formula, written on one line, and checks that formatting it again changes nothing. */
  const laidOut = (before: string, body: string, after: string, depth: number): string[] => {
    const source = `${before}\n${body}\n${after}\n`;
    const formatted = formatPulse(source);
    expect(pulseTokens(formatted)).toEqual(pulseTokens(source));
    expect(formatPulse(formatted)).toBe(formatted);
    const edge = after.split('\n').length;
    return formatted.trimEnd().split('\n').slice(edge, -edge).map((l) => l.slice(depth));
  };
  const field = (body: string) => laidOut('entity E {', body, '}', 2);
  const formula = (body: string) => laidOut('constraint C {\nformula {', body, '}\n}', 4);

  test('a field value breaks after = and at each let', () => {
    expect(field('b: Number = let sold = sum(t in ImportedTrade where t.mtu == mtu: t.power) in let taken = sold + sum(b in Bid where b.mtu == mtu: b.held) in min(taken, sold);')).toEqual([
      'b: Number =',
      '  let sold = sum(t in ImportedTrade where t.mtu == mtu: t.power) in',
      '  let taken = sold + sum(b in Bid where b.mtu == mtu: b.held) in',
      '  min(taken, sold);',
    ]);
  });

  test('breaks before + and -, not inside the brackets', () => {
    expect(formula('let sold = sum(o in Order where o.mtu == c.mtu and o.traded != none: o.traded) + sum(t in ManualTrade where t.mtu == c.mtu: t.power) in sold <= c.limit')).toEqual([
      'let sold =',
      '  sum(o in Order where o.mtu == c.mtu and o.traded != none: o.traded)',
      '  + sum(t in ManualTrade where t.mtu == c.mtu: t.power) in',
      'sold <= c.limit',
    ]);
  });

  test('breaks at the loosest operator first, and never at a sign', () => {
    const [a, b] = ['first', 'second'].map((name) => `sum(order in ${name}Orders: order.power)`);
    expect(formula(`${a} + ${b} <= -maxPower * ${a} - -${b}`)).toEqual([
      `${a} + ${b}`,
      `<= -maxPower * ${a} - -${b}`,
    ]);
    expect(field(`x: Number = -${a} * -maxPower + ${b} - ${a};`)).toEqual([
      'x: Number =',
      `  -${a} * -maxPower`,
      `  + ${b}`,
      `  - ${a};`,
    ]);
  });

  test('a single call moves below = only when it fits there whole', () => {
    const [short, long] = [18, 50].map((length) => 'x'.repeat(length));
    expect(field(`reserved: Number = sum(s in StockShare where s.status == Reserved: s.${short} * s.${short});`)).toEqual([
      'reserved: Number =',
      `  sum(s in StockShare where s.status == Reserved: s.${short} * s.${short});`,
    ]);
    expect(field(`reserved: Number = sum(s in StockShare where s.status == Reserved: s.${long});`)).toEqual([
      'reserved: Number = sum(',
      `  s in StockShare where s.status == Reserved: s.${long}`,
      ');',
    ]);
  });

  test('breaks before each else', () => {
    expect(field('open: Number = if status == Imported then 0 else if traded == none then max(0, powerOfTheOrder) else traded + something;')).toEqual([
      'open: Number =',
      '  if status == Imported then 0',
      '  else if traded == none then max(0, powerOfTheOrder)',
      '  else traded + something;',
    ]);
  });

  test('an if inside a branch keeps its own else, and an `and` in a condition stays there', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((name) => `${name}${'x'.repeat(24)}`);
    expect(field(`y: Number = if ${a} and ${b} then if ${b} then ${a} else ${c} else ${b};`)).toEqual([
      'y: Number =',
      `  if ${a} and ${b} then`,
      `    if ${b} then ${a} else ${c}`,
      `  else ${b};`,
    ]);
  });

  test('keeps a line break after =, and puts replica of after the value', () => {
    expect(field('a: Number =\n b + c;')).toEqual(['a: Number =', '  b + c;']);
    expect(formula('let a =\n b + c in a > 0')).toEqual(['let a =', '  b + c in', 'a > 0']);
    const place = 'x'.repeat(40);
    expect(field(`at: id Slot = if status == Stored then ${place} else none replica of part.${place};`)).toEqual([
      'at: id Slot =',
      `  if status == Stored then ${place} else none`,
      `  replica of part.${place};`,
    ]);
  });

  test('keeps comments inside a formula where they are', () => {
    const lines = [
      '// before everything',
      'forall d in Delivery: // each period',
      '  // what was sold',
      '  let sold = sum(d.sold) in // all of it',
      '  d.metered != none // not read yet',
      '  // a small difference is fine',
      '  and d.missing <= 0.01 MWh // rounding',
      '// after everything',
    ];
    expect(formula(lines.join('\n'))).toEqual(lines);
    expect(formula('a +\n// why\nb')).toEqual(['a', '+', '  // why', '  b']);
    expect(formatPulse('constraint C { formula { a > 0 // why\n} }')).toBe('constraint C {\n  formula {\n    a > 0 // why\n  }\n}\n');
  });

  test.each(files)('%s: narrow lines keep the tokens, and formatting twice changes nothing', (_name, source) => {
    for (const width of [30, 60]) {
      const narrow = formatPulse(source, width);
      expect(pulseTokens(narrow)).toEqual(pulseTokens(source));
      expect(formatPulse(narrow, width)).toBe(narrow);
    }
  });

  test('reports text it cannot place', () => {
    expect(() => formatPulse('system S {\n  entity A { x: Y;\n')).toThrow(PulseFormatError);
    expect(() => formatPulse('system S { # }')).toThrow(/unexpected character/);
  });
});

test('a Dict inside a Dict has the braces of a Dict, and a long one a line for each key', () => {
  const story = (line: string) => {
    const once = formatPulse(`scenarios for "x.pulse" {\nscenario A {\nstory S at 13:00 {\n${line} } } }`);
    expect(formatPulse(once)).toBe(once);
    return once.split('\n').slice(3, -4).map((l) => l.slice(6));
  };
  expect(story('play First({14:00: {buy: 1}, 14:15: {sell: 2, buy: 3}}, Ann)')).toEqual(['play First({14:00: {buy: 1}, 14:15: {sell: 2, buy: 3}}, Ann)']);
  const long = '{14:00: {buy: 1 MW}, 14:15: {sell: 2 MW}, 14:30: {buy: 1 MW}}';
  const lines = ['  14:00: {buy: 1 MW},', '  14:15: {sell: 2 MW},', '  14:30: {buy: 1 MW}'];
  expect(story(`play First(${long})`)).toEqual(['play First({', ...lines, '})']);
  expect(story(`A -> First(${long}) -> B`)).toEqual(['A -> First({', ...lines, '}) -> B']);
  expect(story(`new P by A { net = ${long}; }`)).toEqual(['new P by A {', '  net = {', ...lines.map((l) => `  ${l}`), '  };', '}']);
});

test('a long call after else breaks inside, from the line of the else', () => {
  const call = 'dict(q: Mtu in trade.power: sum(s: Side in filled[q]: if s == sell then filled[q][s] else -filled[q][s]))';
  const once = formatPulse(`scenarios for "x.pulse" { scenario A { story S at 13:00 { change P by A { sold: if trade.first then trade.power else ${call}; } } } }`);
  expect(formatPulse(once)).toBe(once);
  expect(once.split('\n').slice(4, -5).map((l) => l.slice(8))).toEqual([
    'sold: if trade.first then trade.power',
    '  else dict(',
    '    q: Mtu in trade.power:',
    '      sum(s: Side in filled[q]: if s == sell then filled[q][s] else -filled[q][s])',
    '  );',
  ]);
});
