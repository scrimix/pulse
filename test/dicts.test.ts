// A dict in a story: written out, changed in one entry, sent, added and compared.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';
import { base } from './helpers';

const system = (more = '') => `system X {
  unit MW;
  type Mtu = Interval every 15min;
  enum Side { Buy, Sell }
  knowledge Trading {
    entity Schedule { power: Dict<Mtu, MW>; }
    entity Shelf { left: Dict<Text, Number>; }
    entity Limits { most: Dict<Side, MW>; at: Dict<Time, MW>; }
    entity Trade { power: MW; }
    entity Book { trades: Dict<Mtu, List<Trade>>; }
    message Send { power: Dict<Mtu, MW>; }
    message Sent { book: Book; }
    message One { power: MW?; }
  }
  module Agent { knows: Trading; writes: Schedule, Shelf, Limits, Trade, Book; }
  module Trades { knows: Trading; }
  ${more}
}`;
const play = (lines: string, more = '') => simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system(more), 's.pulse': `scenarios for "x.pulse" { scenario A { run until 15:00; story S at 13:00 { ${lines} } } }` } }));
const errors = (lines: string) => play(lines).model.problems.filter((p) => p.kind === 'error').map((p) => p.detail);
const clean = (lines: string, more = '') => { const r = play(lines, more); expect(r.model.problems.filter((p) => p.kind === 'error')).toEqual([]); return r; };
const field = (lines: string, thing: string, name: string) => base(clean(lines).views.at(-1)!.state.get(thing)!.fields[name]);
const said = (lines: string) => clean(lines).messages.map((m) => base(Object.values(m.payload)[0]));
const mine = 'new Schedule Mine by Agent { power: {14:00: -1, 14:15: 2}; }';

test('any value can be a key, in a field and in a message', () => {
  expect(field(mine, 'Mine', 'power')).toEqual({ '14:00': -1, '14:15': 2 });
  expect(said('Agent -> Send({14:00: -1}) -> Trades')).toEqual([{ '14:00': -1 }]);
  expect(said('Agent -> Send({}) -> Trades')).toEqual([{}]);
  expect(field('new Limits L by Agent { most: {Buy: 1, Sell: 2}; at: {1d + 14:00: 3}; }', 'L', 'most')).toEqual({ Buy: 1, Sell: 2 });
  expect(field('new Limits L by Agent { most: {Buy: 1}; at: {1d + 14:00: 3}; }', 'L', 'at')).toEqual({ '1d + 14:00': 3 });
  expect(field('new Shelf B by Agent { left: { a: 1; b: 2; }; }', 'B', 'left')).toEqual({ a: 1, b: 2 });
  expect(field('new Shelf B by Agent { left: {"a b": 1}; }', 'B', 'left')).toEqual({ 'a b': 1 });
});

test('one entry is read and changed, and the others stay', () => {
  const change = 'change Mine by Agent { power[14:00]: -5; power[14:30]: self.power[14:15] + 1 MW; }';
  expect(field(`${mine} ${change}`, 'Mine', 'power')).toEqual({ '14:00': -5, '14:15': 2, '14:30': 3 });
  expect(said(`${mine} Agent -> One(Mine.power[14:15]) -> Trades Agent -> One(Mine.power[14:45]) -> Trades`)).toEqual([2, null]);
  expect(said(`${mine} Agent -> One(sum(q: Mtu in 14:00..14:30: Mine.power[q])) -> Trades`)).toEqual([1]);
  expect(field(`${mine} for q in [14:30, 14:45] { change Mine by Agent { power[q]: 4; } }`, 'Mine', 'power')).toEqual({ '14:00': -1, '14:15': 2, '14:30': 4, '14:45': 4 });
});

test('two dicts are added and subtracted key by key', () => {
  expect(said(`${mine} Agent -> Send(Mine.power + {13:45: 1, 14:00: 3}) -> Trades Agent -> Send(Mine.power - {14:15: 1, 14:30: 1}) -> Trades`))
    .toEqual([{ '13:45': 1, '14:00': 2, '14:15': 2 }, { '14:00': -1, '14:15': 1, '14:30': -1 }]);
});

test('a broken rule says at which key two dicts differ', () => {
  const rule = `constraint Written { kind: obligation; formula { forall a in Schedule: forall b in Schedule: a.power == b.power } }`;
  const r = clean('new Schedule Sold by Agent { power: {14:15: 1, 14:30: 5}; } new Schedule Written by Agent { power: {14:30: 1, 14:15: 1}; }', rule);
  expect(JSON.stringify(r.violations)).toContain('a.power == b.power: at 14:30, 5 MW and 1 MW');
  expect(clean(`${mine} new Schedule Same by Agent { power: {14:15: 2, 14:00: -1}; }`, rule).violations).toEqual([]);
});

test('what does not fit is an error', () => {
  expect(errors('new Schedule Mine by Agent { power: map(q: Mtu in 14:00..14:30: 1 MW); }')).toEqual(['is a Dict, a value for each key ({ key: value, … }); given a list, whose items have no key']);
  expect(errors('Agent -> Send(map(q: Mtu in 14:00..14:30: 1 MW)) -> Trades')).toEqual(['Send.power is Dict<Mtu, MW>; given List<Number>']);
  expect(errors('new Schedule Mine by Agent { power: {14:05: 1}; }')).toEqual(['is Mtu, and none starts at 14:05']);
  expect(errors('Agent -> Send({14:00: 1, 14:00: 2}) -> Trades')).toEqual(['Send.power has 14:00 twice']);
  expect(errors('new Limits L by Agent { most: {Bye: 1}; at: {}; }')).toEqual(['is Buy, Sell; given Bye']);
  expect(errors('new Trade T by Agent { power: 1; } change T by Agent { power[14:00]: 1; }')).toEqual(['power[14:00]: 1: self.power is no Dict, so it has no entry to change']);
  expect(() => play('new Schedule Mine by Agent { power[14:00]: 1; }')).toThrow('one entry is changed in a story');
});

test('a dict of lists that is sent is a copy, and an old one is found', () => {
  const r = clean(`new Trade T1 by Agent { power: 1; }
    new Book B by Agent { trades: {14:30: [T1]}; }
    Agent -> Sent(B) -> Trades
    new Trade T2 by Agent { power: 2; }
    change B by Agent { trades[14:30]: [T1, T2]; }
    Trades -> One(sum(t in B.trades[14:30]: t.power)) -> Agent`);
  expect(base(r.messages[1].payload.power)).toBe(1);
  expect(r.knowledgeViolations).toEqual([]);
  expect(r.staleCopies.flatMap((c) => c.copies.map((x) => `${c.who}: ${x.thing}.${x.field} ${x.copied} -> ${x.now}`))).toEqual(['Trades: B.trades {14:30: [T1]} -> {14:30: [T1, T2]}']);
});

test('formatted as a value', () => {
  const text = 'scenarios for "x.pulse" {\n  scenario A {\n    story S at 13:00 {\n      new Schedule Mine by Agent { power: {14:00: -1, 14:15: 2}; }\n      change Mine by Agent { power[14:00]: -1; }\n      change Mine by Agent { power: {14:00: -1} + self.power; }\n      Agent -> Send({14:00: -1, 14:15: 2}) -> Trades\n    }\n  }\n}\n';
  expect(formatPulse(text.replace(/\{14:00: -1/g, '{ 14:00 : -1'))).toBe(text);
});

test('a name of a loop is a key in brackets, and a missing key is not 0', () => {
  expect(said('for q in [14:00, 14:15] { Agent -> Send({(q): 1}) -> Trades }')).toEqual([{ '14:00': 1 }, { '14:15': 1 }]);
  const rule = 'constraint Same { kind: obligation; formula { forall s in Schedule: s.power == {14:00: 0} } }';
  expect(JSON.stringify(clean('new Schedule Mine by Agent { power: {}; }', rule).violations)).toContain('at 14:00, none and 0 MW');
});
