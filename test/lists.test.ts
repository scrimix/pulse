// `entity Orders[run: Time] = List<Order>;`: a thing that is a list; and records (`type Order { … }`), written in a message and with calculated fields.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';

const system = (more = '') => `system Trading {
  unit MW;
  unit EUR;
  knowledge Market {
    enum Side { buy, sell }
    type Order { side: Side; power: MW; price: EUR; twice: EUR = price * 2; dear: Bool = twice > 100 EUR; note: Text?; trade: Trade?; }
    entity Trade { power: MW; }
    entity Orders[run: Time] = List<Order>;
    entity Staged[minute: Time] = List<Trade> { state synced: Bool = false; total: MW = sum(t in self: t.power); }
    entity Book { best: Order; }
    message SendOrders { orders: Orders; }
    message SendPlain { orders: List<Order>; }
    message SendStaged { trades: Staged; }
    message SendOne { order: Order; }
    message Total { power: MW; }
    message Price { price: EUR; }
    message Wait { }
    ${more}
  }
  module Agent { knows: Market; writes: Orders, Staged, Trade, Book; }
  module Bot { knows: Market; }
  constraint NoneDear { kind: obligation; formula { forall o in Orders: forall order in o: not order.dear } }
}`;
const play = (lines: string, { before = '', more = '' } = {}) => {
  const text = `scenarios for "x.pulse" { scenario S { run until 15:00; ${before} story A at 14:00 { ${lines} } } }`;
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system(more), 's.pulse': text } }));
  return {
    run,
    errors: run.model.problems.filter((p) => ['error', 'unheard', 'owner'].includes(p.kind)).map((p) => p.detail),
    labels: run.events.map((e) => e.label),
    broken: run.violations.map((v) => v.constraint),
  };
};
const one = '{ side: buy; power: 1; price: 50; }';
const trades = 'new Trade T1 by Agent { power: 1; } new Trade T2 by Agent { power: 2; } new Staged[14:00] by Agent = [T1];';
const totals = (labels: string[]) => labels.filter((l) => l.includes('Total(')).map((l) => / = ([^=]*)\) ->/.exec(l)?.[1]);

describe('a thing that is a list', () => {
  test('is made with =, sent under its name, and gone through as a list', () => {
    const r = play(`new Orders[14:00] by Agent = [${one}, { side: sell; power: 2; price: 60; }]; Agent -> SendOrders(Orders[14:00]) -> Bot Agent -> SendPlain(Orders[14:00]) -> Bot`);
    expect(r.errors).toEqual([]);
    expect(r.labels).toContain('Agent -> SendOrders(Orders[14:00]) -> Bot');
    expect(r.labels.find((l) => l.includes('SendPlain'))).toContain('Orders[14:00] = [{ side: buy; power: 1 MW; price: 50 EUR }, { side: sell;');
    expect(r.broken).toEqual(['NoneDear']);
  });

  test('has other fields, and is changed with self + […]', () => {
    const r = play(`${trades} change Staged[14:00] by Agent = self + [T2] { synced: true; } change Staged[14:00] by Agent { synced: false; } Agent -> Total(Staged[14:00].total) -> Bot change Staged[14:00] by Agent = [];`);
    expect(r.errors).toEqual([]);
    expect(totals(r.labels)).toEqual(['3 MW']);
    expect(r.run.views.at(-1)!.state.get('Staged[14:00]')!.fields).toMatchObject({ list: [], synced: false });
  });

  test('gives what is added the type of its items', () => {
    const r = play(`new Orders[14:00] by Agent = []; change Orders[14:00] by Agent = self + [${one}]; Agent -> SendPlain(Orders[14:00] + [${one}]) -> Bot`);
    expect(r.errors).toEqual([]);
    expect(r.labels.find((l) => l.startsWith('Orders[14:00] {') && l.includes('was []'))).toContain('power: 1 MW; price: 50 EUR');
    expect(r.labels.find((l) => l.includes('SendPlain'))).not.toMatch(/ = .*power: 1;/);
    expect(play(`new Orders[14:00] by Agent = []; change Orders[14:00] by Agent = self + [{ sde: buy; power: 1; price: 5; }];`).errors.join()).toContain('Order, which has no sde');
  });

  test('is a list in every formula', () => {
    const it = 'Staged[14:00]';
    const all = [`sum(t in ${it}: t.power)`, `${it}[1].power`, `first(${it}).power`, `sum(t in ${it}[1..]: t.power)`, `count(t in ${it}) * 1 MW`, `length(${it}) * 1 MW`,
      `if T2 in ${it} then 1 MW else 0 MW`, `if ${it} == [T1, T2] then 1 MW else 0 MW`, `if ${it} == [T1] then 1 MW else 0 MW`, `sum(t in ${it} + [T1]: t.power)`];
    const r = play(`${trades} change ${it} by Agent = [T1, T2]; ${all.map((e) => `Agent -> Total(${e}) -> Bot`).join(' ')}`);
    expect(r.errors).toEqual([]);
    expect(r.labels.filter((l) => l.includes('Total(')).map((l) => l.replace(/\) -> Bot$/, '').split(' = ').at(-1))).toEqual(['3 MW', '2 MW', '1 MW', '2 MW', '2 MW', '2 MW', '1 MW', '1 MW', '0 MW', '4 MW']);
  });

  test('is old in the hands of who was sent it before it changed', () => {
    const r = play(`${trades} Agent -> SendStaged(Staged[14:00]) -> Bot Agent -> Wait() -> Bot change Staged[14:00] by Agent = self + [T2]; Bot -> Total(sum(t in SendStaged.trades: t.power)) -> Agent Bot -> Total(SendStaged.trades.total) -> Agent`);
    expect(r.errors).toEqual([]);
    expect(totals(r.labels)).toEqual(['1 MW', '1 MW']);
    expect(r.run.staleCopies.length).toBeGreaterThan(0);
  });

  test('can be there from the start, and different at the start', () => {
    const r = play('Agent -> Wait() -> Bot', { before: `Orders[12:00] = [${one}]; start { change Orders[12:00] = self + [${one}]; }` });
    expect(r.errors).toEqual([]);
    expect(r.run.views[0].state.get('Orders[12:00]')!.fields.list).toHaveLength(2);
  });

  test('is given only with =, a list, and only where the entity is one', () => {
    const error = (lines: string) => play(lines).errors.join('\n');
    expect(error('new Orders[14:00] by Agent;')).toContain('Orders[14:00] is a list, and is not given one');
    expect(error('new Orders[14:00] by Agent { list: []; }')).toContain('Orders[14:00] is a list itself');
    expect(error('new Orders[14:00] by Agent = 5 MW;')).toContain('is a list ([ … ]); given 5 MW');
    expect(error('new Trade T by Agent = [];')).toContain('Trade is not a list');
    expect(error('new Orders[14:00] by Agent = []; Agent -> SendPlain(Orders[14:00].list) -> Bot')).toContain('write Orders[14:00]');
    expect(error(`Agent -> SendOrders([${one}]) -> Bot`)).toContain('SendOrders.orders is Orders, a list that somebody makes and owns');
    expect(() => play('Agent -> Wait() -> Bot', { more: 'entity Bad = List<Trade> { list: MW; }' })).toThrow('Bad is a list itself');
    expect(() => play('Agent -> Wait() -> Bot', { more: 'entity Bad[at: Time] = Dict<Side, MW>;' })).toThrow('an entity is a list');
  });

  test('keeps its layout', () => {
    const text = 'scenarios for "x.pulse" {\n  scenario S {\n    story A at 14:00 {\n      change Staged[14:00] by Agent = self + [T2] { synced: true; }\n      new Orders[14:00] by Agent = [];\n    }\n  }\n}\n';
    expect(formatPulse(text)).toBe(text);
  });
});

describe('a record', () => {
  test('can be written in a message, on its own and in a list', () => {
    const r = play(`Agent -> SendOne(${one}) -> Bot Agent -> SendPlain([${one}]) -> Bot`);
    expect(r.errors).toEqual([]);
    expect(r.run.messages[0].payload.order).toMatchObject({ side: 'buy' });
  });

  test('says what is wrong in it, in a message and in a field', () => {
    for (const [line, place] of [[(r: string) => `Agent -> SendOne(${r}) -> Bot`, 'SendOne.order '], [(r: string) => `new Book B by Agent { best: ${r}; }`, '']] as const) {
      const error = (record: string) => play(line(record)).errors.join('\n');
      expect(error('{ sde: buy; power: 1; price: 5; }')).toContain(`${place}is Order, which has no sde; it has side, power, price, note, trade`);
      expect(error('{ side: buy; power: 1; }')).toContain(`${place}is Order, and has no price`);
      expect(error('{ side: byu; power: 1; price: 5; }')).toContain('is buy, sell; given byu');
      expect(error('{ side: buy; power: 1; price: 5; twice: 10; }')).toContain('Order.twice is calculated');
      expect(error('{ side: buy; power: 1 EUR; price: 5; }')).toContain('Order.power is MW; given EUR');
      expect(error('{ side: buy, power: 1, price: 5 }')).toContain(`${place}is Order, a record: its fields end with ; and not with a comma ({ side: buy; power: 1; price: 5; })`);
    }
    expect(() => play('new Trade T by Agent { power: 1, }')).toThrow('fields end with ; and not with a comma');
    expect(play('Agent -> SendStaged({ power: 1; }) -> Bot').errors.join()).toContain('a thing that somebody makes');
  });

  test('works out its calculated fields, also from each other, and in a message', () => {
    const r = play(`new Book B by Agent { best: ${one}; } Agent -> Price(B.best.twice) -> Bot Agent -> SendOne(${one}) -> Bot Bot -> Price(SendOne.order.twice) -> Agent Bot -> Price(if SendOne.order.dear then 1 EUR else 2 EUR) -> Agent`);
    expect(r.errors).toEqual([]);
    expect(r.labels.filter((l) => l.includes('Price(')).map((l) => l.replace(/\) -> \w+$/, '').split(' = ').at(-1))).toEqual(['100 EUR', '100 EUR', '2 EUR']);
    expect(play('Agent -> Wait() -> Bot', { more: 'type Odd { a: MW = b; b: MW = self.a; }' }).errors.join()).toContain('is worked out from itself: a from b from a');
  });

  test('holds a copy of a thing, which stays as it was', () => {
    const r = play(`new Trade T1 by Agent { power: 1; } new Book B by Agent { best: { side: buy; power: 1; price: 5; trade: T1; }; } change T1 by Agent { power: 9; } Agent -> Total(B.best.trade.power) -> Bot`);
    expect(r.errors).toEqual([]);
    expect(totals(r.labels)).toEqual(['1 MW']);
  });
});
