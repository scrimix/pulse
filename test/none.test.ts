// What a quarter trader asked for: none is not 0, changes from a message with a Dict, a Dict worked out key by key.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';
import { base } from './helpers';

const system = `system X {
  unit MW;
  type Mtu = Interval every 15min;
  enum Side { buy, sell }
  knowledge Trading {
    entity Traded[mtu: Mtu] { state power: MW = 0; }
    entity Sides { of: Dict<Side, MW>; state net: MW? = none; }
    entity Plan { baseline: Dict<Mtu, MW>; }
    entity Look { trades: Traded; }
    message Filled { power: Dict<Mtu, MW>; }
    message Net { power: MW; }
    message Maybe { power: MW?; }
    message Ask { mtu: Mtu; }
  }
  module Trades { knows: Trading; writes: Traded, Sides, Plan; }
  module Validator { knows: Trading; writes: Look; }
}`;
const play = (lines: string, more = '', scenes = '') => simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': `scenarios for "x.pulse" { ${scenes} scenario A { run until 15:00; ${more} story S at 13:00 { ${lines} } } }` } }));
const errors = (...args: Parameters<typeof play>) => play(...args).model.problems.filter((p) => p.kind === 'error').map((p) => p.detail);
const clean = (...args: Parameters<typeof play>) => { const r = play(...args); expect(r.model.problems.filter((p) => p.kind === 'error')).toEqual([]); return r; };
const odd = (...args: Parameters<typeof play>) => clean(...args).knowledgeViolations.flatMap((v) => v.problems);
const said = (...args: Parameters<typeof play>) => clean(...args).messages.map((m) => base(Object.values(m.payload)[0]));
const bought = 'new Sides D by Trades { of: {buy: 1}; }';

test('a number worked out with none is reported, and says what was none', () => {
  expect(odd(`${bought} Trades -> Net(D.of[sell] - D.of[buy]) -> Validator`)).toEqual(['says Net without power: D.of[sell] - D.of[buy] is none, because D.of[sell] is none, and none is not 0']);
  expect(odd(`${bought} change D by Trades { net: self.of[sell] - self.of[buy]; }`)).toEqual([expect.stringMatching(/^works out self\.of\[sell\] - self\.of\[buy\] with self\.of\[sell\], which is none, and none is not 0: say what it means/)]);
  expect(odd(`${bought} Trades -> Net(if D.of[sell] > 0 then 1 MW else 2 MW) -> Validator`)).toHaveLength(1);
  expect(odd(`${bought} Trades -> Net(max(D.of[buy], D.of[sell])) -> Validator`)).toEqual([expect.stringContaining('because D.of[sell] is none')]);
  expect(odd(`${bought} Trades -> Net(sum(s in [buy, sell]: D.of[s])) -> Validator`)).toHaveLength(1);
});

test('none and 0, as the reference says', () => {
  const plan = (value: string) => said(`${bought} Trades -> Maybe(${value}) -> Validator`)[0];
  expect(plan('if D.of[sell] == 0 then 1 MW else 2 MW')).toBe(2);
  expect(plan('if D.of[sell] <= 0 then 1 MW else 2 MW')).toBe(2);
  expect(plan('sum(s in [buy, sell] where D.of[s] != none: D.of[s])')).toBe(1);
  expect(said(`${bought} new Plan P by Trades { baseline: {14:00: 1} - {14:15: 3}; } Trades -> Filled(P.baseline) -> Validator`)).toEqual([{ '14:00': 1, '14:15': -3 }]);
});

test('what none means is said with an if, and may be passed on where it can be missing', () => {
  const r = `${bought} Trades -> Net((if D.of[sell] == none then 0 MW else D.of[sell]) - D.of[buy]) -> Validator Trades -> Maybe(D.of[sell]) -> Validator`;
  expect(odd(r)).toEqual([]);
  expect(said(r)).toEqual([-1, null]);
});

test('a change from a message with a Dict is about each of its keys', () => {
  const lines = (q: string) => `new Traded[14:15] by Trades { } new Traded[14:30] by Trades { } new Traded[14:45] by Trades { } Validator -> Filled({14:15: 1, 14:30: 2}) -> Trades change Traded[${q}] by Trades from Filled { power: Filled.power[${q}]; }`;
  for (const q of ['14:15', '14:30']) expect(odd(lines(q))).toEqual([]);
  expect(odd(lines('14:45'))).toContain('changes Traded[14:45] from Filled, which has nothing for 14:45');
});

test('the quarter before, in a scene: a moment has none, a quarter does', () => {
  const scene = (param: string, value: string) => `scene Before(${param}) { Trades -> Ask(${value}) -> Validator }`;
  expect(errors('play Before(14:30)', '', scene('q', 'q.previous'))[0]).toContain('14:30 is a moment, which has no previous');
  for (const at of ['play Before(14:30)', 'for q: Mtu in 14:30..14:45 { play Before(q) }']) {
    for (const s of [scene('q: Mtu', 'q.previous'), scene('q', 'Mtu(q).previous')]) {
      expect(clean(at, '', s).messages.map((m) => m.payload.mtu)).toEqual([{ interval: [14.25 * 3600, 14.5 * 3600] }]);
    }
  }
});

test('copying what somebody else has from the start is reported too', () => {
  const there = 'Traded[14:30] { power: 1; }';
  const look = 'new Look L by Validator { trades: Traded[14:30]; }';
  const copies = ["copies Traded[14:30], which is Trades's: it is sent a copy, or asks"];
  expect(odd(`new Traded[14:30] by Trades { power: 1; } ${look}`)).toEqual(copies);
  expect(odd(look, there)).toEqual(copies);
});

test('a Dict is worked out key by key', () => {
  const made = (value: string) => base(clean(`new Plan P by Trades { baseline: ${value}; }`).views.at(-1)!.state.get('P')!.fields.baseline);
  expect(made('dict(q: Mtu in 14:00..14:30: 2)')).toEqual({ '14:00': 2, '14:15': 2 });
  expect(made('dict(q: Mtu, i in 14:00..14:45 where i > 0: i * 1 MW) + {14:15: 5}')).toEqual({ '14:15': 6, '14:30': 2 });
  expect(said('Validator -> Filled(dict(q: Mtu in 14:00..14:30: 1 MW)) -> Trades')).toEqual([{ '14:00': 1, '14:15': 1 }]);
  expect(errors('Validator -> Filled(dict(s in [buy, sell]: 1 MW)) -> Trades')).not.toEqual([]);
  expect(errors('new Plan P by Trades { baseline: dict(s in [1, 2]: 1 MW); }')).not.toEqual([]);
  expect(errors('new Plan P by Trades { baseline: map(q: Mtu in 14:00..14:30: 1 MW); }')).not.toEqual([]);
});

test('a set-up and scenes can be checked alone: nothing is played there yet', () => {
  const listed = system.replace('writes: Look;', 'writes: Look; receives: Net, Ask;');
  const check = (scenario: string) => compile({ scenarioFile: 's.pulse', files: { 'x.pulse': listed, 's.pulse': `scenarios for "x.pulse" { scene Say() { Trades -> Net(1) -> Validator } scenario Morning { run until 15:00; ${scenario} } }` } }).problems.filter((p) => p.kind === 'error').map((p) => p.detail);
  expect(check('')).toEqual([]);
  expect(check('story S at 13:00 { play Say() }')).toEqual(['receives Ask, which no scenario plays']);
});

test('a Dict that is the only value of a message keeps its braces at the message', () => {
  const day = [13, 14, 15].flatMap((h) => ['00', '15', '30', '45'].map((m) => `${h}:${m}: -1.5`)).join(', ');
  const once = formatPulse(`scenarios for "x.pulse" { scenario A { story S at 13:00 { A -> Filled({${day}}) -> B new Plan P by A { baseline: {${day}}; } } } }`);
  expect(once).toContain('A -> Filled({\n        13:00: -1.5, 13:15: -1.5,');
  expect(once).toContain('\n      }) -> B');
  expect(once).toMatch(/baseline: \{\n {10}13:00.*\n(.*\n)* {8}\};/);
  expect(formatPulse(once)).toBe(once);
});

test('the keys of a Dict are gone through by their type', () => {
  const orders = system.replace('message Ask', 'message Orders { filled: Dict<Mtu, Dict<Side, MW>>; } message Ask');
  const run = (value: string) => simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': orders, 's.pulse': `scenarios for "x.pulse" { scenario A { run until 15:00; story S at 13:00 {
    Validator -> Orders({14:00: {buy: 1}, 14:15: {sell: 2}, 14:30: {buy: 1, sell: 4}}) -> Trades
    Trades -> Filled(${value}) -> Validator } } }` } }));
  const net = run('dict(q: Mtu in Orders.filled: sum(s: Side in Orders.filled[q]: if s == sell then Orders.filled[q][s] else -Orders.filled[q][s]))');
  expect(net.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  expect(net.knowledgeViolations).toEqual([]);
  expect(base(net.messages[1].payload.power)).toEqual({ '14:00': -1, '14:15': 2, '14:30': 3 });
  const wrong = (value: string) => run(value).model.problems.filter((p) => p.kind === 'error').map((p) => p.detail).join('\n');
  expect(wrong('dict(q in Orders.filled: 1 MW)')).toContain('q in Orders.filled goes through its values: for its keys, say their type (q: Mtu in Orders.filled)');
  expect(wrong('dict(q: Side in Orders.filled: 1 MW)')).toContain('its keys are not Side');
});

test('sum adds dicts key by key, as + does', () => {
  const all = 'new Plan P by Trades { baseline: {14:00: 1}; } new Plan R by Trades { baseline: {14:00: 2, 14:15: 3}; }';
  expect(said(`${all} Trades -> Filled(sum(p in Plan: p.baseline)) -> Validator`)).toEqual([{ '14:00': 3, '14:15': 3 }]);
  expect(said(`${all} Trades -> Filled(sum(p in [P, R] where p.baseline == {}: p.baseline)) -> Validator`)).toEqual([{}]);
});

test('a constraint asks what was sold in a quarter', () => {
  const rule = system.replace(/\}$/, 'constraint Little { kind: resource; formula { forall p in Plan: forall q: Mtu in p.baseline: p.baseline[q] <= 2 MW } } }');
  const r = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': rule, 's.pulse': 'scenarios for "x.pulse" { scenario A { run until 15:00; story S at 13:00 { new Plan P by Trades { baseline: {14:00: 1, 14:15: 3}; } } } }' } }));
  expect(r.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  expect(r.violations).toHaveLength(1);
});

test('a scene with a type, in a file in another folder', () => {
  const files = {
    '../../x.pulse': system,
    '../setup/scenes.pulse': 'scenarios for "../../x.pulse" { scene Before(q: Mtu) { Trades -> Ask(q.previous) -> Validator } }',
    '../common/more.pulse': 'import Before from "../setup/scenes.pulse"; scenarios for "../../x.pulse" { scene Twice(q: Mtu) { play Before(q) play Before(q.next) } }',
    's.pulse': 'import Twice from "../common/more.pulse"; scenarios for "../../x.pulse" { scenario A { run until 15:00; story S at 13:00 { play Twice(14:30) } } }',
  };
  const r = simulate(compile({ scenarioFile: 's.pulse', files }));
  expect(r.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  expect(r.messages.map((m) => (m.payload.mtu as { interval: number[] }).interval[0] / 3600)).toEqual([14.25, 14.5]);
  // Another way to write the same path.
  const other = Object.fromEntries(Object.entries(files).map(([name, text]) => [name, text.replace('for "../../x.pulse"', 'for "./../../x.pulse"')]));
  expect(simulate(compile({ scenarioFile: 's.pulse', files: other })).messages).toHaveLength(2);
});

test('what no scenario plays is one line for a module', () => {
  const listed = system.replace('writes: Look;', 'writes: Look; receives: Net, Ask, Maybe;');
  const files = { 'x.pulse': listed, 's.pulse': 'scenarios for "x.pulse" { scenario A { run until 15:00; story S at 13:00 { Trades -> Net(1) -> Validator } } }' };
  expect(compile({ scenarioFile: 's.pulse', files }).problems.filter((p) => p.kind === 'error').map((p) => p.detail)).toEqual(['receives Ask, Maybe, which no scenario plays']);
});
