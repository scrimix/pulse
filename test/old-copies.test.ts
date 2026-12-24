// The trades of a quarter as one thing: whoever works something out from an old copy of it is reported, in the story
// it was sent in as in a later one.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';

const system = `system X {
  unit MW;
  type Quarter = Interval every 15min;
  knowledge Trading {
    entity Trade { mtu: Quarter; power: MW; }
    entity QuarterTrades[mtu: Quarter] { trades: List<Trade>; }
    message Records { of: QuarterTrades; }
    message Total { traded: MW; }
  }
  module Desk { knows: Trading; writes: Trade, QuarterTrades; }
  module Agent { knows: Trading; }
}`;
const send = 'Desk -> Records(QuarterTrades[14:30]) -> Agent';
const use = 'Agent -> Total(sum(t in QuarterTrades[14:30].trades: t.power)) -> Desk';
const old = (between: string) => {
  const r = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': `scenarios for "x.pulse" { scenario A {
    run until 15:00;
    story Tell at 13:12 {
      new Trade T1 by Desk { mtu: 14:30; power: 1 MW; }
      new QuarterTrades[14:30] by Desk { trades: [T1]; }
      ${send}
      new Trade T2 by Desk { mtu: 14:30; power: 2 MW; }
      change QuarterTrades[14:30] by Desk { trades: [T1, T2]; }
      ${between}
      ${use}
    }
  } }` } }));
  expect(r.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  return r.staleCopies.map((c) => `${c.who}: ${c.copies.map((x) => `${x.thing}.${x.field} ${x.copied} -> ${x.now}`)}`);
};

test('an old list is reported when something is worked out from it, wherever the story is cut', () => {
  const found = ['Agent: QuarterTrades[14:30].trades [T1] -> [T1, T2]'];
  expect(old('')).toEqual(found);
  expect(old('} story Decide at 13:20 {')).toEqual(found);
});

test('one that was sent again is not old', () => {
  expect(old(send)).toEqual([]);
});

// What a number was worked out from is used, and only that.
const market = `system X {
  unit MW;
  type Quarter = Interval every 15min;
  knowledge Trading {
    entity QuarterTrades[mtu: Quarter] {
      exchange: MW;
      state byHand: MW = 0;
      state editedByHand: Bool = false;
      total: MW = exchange + byHand;
    }
    entity Book { sold: Dict<Quarter, MW>; }
    entity Look { trades: QuarterTrades; missing: MW = 5 MW - trades.total; }
    entity Plan { want: MW; }
    message Told { trades: QuarterTrades; }
    message TellBook { book: Book; }
    message Order { power: MW; }
  }
  module Desk { knows: Trading; writes: QuarterTrades, Book; }
  module Agent { knows: Trading; writes: Look, Plan; }
}`;
const used = (lines: string) => {
  const r = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': market, 's.pulse': `scenarios for "x.pulse" { scenario A {
    run until 15:00;
    story Tell at 13:00 {
      new QuarterTrades[14:30] by Desk { exchange: 1; }
      new Book B by Desk { sold: {14:30: 1, 14:45: 1}; }
      Desk -> Told(QuarterTrades[14:30]) -> Agent
      Desk -> TellBook(B) -> Agent
      ${lines}
    }
  } }` } }));
  expect(r.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  return r.staleCopies.flatMap((c) => c.copies.map((x) => `${c.who}: ${x.holder && `${x.holder} has `}${x.thing}.${x.field} ${x.copied} -> ${x.now}`));
};
const sells = 'change QuarterTrades[14:30] by Desk { byHand: 2; }';
const looks = 'new Look L by Agent { trades: QuarterTrades[14:30]; }';
const again = 'Desk -> Told(QuarterTrades[14:30]) -> Agent change L by Agent { trades: QuarterTrades[14:30]; }';

test('a number worked out from an old copy in a thing that is worked on is a use of it', () => {
  const found = ['Agent: L has QuarterTrades[14:30].byHand 0 MW -> 2 MW'];
  expect(used(`${looks} ${sells} Agent -> Order(5 MW - L.trades.total) -> Desk ${again}`)).toEqual(found);
  expect(used(`${looks} ${sells} Agent -> Order(L.missing) -> Desk ${again}`)).toEqual(found);
  expect(used(`${looks} ${sells} new Plan P by Agent { want: L.missing; } ${again}`)).toEqual(found);
  expect(used(`${looks} ${sells} ${again} Agent -> Order(L.missing) -> Desk`)).toEqual([]);
});

test('a record keeps how things were: a Look that no story changes', () => {
  expect(used(`${looks} ${sells} Agent -> Order(L.missing) -> Desk`)).toEqual([]);
});

test('what the last message said is a copy too', () => {
  expect(used(`${sells} Agent -> Order(5 MW - Told.trades.total) -> Desk`)).toEqual(['Agent: QuarterTrades[14:30].byHand 0 MW -> 2 MW']);
});

test('what the number was not worked out from may be old', () => {
  expect(used('change QuarterTrades[14:30] by Desk { editedByHand: true; } Agent -> Order(QuarterTrades[14:30].total) -> Desk')).toEqual([]);
  expect(used(`${sells} Agent -> Order(QuarterTrades[14:30].exchange) -> Desk`)).toEqual([]);
  expect(used('change B by Desk { sold[14:45]: 9; } Agent -> Order(B.sold[14:30]) -> Desk')).toEqual([]);
  expect(used('change B by Desk { sold[14:30]: 9; } Agent -> Order(B.sold[14:30]) -> Desk')).toEqual(['Agent: B.sold {14:30: 1 MW} -> {14:30: 9 MW}']);
  expect(used('change B by Desk { sold[14:45]: 9; } Agent -> Order(sum(p in B.sold: p)) -> Desk')).toEqual(['Agent: B.sold {14:30: 1 MW, 14:45: 1 MW} -> {14:30: 1 MW, 14:45: 9 MW}']);
});

test('a number worked out in time and kept is a decision made', () => {
  expect(used(`new Plan P by Agent { want: 5 MW - QuarterTrades[14:30].total; } ${sells} Agent -> Order(P.want) -> Desk`)).toEqual([]);
});
