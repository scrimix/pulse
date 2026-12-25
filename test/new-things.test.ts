// What a new thing's values can use of the thing itself (`new Command[14:00] … { np: self.traded; }`), and which keyed thing a message is about.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { base } from './helpers';
import { simulate } from '../src/core/runtime';

const system = `system Trading {
  unit MW;
  knowledge Steering {
    type Mtu = Interval every 15min;
    entity Battery { limit: MW; }
    entity Trade { mtu: Mtu; power: MW; }
    entity Command[mtu: Mtu] {
      state np: MW = 1;
      state reserve: MW = 0;
      note: Text?;
      traded: MW = sum(t in Trade where t.mtu == mtu: t.power);
      half: MW = traded / 2;
      others: Number = count(c in Command);
      twice: MW = 2 * np;
    }
    message TradesChanged { mtu: Mtu; }
    message Corrected { from: Mtu; to: Mtu; }
    message TradeMade { trade: Trade; }
    message Follow { command: Command; }
  }
  module Exchange { knows: Steering; }
  // It keeps the trades itself.
  module Commands { knows: Steering; writes: Trade, Command; }
  module Site { knows: Steering; }
}`;
const trades = 'new Trade T1 by Commands { mtu: 14:00; power: 3; } new Trade T2 by Commands { mtu: 14:00; power: 1; } new Trade T3 by Commands { mtu: 14:15; power: 5; } Exchange -> TradesChanged(14:00) -> Commands';
const play = (lines: string, patch: (s: string) => string = String) => {
  const scenario = `scenarios for "x.pulse" { scenario S { run until 1h; Battery North { limit: 5; } Battery South { limit: 5; } story Day at 5s { ${lines} } } }`;
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': patch(system), 's.pulse': scenario } }));
  const end = run.views.at(-1)!.state;
  return { run, errors: run.model.problems.filter((p) => p.kind === 'error').map((p) => p.detail), odd: run.knowledgeViolations.flatMap((v) => v.problems), fields: (id: string) => base(end.get(id)?.fields), labels: run.events.map((e) => e.label) };
};
const made = (values: string, patch?: (s: string) => string) => play(`${trades} new Command[14:00] by Commands from TradesChanged { ${values} } Commands -> Follow(Command[14:00]) -> Site`, patch);

describe('something new uses its own calculated fields', () => {
  test('as a change of it right after would', () => {
    const r = made('np: self.traded;');
    expect([r.errors, r.odd]).toEqual([[], []]);
    expect(r.fields('Command[14:00]')).toMatchObject({ np: 4, traded: 4 });
    expect(r.labels).toContain('Command[14:00] { mtu: 14:00, np: self.traded = 4 MW } from TradesChanged');
    const changed = play(`${trades} new Command[14:00] by Commands { } change Command[14:00] by Commands from TradesChanged { np: self.traded; } Commands -> Follow(Command[14:00]) -> Site`);
    expect(changed.fields('Command[14:00]')).toEqual(r.fields('Command[14:00]'));
  });

  test('also one that uses another, in an expression, and through self', () => {
    expect(made('np: self.half + 1 MW; reserve: self.traded;').fields('Command[14:00]')).toMatchObject({ np: 3, reserve: 4 });
    // Whichever is written first.
    const half = 'half: MW = traded / 2;';
    expect(made('np: self.half;', (s) => s.replace(half, '').replace('traded: MW', `${half} traded: MW`)).fields('Command[14:00]')).toMatchObject({ np: 2 });
  });

  test('what the same line sets is still at its default', () => {
    expect(made('np: 7; reserve: self.twice;').fields('Command[14:00]')).toMatchObject({ np: 7, reserve: 2, twice: 14 });
  });

  test('a calculated field that counts its own kind counts the new thing; a value in the line sees what was there before', () => {
    expect(made('np: self.others * 1 MW; reserve: count(c in Command) * 1 MW;').fields('Command[14:00]')).toMatchObject({ np: 1, reserve: 0 });
  });

  test('so does a default that is not given', () => {
    const r = made('np: 3;', (s) => s.replace('state reserve: MW = 0;', 'state reserve: MW = twice;'));
    expect([r.odd, r.fields('Command[14:00]')]).toMatchObject([[], { np: 3, reserve: 6 }]);
  });

  test('making it leaves no trace of what it had before', () => {
    const r = made('np: self.traded;');
    const born = r.run.events.find((e) => e.kind === 'new' && e.label.startsWith('Command'))!;
    expect(base(born.writes.filter((w) => w.field === 'np'))).toMatchObject([{ before: null, after: 4 }]);
  });

  test('a field that only the line itself gives a value is an error, also behind a calculated one', () => {
    const required = (s: string) => s.replace('state np: MW = 1;', 'np: MW;');
    expect(made('np: 3; reserve: self.np;', required).errors).toEqual(['Command[14:00].reserve: self.np uses np, which has no value yet: only this line gives it one']);
    expect(made('np: 3; reserve: self.twice;', required).errors).toEqual(['Command[14:00].reserve: self.twice uses np, which has no value yet: only this line gives it one']);
    expect(made('np: self.traded;', required).errors).toEqual([]);
    // A name that a formula binds is not the field.
    expect(made('np: 3; reserve: sum(np in [1, 2]: np) * 1 MW;', required).errors).toEqual([]);
  });
});

describe('what is there from the start uses calculated fields too', () => {
  const small = `system T { unit MW; knowledge K {
    entity Battery { limit: MW; half: MW = limit / 2; }
    entity Plan { a: MW; state d: MW = twice; twice: MW = a * 2; }
  } module M { knows: K; writes: Plan; } }`;
  const start = (body: string) => {
    const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': small, 's.pulse': `scenarios for "x.pulse" { scenario S { run until 1h; ${body} } }` } }));
    return { errors: run.model.problems.map((p) => p.detail), plan: base(run.views[0].state.get('P')?.fields) };
  };
  test('its own, whichever is written first, and in a default', () => {
    expect(start('Plan P { a: 3; }')).toEqual({ errors: [], plan: { a: 3, d: 6, twice: 6 } });
    expect(start('Plan P { d: self.twice + 1 MW; a: 3; }')).toEqual({ errors: [], plan: { a: 3, d: 7, twice: 6 } });
  });
  test("another thing's, also one declared after it", () => {
    expect(start('Plan P { a: North.half; } Battery North { limit: 5; }')).toEqual({ errors: [], plan: { a: 2.5, d: 5, twice: 5 } });
  });
  test('but nothing is worked out from itself', () => {
    expect(start('Plan P { a: self.twice; }').errors).toEqual(['P.a is worked out from itself: a from twice from a']);
    expect(start('Plan P { a: 3; d: self.d; }').errors).toEqual(['P.d is worked out from itself: d from d']);
  });
});

describe('a name cannot stand for something else by chance', () => {
  const errors = (values: string, field = '', constraint = 'true', more = '') => {
    const small = `system T { unit MW; knowledge K {
      enum Side { left, twice }
      entity Battery { limit: MW; }
      entity Plan { a: MW; side: Side; battery: id Battery; twice: MW = a * 2; ${field} }
      constraint Fine { kind: quality; formula { ${constraint} } }
    } module M { knows: K; writes: Plan; } }`;
    const scenario = `scenarios for "x.pulse" { scenario S { run until 1h; Battery North { limit: 5; } ${more} story Day at 5s { new Plan P by M { ${values} } } } }`;
    return compile({ scenarioFile: 's.pulse', files: { 'x.pulse': small, 's.pulse': scenario } }).problems.map((p) => p.detail);
  };
  const fine = 'a: 3; side: left; battery: North;';

  test('in a scenario, its own fields are self.field, and a bare name is never one of them', () => {
    expect(errors('a: self.twice; side: left; battery: North;')[0]).toContain('self.twice uses a, which has no value yet');
    expect(errors('a: twice * 1; side: left; battery: North;')).toEqual(['twice * 1: twice is a field of Plan: write self.twice']);
    expect(errors('a: twice; side: left; battery: North;')).toEqual(['twice is a field of Plan: write self.twice']);
    expect(errors('a: left; side: left; battery: left;')).toEqual(Array(2).fill('left is a choice or a status, not a value to work with'));
    expect(errors(fine.replace('left', 'a'))).toEqual(['a is a field of Plan: write self.a']);
    expect(errors(fine.replace('left', 'twice'))).toEqual([]); // the choice of Side
    expect(errors(fine.replace('North', 'Nrth'))).toEqual(['Nrth is not defined']);
  });

  test('the system file does not know the things of a scenario', () => {
    const unknown = 'North is a thing of the scenario, which the system file does not know: go through a field, or through every Battery';
    expect(errors(fine, 'x: MW = North.limit;')).toEqual([unknown]);
    expect(errors(fine, 'state x: MW = North.limit;')).toEqual([unknown]);
    expect(errors(fine, '', 'North.limit > 9 MW')).toEqual([unknown]);
    expect(errors(fine, 'x: MW = sum(b in Battery where b == battery: b.limit);')).toEqual([]);
  });

  test('a field, a variable, a choice and a thing have different names where they could be mixed up', () => {
    expect(errors(fine, 'x: MW = sum(a in Battery: a.limit);')).toEqual(['a is a field of Plan: give the variable another name']);
    expect(errors(fine, 'x: Bool = side == twice;')).toEqual(['side == twice: twice is a field of Plan, and also one of left, twice: rename one']);
    expect(errors(fine, 'x: Bool = a == left;')).toEqual(['a == left: left is a choice or a status, and a is not']);
    expect(errors(fine, '', 'true', 'Battery left { limit: 1; }')).toContain('left is also a choice or a status: give the thing another name');
  });
});

test('a name that means nothing is an error, not a word', () => {
  expect(made('np: trded;').errors).toEqual(['trded is not defined']);
  expect(made('np: trded + 1 MW;').errors).toEqual(['trded is not defined']);
  expect(made('np: 1; note: lunch;').errors).toEqual(['is Text, written in quotes; given lunch']);
  expect(play('Commands -> TradeMade(trded + 1) -> Site').errors).toContain('trded is not defined');
  expect(play('Exchange -> TradesChanged(14:00) -> Commands new Command[14:00] by Commands { } change Command[14:00] by Commands { np: trded; } Commands -> Follow(Command[14:00]) -> Site').errors).toEqual(['trded is not defined']);
});

describe('a message with the whole key is about that thing', () => {
  const change = (message: string, key = '14:00', patch?: (s: string) => string) => play(`new Command[${key}] by Commands { } Commands -> Follow(Command[${key}]) -> Site ${message} change Command[${key}] by Commands from ${message.match(/> (\w+)\(/)![1]} { np: 2; } Commands -> Follow(Command[${key}]) -> Site`, patch);
  test('also when the key is no thing', () => {
    const r = change('Exchange -> TradesChanged(14:00) -> Commands');
    expect([r.errors, r.odd]).toEqual([[], []]);
  });

  test('the run says when it is about another one, there or not', () => {
    expect(change('Exchange -> TradesChanged(14:15) -> Commands').odd).toEqual(['changes Command[14:00] from TradesChanged, which is about Command[14:15]']);
  });

  test('by name and type: two of the type do not say which', () => {
    expect(change('Exchange -> Corrected(14:00, 14:15) -> Commands').errors).toEqual(['Command[14:00] is changed from Corrected, which does not say which Command it is about: it has no mtu (Mtu)']);
    expect(change('Exchange -> TradesChanged(3) -> Commands', '14:00', (s) => s.replace('TradesChanged { mtu: Mtu; }', 'TradesChanged { mtu: Number; }')).errors).toContainEqual(expect.stringMatching(/it has no mtu \(Mtu\)$/));
  });

  test('or through the one thing it names that has it', () => {
    const made = (quarter: string) => change(`new Trade T by Commands { mtu: ${quarter}; power: 1; } Commands -> TradeMade(T) -> Site`);
    expect([made('14:00').errors, made('14:00').odd]).toEqual([[], []]);
    expect(made('14:15').odd).toEqual(['changes Command[14:00] from TradeMade, which is about Command[14:15]']);
  });

  test('or through the one record it carries that has it, also inside another', () => {
    const record = (type: string) => (s: string) => s.replace('message TradesChanged { mtu: Mtu; }', `type Deal { mtu: Mtu; power: MW; } type Same = Deal; type Row { deal: Same; } message TradesChanged { ${type} }`);
    const deal = (quarter: string) => `{ mtu: ${quarter}; power: 1; }`;
    const one = (quarter: string) => change(`Exchange -> TradesChanged(${deal(quarter)}) -> Commands`, '14:00', record('deal: Same;'));
    expect([one('14:00').errors, one('14:00').odd]).toEqual([[], []]);
    expect(one('14:15').odd).toEqual(['changes Command[14:00] from TradesChanged, which is about Command[14:15]']);
    const inside = change(`Exchange -> TradesChanged({ deal: ${deal('14:15')}; }) -> Commands`, '14:00', record('row: Row;'));
    expect([inside.errors, inside.odd]).toEqual([[], ['changes Command[14:00] from TradesChanged, which is about Command[14:15]']]);
    const two = change(`Exchange -> TradesChanged(${deal('14:00')}, ${deal('14:15')}) -> Commands`, '14:00', record('sold: Deal; bought: Deal;'));
    expect(two.errors).toEqual(['Command[14:00] is changed from TradesChanged, which does not say which Command it is about: it has sold.mtu and bought.mtu']);
  });

  test('a part of the key is not enough', () => {
    const fleet = (fields: string) => (s: string) => s.replace('Command[mtu: Mtu]', 'Command[battery: id Battery, mtu: Mtu]').replace('TradesChanged { mtu: Mtu; }', `TradesChanged { ${fields} }`);
    expect(change('Exchange -> TradesChanged(North) -> Commands', 'North, 14:00', fleet('battery: id Battery;')).errors).toEqual(['Command[North, 14:00] is changed from TradesChanged, which does not say which Command it is about: it has no mtu (Mtu)']);
    const both = fleet('mtu: Mtu; battery: id Battery;');
    expect(change('Exchange -> TradesChanged(14:00, North) -> Commands', 'North, 14:00', both).odd).toEqual([]);
    expect(change('Exchange -> TradesChanged(14:00, South) -> Commands', 'North, 14:00', both).odd).toContain('changes Command[North, 14:00] from TradesChanged, which is about Command[South, 14:00]');
  });

  test('a lifecycle moves the one with the key', () => {
    const r = play('new Command[14:00] by Commands { } new Command[14:15] by Commands { } Commands -> Follow(Command[14:00]) -> Site Exchange -> TradesChanged(14:00) -> Commands',
      (s) => s.replace('note: Text?;', 'note: Text?; status: lifecycle;').replace('message TradesChanged', 'lifecycle Command { Open -> Traded on TradesChanged; } message TradesChanged'));
    expect(r.errors).toEqual([]);
    expect([r.fields('Command[14:00]')!.status, r.fields('Command[14:15]')!.status]).toEqual(['Traded', 'Open']);
  });
});
