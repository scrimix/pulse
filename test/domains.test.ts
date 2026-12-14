// The examples beyond the furniture line, told in stories: home batteries (a continuous quantity), a family
// doctor and an online shop. Each test pins the finding its scenario is there to show.
import { describe, expect, test } from 'vitest';
import type { Run } from '../src/core/runtime';
import { runModel as runFile, violated } from './helpers';

const knowledge = (r: Run) => r.knowledgeViolations.flatMap((v) => v.problems);

/** Runs a scenario that must be well told (nothing undefined, nothing said or read without knowing it); returns the run. */
const told = (file: string, scenario: string, patch?: (text: string) => string) => {
  const r = runFile(file, scenario, patch);
  expect(r.model.findings).toEqual([]);
  expect(knowledge(r)).toEqual([]);
  expect(r.transitions.filter((t) => t.problems.length)).toEqual([]);
  return r;
};

describe('battery fleet: batteries are told what to do in a story', () => {
  const charge = (r: Run, battery: string) => r.views.at(-1)!.state.get(battery)!.fields.charge as number;

  test('AnnAndBenDeliver: the home keeps what was sold', () => {
    const r = told('energy/scenarios/ann-and-ben-deliver.pulse', 'AnnAndBenDeliver');
    expect(violated(r)).toEqual([]);
    expect(r.actions.map((a) => `${a.module} ${a.device}.${a.action}`)).toEqual(['HomeManager BenBattery.supplyHouse', 'Aggregator AnnBattery.supplyGrid', 'Aggregator BenBattery.supplyGrid']);
    // The meters repeat, every half hour to the end.
    expect(r.messages.filter((m) => m.type === 'Reading' && m.from === 'AnnBattery').map((m) => m.time / 60)).toEqual([0, 30, 60, 90, 120, 150]);
  });

  test('HomeNotTold: the aggregator believes in charge Ben already used, and the grid gets half', () => {
    const r = told('energy/scenarios/ben-cooks.pulse', 'HomeNotTold');
    expect(violated(r)).toEqual(['SoldIsDelivered/Evening']);
    expect(charge(r, 'BenBattery')).toBe(0);
    expect(r.drifts.find((d) => d.entity === 'BenInFleet')).toMatchObject({ believed: 5, start: { time: 3420 } });
  });

  test('CooksDuringDelivery: two controllers on one battery', () => {
    expect(violated(told('energy/scenarios/ben-cooks.pulse', 'CooksDuringDelivery'))).toEqual(['OneAtATime/BenBattery', 'WithinItsPower/BenBattery']);
  });

  test('the horizon is an event, and a run is deterministic', () => {
    const [r, again] = [1, 2].map(() => told('energy/scenarios/ben-cooks.pulse', 'HomeNotTold'));
    expect(r.events.at(-1)).toMatchObject({ kind: 'end', time: r.until });
    expect(JSON.stringify(r.events)).toBe(JSON.stringify(again.events));
  });

  test('a variation can start from another state: its instance replaces the base\'s', () => {
    const r = runFile('energy/scenarios/ben-cooks.pulse', 'HomeNotTold', (text) => text.replace('scenario HomeNotTold extends EveningIsSold {', '$&\n    Battery BenBattery { capacity: 10; maxPower: 5; charge: 9; }'));
    expect(violated(r)).toEqual([]);
  });
});

describe('family doctor: one case, told by two national registers and an employer', () => {
  const ben = (patch?: (text: string) => string) => told('healthcare/scenarios/ben-is-ill-for-three-weeks.pulse', 'BenIsIllForThreeWeeks', patch);
  /** Leaves out every line that matches. */
  const without = (...lines: RegExp[]) => (text: string) => lines.reduce((rest, line) => {
    if (!line.test(rest)) return rest;
    return rest.split('\n').filter((l) => !line.test(l)).join('\n');
  }, text);
  const noIbuprofen = without(/BenBuysIbuprofen|AskForDrug\(Ben, Ibuprofen\)/);
  const endsOnDay18 = (text: string) => text.replace('CloseSickLeave(BenLeave, 21)', 'CloseSickLeave(BenLeave, 18)');

  test('two things go wrong, and nothing else', () => {
    expect(violated(ben()).sort()).toEqual(['NoBenefitForWorkedDays/BenBenefit', 'NoDangerousMix/BenBuysIbuprofen', 'NoDangerousMix/BenBuysWarfarin']);
  });

  test('it can go right: no ibuprofen, and the doctor hears of the last day', () => {
    const r = ben((text) => endsOnDay18(noIbuprofen(text)));
    expect(violated(r)).toEqual([]);
    const days = r.messages.filter((m) => ['PaySickDays', 'PayBenefit'].includes(m.type)).map((m) => m.payload.paidDays ?? m.payload.days);
    expect(days).toEqual([5, 10]);
  });

  test('extended only in the doctor\'s own software: the employer finds no sick leave for the third week', () => {
    expect(violated(ben((text) => endsOnDay18(without(/-> ExtendSickLeave\(/)(noIbuprofen(text)))))).toEqual(['AbsenceIsCovered/BenAbsence']);
  });

  test('the employer forgets the wage: the fund cannot pay', () => {
    expect(violated(ben((text) => endsOnDay18(without(/-> (AddWage|PayBenefit)\(/)(noIbuprofen(text)))))).toEqual(['BenefitIsPaid/BenBenefit']);
  });

  test('Ben keeps the place in the queue after the paid visit: nobody else can have it', () => {
    expect(violated(ben((text) => endsOnDay18(without(/-> CancelVisit\(/)(noIbuprofen(text)))))).toEqual(['NoPlaceIsWasted/InTheQueue']);
  });

  test('the referral goes to no specialist, and its answer waits until the doctor looks', () => {
    const r = ben();
    expect(r.messages.filter((m) => m.type === 'WriteReferral').map((m) => m.to)).toEqual(['HealthInformationSystem']);
    const answered = r.messages.find((m) => m.type === 'AnswerReferral')!.time;
    const ruledOut = r.messages.find((m) => m.type === 'RuleOut')!.time;
    expect([answered, ruledOut].map((t) => Math.floor(t / 86400) + 1)).toEqual([16, 21]);
  });

  test('a suspicion is confirmed or ruled out, and stays', () => {
    const end = ben().views.at(-1)!.state;
    expect(['BenAsthma', 'BenHeart'].map((x) => end.get(x)!.fields.status)).toEqual(['RuledOut', 'Confirmed']);
    expect(end.get('BenRecord')!.fields.address).toBe('benHome');
  });

  test('the record keeps the complaint apart from the diagnosis', () => {
    const r = ben();
    expect(r.views.at(-1)!.state.get('BenFirstVisit')!.fields).toMatchObject({ complaint: 'dizzy, short of breath, had asthma as a child', day: 1 });
    expect(r.messages.filter((m) => m.from === 'Ben' && 'illness' in m.payload)).toEqual([]);
  });

  test('something created on the last line of a story still comes into being', () => {
    const r = ben((text) => text.replace(/ *Ben -> AskForVisit\(\s*BenLastVisit[^]*-> PayBenefit.*\n/, ''));
    expect(r.views.at(-1)!.state.get('BenLastVisit')).toMatchObject({ kind: 'DoctorVisit' });
  });
});

describe('online shop sketch 3: stories of who tells whom', () => {
  // Scenario → the buyer's order at the end: its items in the warehouse, its payment, its own status.
  const expected: Record<string, Record<string, string>> = {
    'ann-buys': { AnnBuysThreeThings: 'Ann Sold Taken Shipped', ProductChanges: 'Ann Sold Held Accepted' },
    'ben-is-late': { LastLamp: 'Ben NotAvailable NotAsked Refused', MoreLampsArrive: 'BenNew Sold Held Accepted', PaysTooLate: 'Ben Expired Released Refused' },
    'cara-cancels': {
      OrderAccepted: 'Cara Sold Held Accepted', CancelsInTime: 'Cara PutBack Released Cancelled', ParcelOnTheWay: 'Cara Sold Taken Shipped',
      CancelsTooLate: 'Cara Sold GivenBack Refunded', ReturnsItBroken: 'Cara Sold Taken NotRefunded',
    },
    'dan-cannot-pay': { CardRefused: 'Dan Reserved Refused Placed', PaysWithAnotherCard: 'Dan Sold Taken Shipped', GivesUp: 'Dan Expired Refused Refused' },
    'shop-fails': {
      OrderAccepted: 'Ann Sold Held Accepted', LampIsMissing: 'Ann Missing Released Cancelled', ShipsLate: 'Ann Sold Taken Shipped',
      ParcelOnTheWay: 'Ann Sold Taken Shipped', ParcelIsLost: 'Ann Sold GivenBack Refunded', NobodyIsHome: 'Ann Sold GivenBack Refunded',
    },
  };
  const played = new Set<string>();
  const moving = new Set<string>();

  for (const [file, scenarios] of Object.entries(expected)) for (const [name, outcome] of Object.entries(scenarios)) {
    test(`${file} ${name}`, () => {
      const r = runFile(`shop/sketch3/scenarios/${file}.pulse`, name);
      const who = outcome.split(' ')[0];
      const end = r.views.at(-1)!.state;
      const status = (what: string) => end.get(`${who}${what}`)?.fields.status ?? 'NotAsked';
      expect([who, status('StockShare'), status('Payment'), status('Order')].join(' ')).toBe(outcome);
      expect(r.model.findings).toEqual([]);
      expect(knowledge(r)).toEqual([]);
      expect(r.transitions.filter((t) => t.problems.length)).toEqual([]);
      expect(violated(r)).toEqual([]);
      for (const message of r.messages) played.add(message.type);
      for (const l of r.model.lifecycles.values()) for (const t of l.transitions) if ('on' in t.cause) moving.add(t.cause.on);
    });
  }

  test('every message a status waits for is played by some scenario', () => {
    expect([...moving].filter((message) => !played.has(message))).toEqual([]);
  });
});
