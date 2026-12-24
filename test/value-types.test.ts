// What a value worked out inside a message is, before the run: `map`, `if`, `last`, `min`, `+` on lists.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { base } from './helpers';

const system = `system X {
  unit MW;
  type Trades = List<Trade>;
  enum Side { Buy, Sell }
  knowledge Trading {
    entity Trade { power: MW; side: Side; }
    entity Order { power: MW; }
    message Records { trades: List<Trade>; }
    message Named { trades: Trades; }
    message One { trade: Trade; }
    message Maybe { trade: Trade?; }
    message Total { traded: MW; }
    message Powers { all: List<MW>; }
    message Way { side: Side; }
    message Is { so: Bool; }
  }
  module Desk { knows: Trading; }
  module Agent { knows: Trading; }
}`;

const play = (...said: string[]) => simulate(compile({
  scenarioFile: 's.pulse',
  files: {
    'x.pulse': system,
    's.pulse': `scenarios for "x.pulse" { scenario A {
      run until 10min;
      Trade T1 { power: 1; side: Buy; }
      Trade T2 { power: 2; side: Sell; }
      Order O1 { power: 5; }
      story Tell at 1min { ${said.map((one) => `Desk -> ${one} -> Agent`).join('\n')} }
    } }`,
  },
}));
const errors = (said: string) => play(said).model.problems.filter((p) => p.kind === 'error').map((p) => p.detail);
const told = (said: string) => { const r = play(said); expect(r.model.problems.filter((p) => p.kind === 'error')).toEqual([]); return named(base(Object.values(r.messages[0].payload)[0])); };
/** A thing that was sent, by its name, without the copy of what is in it. */
const named = (v: unknown): unknown => (Array.isArray(v) ? v.map(named) : v && typeof v === 'object' && 'ref' in v ? v.ref : v);
const [t1, t2] = ['T1', 'T2'];

test('lists worked out in place', () => {
  expect(told('Records(map(t in Trade where t.power > 1 MW: t))')).toEqual([t2]);
  expect(told('Records([T1] + [T2])')).toEqual([t1, t2]);
  expect(told('Records([T1] + T2)')).toEqual([t1, t2]);
  expect(told('Records([])')).toEqual([]);
  expect(told('Records([] + [T1])')).toEqual([t1]);
  expect(told('Records(if 1 > 2 then [T1] else [])')).toEqual([]);
  expect(told('Records([T1] + (if 1 > 2 then T2 else none))')).toEqual([t1]);
  expect(told('Records(map(t in Trade: t)[0..1])')).toEqual([t1]);
  expect(told('Records(let all = map(t in Trade: t) in all)')).toEqual([t1, t2]);
  expect(told('Named(map(t in Trade: t))')).toEqual([t1, t2]);
  expect(told('Powers(map(t in Trade: t.power))')).toEqual([1, 2]);
  expect(told('Powers(map(t, k in [T1, T2]: t.power * k))')).toEqual([0, 2]);
});

test('one value worked out in place', () => {
  expect(told('One(last(map(t in Trade: t)))')).toEqual(t2);
  expect(told('One(first([T1] + [T2]))')).toEqual(t1);
  expect(told('One(one(t in Trade where t.power == 2 MW))')).toEqual(t2);
  expect(told('Maybe(if 1 > 2 then T1 else none)')).toBeNull();
  expect(told('Total(if 1 > 2 then 1 MW else 2 MW)')).toBe(2);
  expect(told('Total(min(T1.power, T2.power))')).toBe(1);
  expect(told('Total(max(map(t in Trade: t.power)))')).toBe(2);
  expect(told('Total(clamp(T2.power, 0 MW, 1 MW))')).toBe(1);
  expect(told('Total(last(map(t in Trade: t)).power)')).toBe(2);
  expect(told('Way(if 1 > 2 then Buy else Sell)')).toBe('Sell');
  expect(told('Way(last(map(t in Trade: t.side)))')).toBe('Sell');
  expect(told('Is(T1.power > T2.power)')).toBe(false);
});

test('a wrong one says what was wanted and what was given', () => {
  expect(errors('Records(map(t in Trade: t.power))')).toEqual(['Records.trades is Trade; given MW']);
  expect(errors('Records(T1)')).toEqual(['Records.trades is List<Trade>; given Trade']);
  expect(errors('Records([T1] + [O1])')).toEqual(['Records.trades is Trade; given Order']);
  expect(errors('Records(map(o in Order: o)[0..1])')).toEqual(['Records.trades is List<Trade>; given List<Order>']);
  expect(errors('Records(none)')).toEqual(['Records.trades is List<Trade>; given none']);
  expect(errors('One(last(map(o in Order: o)))')).toEqual(['One.trade is Trade; given Order']);
  expect(errors('One(if 1 > 2 then T1 else O1)')).toEqual(['One.trade is Trade; given Order']);
  expect(errors('One(if 1 > 2 then T1 else none)')).toEqual(['One.trade is Trade; given none']);
  expect(errors('One([T1] + [T2])')).toEqual(['One.trade is Trade; given List<Trade>']);
  expect(errors('Total(if 1 > 2 then 1 MW else T1)')).toEqual(['Total.traded is MW; given Trade']);
  expect(errors('Way(if 1 > 2 then Buy else Sel)')).toEqual(['Way.side is Buy, Sell; given Sel']);
});

test('what Pulse cannot tell is not called a word', () => {
  expect(errors('One(last([T1, O1]))')).toEqual(['One.trade is Trade; cannot tell what last([T1, O1]) is']);
  expect(errors('One(T3)')).toEqual(['One.trade is Trade; given a word']);
});
