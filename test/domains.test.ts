// The examples beyond the furniture line, told in stories: a battery that trades (a continuous quantity), a family
// doctor and an online shop. Each test pins the finding its scenario is there to show.
import { describe, expect, test } from 'vitest';
import type { Run } from '../src/core/runtime';
import { runModel as runFile, violated, without } from './helpers';

const knowledge = (r: Run) => r.knowledgeViolations.flatMap((v) => v.problems);

/** Runs a scenario that must be well told (nothing undefined, nothing said or read without knowing it); returns the run. */
const told = (file: string, scenario: string, patch?: (text: string) => string) => {
  const r = runFile(file, scenario, patch);
  expect(r.model.findings).toEqual([]);
  expect(knowledge(r)).toEqual([]);
  expect(r.transitions.filter((t) => t.problems.length)).toEqual([]);
  return r;
};

describe('battery trading: sun and battery behind one cable', () => {
  const file = 'energy/scenarios/summer-day-goes-wrong.pulse';
  const evening = (patch?: (text: string) => string) => told(file, 'SummerDayGoesWrong', patch);
  const h = (hour: number) => (24 + hour) * 3600;
  const at = (r: Run, thing: string) => r.views.at(-1)!.state.get(thing)!.fields;
  const periods = ['1700', '1715', '1730', '1745', '1800', '1815', '1830', '1845'];
  /** A field of every delivery, in order. */
  const each = (r: Run, field: string) => periods.map((p) => Math.round(Number(at(r, `D${p}`)[field]) * 100) / 100);
  const broken = (r: Run) => [...new Set(r.violations.map((v) => v.constraint))].sort();
  /** Not sold, the extra sun lets the battery give less. */
  const keepsExtraSun = (text: string) => without(/\(ExtraSun|WithExtraSun/)(text.replace(/ *Sale ExtraSun \{[^}]*\}\n/, ''));
  /** The trader offers the extra sun in every period, as if the cable had room. */
  const offers = (power: string) => (text: string) => text.replace('[0, 0, 0, 0, 1, 1, 1, 1]', power);
  const sellsTooMuch = offers('[1, 1, 1, 1, 1, 1, 1, 1]');
  const nothingBreaks = without(/-> breakPart\(|-> PowerIsLimited\(|-> ReserveUnavailable\(/);
  /** The balancer calls the last two quarters as well. */
  const calledToTheEnd = (text: string) => text.replace(/( *)story Day3Settlement/, `
    story LastCalls at 1d + 18h + 20min {
      Activation ThirdCall { start: 1d + 18h + 30min; power: 1; }
      GridBalancer -> CallReserve(ThirdCall) -> Dispatcher
      Schedule WithThirdCall;
      Dispatcher -> FollowSchedule(WithThirdCall) -> SiteController
      wait 15min;
      Activation FourthCall { start: 1d + 18h + 45min; power: 1; }
      GridBalancer -> CallReserve(FourthCall) -> Dispatcher
      Schedule WithFourthCall;
      Dispatcher -> FollowSchedule(WithFourthCall) -> SiteController
    }
$&`);
  const goesRight = (text: string) => calledToTheEnd(keepsExtraSun(nothingBreaks(text)));

  test('every delivery period is metered; sold past the cable, both called ones fall short', () => {
    expect(each(evening(), 'metered')).toEqual([1, 1, 1.25, 1.25, 1, 1, 1, 1]);
    expect(broken(evening())).toEqual(['PowerIsPromisedOnce']);
    const r = evening(sellsTooMuch);
    expect(each(r, 'promised')).toEqual([1.25, 1.25, 1.5, 1.5, 1, 1, 1, 1]);
    expect(each(r, 'metered')).toEqual([1.25, 1.25, 1.25, 1.25, 1, 1, 1, 1]);
    expect(broken(r)).toEqual(['OfferedSaleIsAvailable', 'PowerIsPromisedOnce', 'PromisedIsDelivered', 'RoomIsPromisedOnce']);
  });

  test('the room is sold twice at 15:00, hours before a call finds out', () => {
    const first = (name: string) => evening(sellsTooMuch).violations.find((v) => v.constraint === name)!;
    expect(first('RoomIsPromisedOnce')).toMatchObject({ key: 'P1700', start: { time: h(15) + 3 } });
    expect(first('PromisedIsDelivered')).toMatchObject({ key: 'D1730', start: { time: h(17.75) } });
  });

  test('the bill: sold energy that is missing, and reserve that was not there, called or not', () => {
    const r = evening(sellsTooMuch);
    const bill = Object.fromEntries(['reservePaid', 'penalty', 'imbalanceCost'].map((f) => [f, Math.round(Number(at(r, 'EveningBill')[f]))]));
    expect(bill).toEqual({ reservePaid: 19, penalty: 210, imbalanceCost: 155 });
    expect(each(r, 'reserveMissing')).toEqual([0, 0, 0.25, 0.25, 0, 0.25, 0.25, 0.25]);
    expect(Math.round(Number(at(r, 'ExtraSun').income))).toBe(270);
  });

  test('it can go right: the extra sun is kept, and every call is answered', () => {
    const r = evening(goesRight);
    expect(violated(r)).toEqual([]);
    expect(each(r, 'metered')).toEqual([1, 1, 1.25, 1.25, 0.75, 0.75, 1, 1]);
  });

  test('a cloud within a delivery period: the battery makes up for it, and without the controller it does not', () => {
    expect(each(evening(goesRight), 'metered')[0]).toBe(1);
    // The panels do not say that a cloud is there, so the controller goes on as before.
    const r = evening((text) => goesRight(text).replace(/(story ACloudPasses.*\n *Panels -> shine\(2\)\n).*\n.*\n/, '$1'));
    expect(violated(r)).toEqual(['PromisedIsDelivered/D1700']);
  });

  test('the dispatcher works out the charge it expects, and corrects it with every reading', () => {
    const r = evening(goesRight);
    const left = (time: number) => Math.round((r.views.filter((v) => v.time <= time).at(-1)!.state.get('KnownBigBattery')!.fields.chargeLeft as number[]).at(-1)! * 10) / 10;
    expect(left(h(-9))).toBe(0); // 15:00 the day before: 1 in the battery, 5 to come, 6 promised
    expect(left(h(15.5))).toBe(2); // a better forecast: the sun gives 2 MWh more
    expect(left(h(19))).toBe(2.9); // the extra sun, four periods nobody called, less a little for the cloud
  });

  describe('an offer is checked against what is available, when it is made', () => {
    const complaints = (patch: (text: string) => string) => violated(evening(patch)).filter((v) => v.startsWith('Offered'));
    const reserve = (power: number) => (text: string) => text.replace('Reserve Evening { power: 1;', `Reserve Evening { power: ${power};`);
    const auction = (power: string) => (text: string) => text.replace('[4, 4, 4, 4, 3, 3, 3, 3]; }', `${power}; }`);

    test('what the dispatcher says is left', () => {
      const r = evening();
      expect(at(r, 'FirstLook')).toMatchObject({ power: [5, 5, 5, 5, 4, 4, 4, 4], energy: 9 });
      expect(at(r, 'AfterReserve')).toMatchObject({ power: [4, 4, 4, 4, 3, 3, 3, 3], energy: 7 });
      expect(at(r, 'WithMoreSun').power).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
      expect(complaints(String)).toEqual([]);
    });
    test('a sale past the cable is caught at the offer, before it is made', () => {
      expect(complaints(sellsTooMuch)).toEqual(['OfferedSaleIsAvailable/ExtraSun']);
      expect(evening(sellsTooMuch).violations[0].start.time).toBe(h(15) + 2);
    });
    test('one MW more in one period is too much', () => {
      expect(complaints(auction('[4, 4, 4, 4, 3, 3, 3, 4]'))).toContain('OfferedSaleIsAvailable/AuctionSale');
    });
    test('power enough, but not the energy: a battery with less in it', () => {
      const little = (text: string) => text.replace('BigBattery { capacity: 6; charge: 1;', 'BigBattery { capacity: 6; charge: 0;');
      expect(complaints(little)).toEqual(['OfferedSaleIsAvailable/AuctionSale']);
      expect(complaints((text) => auction('[3, 3, 3, 3, 3, 3, 3, 3]')(little(text)))).toEqual([]);
    });
    test('reserve: at most what every period can give', () => {
      expect(complaints(reserve(5))).toContain('OfferedReserveIsAvailable/Evening');
      expect(complaints(reserve(4))).not.toContain('OfferedReserveIsAvailable/Evening');
    });
  });

  test('a value given in a story is read by whoever works it out, and needs knowing like any other', () => {
    const outside = (patch: (text: string) => string) => runFile(file, undefined, patch).knowledgeViolations.map((v) => `${v.module}: ${v.problems.join('; ')}`);
    const noLookup = (text: string) => offers('WithMoreSun.power')(text).replace('reads: Availability, Reserve;', 'reads: Reserve;');
    expect([...evening().usage.used.get('Trader')!.get('Availability')!]).toEqual(['Availability.power', 'Availability.energy']);
    // Told in a message, it need not be looked up; neither told nor looked up, it is a leak.
    expect(outside(noLookup)).toEqual([]);
    expect(outside((text) => without(/ParkIsAvailable\(WithMoreSun/)(noLookup(text)))).toEqual(['Trader: reads WithMoreSun.power = [0, 0, 0, 0, 1, 1, 1, 1], outside its knowledge']);
    expect(outside(without(/-> PricesPublished\(/))).toEqual([expect.stringContaining('BillingOffice: reads AuctionSale.price')]);
  });

  test('what is available can be old: a part breaks while the trader is selling', () => {
    const r = evening((text) => nothingBreaks(text).replace(/( *)story Day2EveningSun/, `
    story APartBreaksEarly at 1d + 15h + 1s {
      BigBattery -> breakPart(2)
      SiteController -> PowerIsLimited(BigBattery, BigBattery.canGive) -> Dispatcher
      Availability TooLate;
      Dispatcher -> ParkIsAvailable(TooLate) -> Trader
    }
$&`));
    // Without the sale the sun and what is left of the battery would do.
    expect(violated(r)).toContain('PowerIsPromisedOnce/P1800');
  });

  test('less noon sun than planned: the next reading says what is sold twice, hours before the evening', () => {
    const r = evening((text) => goesRight(text).replace('wait 2h;', 'wait 1h;'));
    const short = r.violations.filter((v) => v.constraint === 'ChargeIsPromisedOnce');
    expect(short.at(0)!.start.time).toBeLessThan(h(14));
    expect(short.map((v) => v.key)).toContain('P1845');
  });

  test('a part breaks: the balancer is warned at once and calls nobody here, so nothing is missing', () => {
    const r = evening();
    expect(broken(r)).toEqual(['PowerIsPromisedOnce']);
    expect(r.drifts.filter((d) => d.entity === 'KnownBigBattery')).toMatchObject([{ believed: 3, start: { time: h(18) + 600 }, end: { time: h(18) + 601 } }]);
  });

  test('a part breaks and nobody says so: the balancer calls, and the last two periods fall short', () => {
    const r = evening((text) => calledToTheEnd(without(/-> PowerIsLimited\(|-> ReserveUnavailable\(/)(text)));
    expect(violated(r).filter((v) => v.startsWith('PromisedIsDelivered'))).toEqual(['PromisedIsDelivered/D1830', 'PromisedIsDelivered/D1845']);
  });

  test('the balancer may call all that was offered, whether it can be delivered or not, but no more', () => {
    const calls = (power: number) => (text: string) => text.replace('FirstCall { start: 1d + 17h + 30min; power: 1; }', `FirstCall { start: 1d + 17h + 30min; power: ${power}; }`);
    expect(broken(evening(calls(2)))).toContain('CalledIsOffered');
    const r = evening(sellsTooMuch);
    expect(violated(r)).toContain('PromisedIsDelivered/D1730');
    expect(broken(r)).not.toContain('CalledIsOffered');
  });

  test('a call of reserve changes the schedule, and the site follows the last one', () => {
    const r = evening(goesRight);
    expect(at(r, 'FirstSchedule').power).toEqual([4, 4, 4, 4, 3, 3, 3, 3]);
    expect(at(r, 'WithFourthCall').power).toEqual([4, 4, 5, 5, 3, 3, 4, 4]);
  });

  test('a delivery that nobody metered yet is not missing', () => {
    const before = evening().views.filter((v) => v.time < h(17)).at(-1)!.state.get('D1700')!.fields;
    expect(before).toMatchObject({ promised: 1, metered: null, missing: 0 });
  });

  test('a story that repeats, until it stops', () => {
    const r = evening();
    const times = (type: string) => r.messages.filter((m) => m.type === type).map((m) => m.time / 3600 - 24);
    expect(times('MeterReading')).toEqual([17.25, 17.5, 17.75, 18, 18.25, 18.5, 18.75, 19]);
    expect(times('ChargeReading').filter((t) => t > 0 && t < 17)).toEqual([11.5, 12.5, 13.5, 14.5, 15.5, 16.5]);
  });

  test('the horizon is an event, and a run is deterministic', () => {
    const [r, again] = [1, 2].map(() => evening());
    expect(r.events.at(-1)).toMatchObject({ kind: 'end', time: r.until });
    expect(JSON.stringify(r.events)).toBe(JSON.stringify(again.events));
  });

  test('a variation can start from another state: its instance replaces the base\'s', () => {
    const r = runFile(file, 'StartsAlmostFull', (text) => (text.includes('scenarios for') ? text.replace(/\}\s*$/, `
  scenario StartsAlmostFull extends SummerDayGoesWrong {
    Battery BigBattery { capacity: 6; charge: 3.5; canGive: 3; }
  }
}`) : text));
    // Full after an hour, an hour before it was told to stop.
    expect(r.model.findings).toEqual([]);
    expect(r.views.find((v) => v.state.get('BigBattery')!.fields.charge === 6)!.time).toBe(h(12) + 1);
  });
});

describe('family doctor: one case, told by two national registers and an employer', () => {
  const ben = (patch?: (text: string) => string) => told('healthcare/scenarios/ben-is-ill-for-three-weeks.pulse', 'BenIsIllForThreeWeeks', patch);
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
      for (const l of r.model.lifecycles.values()) for (const t of l.transitions) moving.add(t.on);
    });
  }

  test('every message a status waits for is played by some scenario', () => {
    expect([...moving].filter((message) => !played.has(message))).toEqual([]);
  });
});
