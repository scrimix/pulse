// `new Energy[q, CheckPower.direction] by Validator { … }`: a key that comes from a message of the story, worked out before the run.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { base } from './helpers';

const system = `system Trading {
  unit MW;
  knowledge Market {
    type Mtu = Interval every 15min;
    enum Side { buy, sell }
    enum Direction { Generation, Consumption }
    entity Trader { }
    entity Trade { quarter: Mtu; side: Side; note: Number = 0; }
    entity Energy[quarter: Mtu, direction: Direction] { power: MW; }
    message EnterTrade { quarter: Mtu; side: Side; power: MW; }
    message CheckPower { quarter: Mtu; direction: Direction; power: MW; }
    message Saw { trade: Trade; }
    message Which { trade: id Trade; }
    message Answer { power: MW; }
    type Order { quarter: Mtu; side: Side; power: MW; direction: Direction = if side == sell then Generation else Consumption; note: Text?; }
    type Deal = Order;
    type Row { deal: Deal; }
    message Enter { order: Deal; }
    message Rows { row: Row; }
  }
  module Trades { knows: Market; writes: Trade; }
  module Validator { knows: Market; writes: Energy; }
}`;
const check = 'Trades -> CheckPower(q, if EnterTrade.side == sell then Generation else Consumption, EnterTrade.power) -> Validator';
const make = 'new Energy[q, CheckPower.direction] by Validator { power: CheckPower.power; }';
const play = (lines: string, scene = `${check} ${make}`) => {
  const text = `scenarios for "x.pulse" { scene ByHand(q) { ${scene} } scenario S { run until 15:00; Trader Olga; story A at 14:00 { ${lines} } } }`;
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': text } }));
  const energy = [...run.views.at(-1)!.state].filter(([id]) => id.startsWith('Energy')).map(([id, thing]) => [id, base(thing.fields)]);
  return { energy, errors: run.model.problems.filter((p) => ['error', 'unheard', 'owner'].includes(p.kind)).map((p) => p.detail), odd: run.knowledgeViolations.flatMap((v) => v.problems) };
};
const enter = (q: string, side: string) => `Olga -> EnterTrade(${q}, ${side}, 1) -> Trades play ByHand(${q})`;

describe('a key from a message', () => {
  test('is what the message says, also when that comes from the message before', () => {
    const r = play(`${enter('14:30', 'sell')} ${enter('14:45', 'buy')}`);
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.energy.map(([id]) => id)).toEqual(['Energy[14:30, Generation]', 'Energy[14:45, Consumption]']);
    expect(r.energy[0][1]).toMatchObject({ direction: 'Generation', power: 1 });
  });

  test('says which one is changed, sent and read', () => {
    const it = 'Energy[q, CheckPower.direction]';
    const r = play(enter('14:30', 'sell'), `${check} ${make} change ${it} by Validator from CheckPower { power: ${it}.power + 1 MW; } Validator -> Answer(${it}.power) -> Trades`);
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.energy).toEqual([['Energy[14:30, Generation]', expect.objectContaining({ power: 2 })]]);
    const either = play(`${enter('14:30', 'sell')} ${enter('14:30', 'sell')}`, `${check} ${make.replace('new', 'new or change')}`);
    expect([either.errors, either.odd, either.energy.length]).toEqual([[], [], 1]);
  });

  test('can be worked out in the brackets, by name, and as the next quarter', () => {
    const r = play('Olga -> EnterTrade(quarter: 14:30, side: buy, power: -1) -> Trades Trades -> CheckPower(power: EnterTrade.power, quarter: EnterTrade.quarter.next, direction: Generation) -> Validator new Energy[CheckPower.quarter.previous, if CheckPower.power < 0 MW then Consumption else Generation] by Validator { power: 1; } new Energy[CheckPower.quarter, Generation] by Validator { power: 1; }');
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.energy.map(([id]) => id)).toEqual(['Energy[14:30, Consumption]', 'Energy[14:45, Generation]']);
  });

  test('comes from a thing that the message carries, unless that changes or is only its id', () => {
    const trade = (send: string, more = '') => play(`new Trade T by Trades { quarter: 14:30; side: sell; } ${more} Trades -> ${send}(T) -> Validator new Energy[${send}.trade.quarter, Generation] by Validator { power: 1; }`);
    const r = trade('Saw');
    expect([r.errors, r.odd, r.energy.map(([id]) => id)]).toEqual([[], [], ['Energy[14:30, Generation]']]);
    expect(trade('Which').errors.join()).toContain('Which.trade says only which Trade it is');
    expect(trade('Saw', 'change T by Trades { quarter: 14:45; }').errors.join()).toContain('Saw.trade.quarter changes in story A');
  });
});

describe('a record in a message', () => {
  const order = '{ quarter: 14:30; side: sell; power: 1; }';

  test('says a key: its fields, also inside another record, under another name of the type, and worked out by it', () => {
    const r = play(`Trades -> Enter(${order}) -> Validator new Energy[Enter.order.quarter.next, Enter.order.direction] by Validator { power: Enter.order.power; }
      Trades -> Rows({ deal: Enter.order; }) -> Validator new Energy[Rows.row.deal.quarter, if Rows.row.deal.side == sell then Consumption else Generation] by Validator { power: 2; }`);
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.energy.map(([id]) => id)).toEqual(['Energy[14:45, Generation]', 'Energy[14:30, Consumption]']);
  });

  test('gives a field to the next message, and a key comes from that', () => {
    const r = play(`Olga -> Enter(${order}) -> Trades Trades -> CheckPower(Enter.order.quarter, Enter.order.direction, Enter.order.power) -> Validator ${make.replace('[q', '[14:30')}`);
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.energy).toEqual([['Energy[14:30, Generation]', expect.objectContaining({ power: 1 })]]);
  });

  test('that lacks the field, or has none of that name, says so', () => {
    const error = (record: string, key: string) => play(`Trades -> Enter(${record}) -> Validator new Energy[14:30, ${key}] by Validator { power: 1; }`).errors.join();
    expect(error('{ quarter: 14:30; power: 1; }', 'Enter.order.direction')).toContain('side is not given');
    expect(error(order, 'Enter.order.way')).toContain('Order has no way');
  });
});

describe('what is wrong with a key from a message', () => {
  test('is an error, or somebody who has not heard it', () => {
    expect(play('play ByHand(14:30)', make).errors.join()).toContain('Energy[14:30, CheckPower.direction]: nobody says CheckPower before it in this story. Which one it is has to be known before the run');
    expect(play(enter('14:30', 'sell'), `${check} new Energy[q, CheckPower.side] by Validator { power: 1; }`).errors.join()).toContain('CheckPower has no side');
    expect(play(enter('14:30', 'sell'), 'new Energy[q, if EnterTrade.side == sell then Generation else Consumption] by Validator { power: 1; }').errors).toContain('Validator uses EnterTrade, which it has not heard or said in this story');
    expect(play(enter('14:30', 'sell'), `${check} new Energy[q, EnterTrade.side] by Validator { power: 1; }`).errors.join()).toContain('Energy.direction is Generation, Consumption; given sell');
    expect(play(`Validator -> Answer(count(t in Trade) * 1 MW) -> Trades new Energy[14:30, if Answer.power > 1 MW then Generation else Consumption] by Validator { power: 1; }`).errors.join()).toContain('is not known before the run');
  });

  test('is still written out where nothing was said before: at the start', () => {
    expect(() => play('} } scenario T { Energy[14:30, CheckPower.direction] { power: 1; } story B at 14:00 {')).toThrow(/a key is written out here/);
  });
});
