// The examples beyond the furniture line, told in stories: a battery that trades (a continuous quantity), a family
// doctor and an online shop. Each test pins the finding its scenario is there to show.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate, type Run } from '../src/core/runtime';
import { show } from '../src/core/values';
import { base, runModel as runFile, unsent, violated, without } from './helpers';

/**
 * What the rules of copies and ids found in a model that was made before them (a thing is its maker's, nobody reads
 * what is another's live, nobody names what it was not told about), kept for its redesign: pinned in a test of its own.
 */
const redesign = (problem: string) => /, which is \w+'s: it is sent a copy, or asks$|, which is the world: a device tells it$|, which is \w+'s: only \w+ changes it|, which nobody told \w+ about$/.test(problem);
const knowledge = (r: Run) => r.knowledgeViolations.flatMap((v) => v.problems).filter((p) => !redesign(p));
const staticProblems = (r: Run) => r.model.problems.filter((f) => !redesign(f.detail));
/** Everything the rules of copies and ids find, by who: `Module: problem`. */
const notOwn = (r: Run) => [...new Set([...r.model.problems.map((f) => `${f.subject}: ${f.detail}`), ...r.knowledgeViolations.flatMap((v) => v.problems.map((p) => `${v.module}: ${p}`))].filter((p) => redesign(p.slice(p.indexOf(': ') + 2))))];

/** Runs a scenario that must be well told (nothing undefined, nothing said or read without knowing it); returns the run. */
const told = (file: string, scenario: string, patch?: (text: string) => string) => {
  const r = runFile(file, scenario, patch);
  expect(staticProblems(r)).toEqual([]);
  expect(knowledge(r)).toEqual([]);
  // The battery fills up with the sun by itself (its own test below).
  expect(r.transitions.filter((t) => t.problems.length && t.lifecycle !== 'Battery.mode')).toEqual([]);
  return r;
};

describe('battery trading: sun and battery behind one cable', () => {
  const file = 'energy/scenarios/summer-day-goes-wrong.pulse';
  const evening = (patch?: (text: string) => string) => told(file, 'SummerDayGoesWrong', patch);
  const h = (hour: number) => (24 + hour) * 3600;
  const at = (r: Run, thing: string) => base(r.views.at(-1)!.state.get(thing)!.fields);
  const periods = ['17:00', '17:15', '17:30', '17:45', '18:00', '18:15', '18:30', '18:45'];
  /** In base units: MW and seconds. */
  const MWh = 3600;
  /** An energy of every delivery in MWh, in order. */
  const each = (r: Run, field: string) => periods.map((p) => Math.round(Number(at(r, `Delivery[1d + ${p}]`)[field]) / MWh * 100) / 100);
  const broken = (r: Run) => [...new Set(r.violations.map((v) => v.constraint))].sort();
  /** Not sold, the extra sun lets the battery give less. */
  const keepsExtraSun = (text: string) => text.replace(/ *Trader -> OfferSale\(ExtraSun\)[^]*?\n(?= {4}\}\n)/, '');
  /** The trader offers the extra sun in every period, as if the cable had room. */
  const offers = (power: string) => (text: string) => text.replace('[0, 0, 0, 0, 1, 1, 1, 1]', power);
  const sellsTooMuch = offers('[1, 1, 1, 1, 1, 1, 1, 1]');
  const nothingBreaks = (text: string) => text.replace(/ *story APartBreaks [^]*?\n {4}\}\n/, '');
  const nobodySaysSo = (text: string) => text.replace(/(-> PartBreaks\(2\) -> BigBattery\n)[^]*?\n(?= {4}\}\n)/, '$1');
  /** The balancer calls the last two quarters as well. */
  const calledToTheEnd = (text: string) => text.replace(/( *)story Day3Settlement/, `
    story LastCalls at 1d + 18h + 20min {
      new Activation ThirdCall by GridBalancer { quarter: 1d + 18:30; power: 1; }
      GridBalancer -> CallReserve(ThirdCall) -> Dispatcher
      change EveningPlan by Dispatcher { calls: self.calls + [ThirdCall]; }
      new Schedule WithThirdCall by Dispatcher { start: EveningPlan.evening.start; power: EveningPlan.output; }
      Dispatcher -> FollowSchedule(WithThirdCall) -> SiteController
      change ParkCable by SiteController from FollowSchedule { schedule; }
      wait 15min;
      new Activation FourthCall by GridBalancer { quarter: 1d + 18:45; power: 1; }
      GridBalancer -> CallReserve(FourthCall) -> Dispatcher
      change EveningPlan by Dispatcher { calls: self.calls + [FourthCall]; }
      new Schedule WithFourthCall by Dispatcher { start: EveningPlan.evening.start; power: EveningPlan.output; }
      Dispatcher -> FollowSchedule(WithFourthCall) -> SiteController
      change ParkCable by SiteController from FollowSchedule { schedule; }
    }
$&`);
  const goesRight = (text: string) => calledToTheEnd(keepsExtraSun(nothingBreaks(text)));

  test('the battery fills up with the sun by itself, and the dispatcher hears of it only by its readings', () => {
    const full = evening().transitions.filter((t) => t.problems.length);
    expect(full.map((t) => [t.entity, t.from, t.to, Math.round(t.time) - h(13)])).toEqual([['BigBattery', 'Running', 'Full', 1]]);
  });

  test('every delivery period is metered; sold past the cable, both called ones fall short', () => {
    expect(each(evening(), 'metered')).toEqual([1, 1, 1.25, 1.25, 1, 1, 1, 1]);
    expect(broken(evening())).toEqual([]);
    const r = evening(sellsTooMuch);
    expect(each(r, 'promised')).toEqual([1.25, 1.25, 1.5, 1.5, 1, 1, 1, 1]);
    expect(each(r, 'metered')).toEqual([1.25, 1.25, 1.25, 1.25, 1, 1, 1, 1]);
    expect(broken(r)).toEqual(['OfferedSaleIsAvailable', 'PromisedIsDelivered', 'RoomIsPromisedOnce']);
  });

  test('the room is sold twice at 15:00, hours before a call finds out', () => {
    const first = (name: string) => evening(sellsTooMuch).violations.find((v) => v.constraint === name)!;
    expect(first('RoomIsPromisedOnce')).toMatchObject({ key: 'Delivery[1d + 17:00]', start: { time: h(15) + 5 } });
    // A second after the reading: the balancer writes it down as a line of its own.
    expect(first('PromisedIsDelivered')).toMatchObject({ key: 'Delivery[1d + 17:30]', start: { time: h(17.75) + 1 } });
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
    const r = evening((text) => goesRight(text).replace(/(story ACloudPasses.*\n *change Weather \{ sun: 2; \}\n).*\n.*\n/, '$1'));
    expect(violated(r)).toEqual(['PromisedIsDelivered/Delivery[1d + 17:00]']);
  });

  test('the dispatcher works out the charge it expects, and corrects it with every reading', () => {
    const r = evening(goesRight);
    const left = (time: number) => Math.round((base(r.views.filter((v) => v.time <= time).at(-1)!.state.get('EveningPlan')!.fields.chargeLeft) as number[]).at(-1)! / MWh * 10) / 10;
    expect(left(h(-9))).toBe(0); // 15:00 the day before: 1 in the battery, 5 to come, 6 promised
    expect(left(h(15.5))).toBe(2); // a better forecast: the sun gives 2 MWh more
    expect(left(h(19))).toBe(2.9); // the extra sun, four periods nobody called, less a little for the cloud
  });

  describe('an offer is checked against what is available, when it is made', () => {
    const complaints = (patch: (text: string) => string) => violated(evening(patch)).filter((v) => v.startsWith('Offered'));
    const reserve = (power: number) => (text: string) => text.replace(/(ReserveOffer Evening by Trader from FirstLook \{\s*power: )1;/, `$1${power};`);
    const auction = (power: string) => (text: string) => text.replace('[4, 4, 4, 4, 3, 3, 3, 3];', `${power};`);

    test('what the dispatcher says is left', () => {
      const r = evening();
      expect(at(r, 'FirstLook')).toMatchObject({ power: [5, 5, 5, 5, 4, 4, 4, 4], energy: 9 * MWh });
      expect(at(r, 'AfterReserve')).toMatchObject({ power: [4, 4, 4, 4, 3, 3, 3, 3], energy: 7 * MWh });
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
      const little = (text: string) => text.replace('ramp: 3; charge: 1;', 'ramp: 3; charge: 0;');
      expect(complaints(little)).toEqual(['OfferedSaleIsAvailable/AuctionSale']);
      expect(complaints((text) => auction('[3, 3, 3, 3, 3, 3, 3, 3]')(little(text)))).toEqual([]);
    });
    test('reserve: at most what every period can give', () => {
      expect(complaints(reserve(5))).toContain('OfferedReserveIsAvailable/Evening');
      expect(complaints(reserve(4))).not.toContain('OfferedReserveIsAvailable/Evening');
    });
  });

  test('a thing is made out of others: whoever makes it knows them, and looks at what is in them', () => {
    const odd = (patch: (text: string) => string) => { const r = runFile(file, undefined, patch); return [...staticProblems(r).map((f) => f.detail), ...knowledge(r)]; };
    const sale = (from: string) => (text: string) => text.replace('AuctionSale by Trader from AfterReserve', `AuctionSale by Trader from ${from}`);
    expect(odd(String)).toEqual([]);
    expect(odd(sale('AfterReserve, Evening'))).toEqual([]); // several
    expect(odd(sale('AfterReserve, DayBefore'))).toEqual([expect.stringMatching(/^must know Sun: makes Sale from Forecast/)]);
    // Nobody sent the trader the forecast: it reads the forecaster's.
    expect(notOwn(runFile(file, undefined, sale('AfterReserve, DayBefore')))).toContain('Trader: reads DayBefore.power = [2, 2, 2, 2, 1, 1, 1, 1] MW, which is Forecaster\'s: it is sent a copy, or asks');
    expect(odd(sale('WithMoreSun'))).toContain('makes AuctionSale from WithMoreSun, which is not there yet');
    expect(odd(sale('Nothing'))).toContain('AuctionSale is made from Nothing, which is not a message or a thing');
    expect(runFile(file, undefined, sale('AfterReserve, Evening')).events.find((e) => e.born?.name === 'AuctionSale')!.label).toMatch(/ from AfterReserve, Evening$/);
  }, 20_000);

  test('what is another\'s is read only in the copy that was sent: the trader offers what the dispatcher says is available', () => {
    const trader = (patch: (text: string) => string) => runFile(file, undefined, patch).knowledgeViolations.filter((v) => v.module === 'Trader' && v.kind === 'reads').flatMap((v) => v.problems);
    const offersWhatIsLeft = offers('WithMoreSun.power');
    expect([...evening().usage.used.get('Trader')!.get('Availability')!]).toEqual(['Availability.power', 'Availability.energy']);
    // Sent in a message, it is a copy of its own; not sent, it is the dispatcher's.
    expect(trader(offersWhatIsLeft)).toEqual([]);
    expect(trader((text) => without(/ParkIsAvailable\(WithMoreSun/)(offersWhatIsLeft(text)))).toEqual(['power', 'energy'].map((f) => expect.stringMatching(new RegExp(`^reads WithMoreSun.${f} = .*, which is Dispatcher's: it is sent a copy, or asks$`))));
  });

  test('nobody reads or changes what is not its own', () => {
    expect(notOwn(evening())).toEqual([]);
    expect(evening().staleCopies).toEqual([]);
  });

  test('what is available can be old: a part breaks while the trader is selling', () => {
    const r = evening((text) => nothingBreaks(text).replace(/( *)story Day2EveningSun/, `
    story APartBreaksEarly at 1d + 15h + 1s {
      Wear -> PartBreaks(2) -> BigBattery
      BigBattery -> PowerIsLimited(BigBattery, BigBattery.canGive) -> Dispatcher
      change EveningPlan by Dispatcher from PowerIsLimited { canGive; }
      new Availability TooLate by Dispatcher { power: EveningPlan.available; energy: last(EveningPlan.chargeLeft); }
      Dispatcher -> ParkIsAvailable(TooLate) -> Trader
    }
$&`));
    // Without the sale the sun and what is left of the battery would do.
    expect(violated(r)).toContain('PowerIsPromisedOnce/Delivery[1d + 18:00]');
  });

  test('less noon sun than planned: the next reading says what is sold twice, hours before the evening', () => {
    const r = evening((text) => goesRight(text).replace('wait 2h;', 'wait 1h;'));
    const short = r.violations.filter((v) => v.constraint === 'ChargeIsPromisedOnce');
    expect(short.at(0)!.start.time).toBeLessThan(h(14));
    expect(short.map((v) => v.key)).toContain('Delivery[1d + 18:45]');
  });

  test('a part breaks: the balancer is warned at once and calls nobody here, so nothing is missing', () => {
    const r = evening();
    expect(broken(r)).toEqual([]);
    expect(base(r.drifts.filter((d) => d.entity === 'EveningPlan'))).toMatchObject([{ believed: 3, start: { time: h(18) + 600 }, end: { time: h(18) + 602 } }]);
  });

  test('a part breaks and nobody says so: the balancer calls, and the last two periods fall short', () => {
    const r = evening((text) => calledToTheEnd(nobodySaysSo(text)));
    // Said within a minute it is no problem; here it is one a minute after the break, before anything is missing.
    expect(r.violations.find((v) => v.constraint === 'PowerIsPromisedOnce')!.start.time).toBeGreaterThan(h(18) + 660);
    expect(violated(r).filter((v) => v.startsWith('PromisedIsDelivered'))).toEqual(['PromisedIsDelivered/Delivery[1d + 18:30]', 'PromisedIsDelivered/Delivery[1d + 18:45]']);
  });

  test('the balancer may call all that was offered, whether it can be delivered or not, but no more', () => {
    const calls = (power: number) => (text: string) => text.replace('FirstCall by GridBalancer { quarter: 1d + 17:30; power: 1; }', `FirstCall by GridBalancer { quarter: 1d + 17:30; power: ${power}; }`);
    expect(broken(evening(calls(2)))).toContain('CalledIsOffered');
    const r = evening(sellsTooMuch);
    expect(violated(r)).toContain('PromisedIsDelivered/Delivery[1d + 17:30]');
    expect(broken(r)).not.toContain('CalledIsOffered');
  });

  test('a call of reserve changes the schedule, and the site follows the last one', () => {
    const r = evening(goesRight);
    expect(at(r, 'FirstSchedule').power).toEqual([4, 4, 4, 4, 3, 3, 3, 3]);
    expect(at(r, 'WithFourthCall').power).toEqual([4, 4, 5, 5, 3, 3, 4, 4]);
  });

  test('a delivery that nobody metered yet is not missing', () => {
    const before = base(evening().views.filter((v) => v.time < h(17)).at(-1)!.state.get('Delivery[1d + 17:00]')!.fields);
    expect(before).toMatchObject({ promised: MWh, metered: null, missing: 0 });
  });

  test('a story that repeats, until it stops', () => {
    const r = evening();
    const times = (type: string) => r.messages.filter((m) => m.type === type).map((m) => m.time / 3600 - 24);
    // The count at the start of each quarter, and at its end.
    expect(times('MeterReading')).toEqual([17, 17.25, 17.5, 17.75, 18, 18.25, 18.5, 18.75, 19]);
    expect(times('ChargeReading').filter((t) => t > 0 && t < 17)).toEqual([11.5, 12.5, 13.5, 14.5, 15.5, 16.5]);
  });

  test('the horizon is an event, and a run is deterministic', () => {
    const [r, again] = [1, 2].map(() => evening());
    expect(r.events.at(-1)).toMatchObject({ kind: 'end', time: r.until });
    expect(JSON.stringify(r.events)).toBe(JSON.stringify(again.events));
  });

  test('a variation can start from another state, and says only what is different', () => {
    const r = runFile(file, 'StartsAlmostFull', (text) => (text.includes('scenarios for') ? text.replace(/\}\s*$/, `
  scenario StartsAlmostFull extends SummerDayGoesWrong {
    start { change BigBattery { charge: 3.5; } }
  }
}`) : text));
    // Full after an hour, an hour before it was told to stop; its power comes up to 2.5 MW in 5/6 of a second.
    expect(staticProblems(r)).toEqual([]);
    const full = r.events.find((e) => e.label.endsWith('BigBattery is Full'))!;
    expect(full.time).toBeCloseTo(h(12) + 1 + 5 / 12, 3);
  });
});

describe('family doctor: one case, told by two national registers and an employer', () => {
  const ben = (patch?: (text: string) => string) => told('healthcare/scenarios/ben-is-ill-for-three-weeks.pulse', 'BenIsIllForThreeWeeks', patch);

  /** The family doctor does not heed the warning, and Ben goes to the pharmacy with the prescription. */
  const warningIgnored = (text: string) => unsent('WithdrawPrescription')(text).replace('TakeThis(Paracetamol)', 'TakeThis(Meloxicam)').replace('AskForDrug(Ben, Paracetamol)', 'AskForDrug(Ben, Meloxicam)').replace('prescription: none;', 'prescription: BenMeloxicam;');

  test('nothing goes wrong: the employer pays five days, and the fund from the ninth until Ben works again', () => {
    const r = ben();
    expect(violated(r)).toEqual([]);
    expect(r.messages.filter((m) => ['PaySickDays', 'PayBenefit'].includes(m.type)).map((m) => m.payload.paidDays)).toEqual([5, 10]);
  });

  test('the dangerous painkiller is stopped by the warning alone: not heeded, the pharmacy sells it', () => {
    expect(violated(ben(warningIgnored)).sort()).toEqual(['NoDangerousMix/BenBuysParacetamol', 'NoDangerousMix/BenBuysWarfarin']);
  });

  test('no valid prescription, no sale', () => {
    const r = ben((text) => text.replace('AskForDrug(Ben, Paracetamol)', 'AskForDrug(Ben, Meloxicam)'));
    expect(violated(r)).toContain('SoldOnPrescription/BenBuysParacetamol');
    // One prescription, two sales.
    const twice = ben((text) => text.replace('AskForDrug(Ben, Paracetamol)', 'AskForDrug(Ben, Warfarin)').replace('prescription: none;', 'prescription: BenWarfarin;'));
    expect(violated(twice).sort()).toEqual(['SoldOnPrescription/BenBuysParacetamol', 'SoldOnPrescription/BenBuysWarfarin']);
  });

  test('extended only in the doctor\'s own software: the employer finds no sick leave for the third week', () => {
    expect(violated(ben(unsent('ExtendSickLeave')))).toEqual(['AbsenceIsCovered/BenAbsence']);
  });

  test('the employer forgets the wage: the fund cannot pay', () => {
    expect(violated(ben(unsent('AddEmployerData', 'PayBenefit')))).toEqual(['BenefitIsPaid/BenLeave']);
  });

  test('Ben keeps the place in the queue after the paid visit: nobody else can have it', () => {
    expect(violated(ben(unsent('CancelVisit')))).toEqual(['NoPlaceIsWasted/InTheQueue']);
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
    expect(end.get('BenRecord')!.fields.address).toBe("Ben's home");
  });

  test('the record keeps the complaint apart from the diagnosis', () => {
    const r = ben();
    expect(r.views.at(-1)!.state.get('BenFirstVisit')!.fields).toMatchObject({ complaint: 'dizzy, short of breath, had asthma as a child', day: 1 });
    expect(r.messages.filter((m) => m.from === 'Ben' && 'illness' in m.payload)).toEqual([]);
  });

  test('the employer does not say in the form that Ben worked from day 19: the fund pays three days too many', () => {
    const r = ben((text) => text.replace('AddEmployerData(BenLeave, 1800, 19)', 'AddEmployerData(BenLeave, 1800, none)'));
    expect(violated(r)).toEqual(['NoBenefitForWorkedDays/BenBenefit']);
    expect(r.messages.find((m) => m.type === 'PayBenefit')!.payload.paidDays).toBe(13);
  });

  test('nobody reads, changes or names what it was not told about: a register answers when asked', () => {
    expect(notOwn(ben())).toEqual([]);
    expect(ben().staleCopies).toEqual([]);
    // Not asked, the family doctor has no answer to read.
    expect(notOwn(ben(without(/ShowReferral\(BenReferral\) -> FamilyDoctor/)))).toContainEqual(expect.stringMatching(/^FamilyDoctor: reads BenReferral.answer = .*HealthInformationSystem's/));
  });

  test('something created on the last line of a story still comes into being', () => {
    const r = ben((text) => text.replace(/( *new DoctorVisit BenLastVisit[^}]*\}\n)[^]*?(\n    \}\n  \}\n\}\s*)$/, '$1$2'));
    expect(r.views.at(-1)!.state.get('BenLastVisit')).toMatchObject({ kind: 'DoctorVisit' });
  });
});

describe('online shop', () => {
  const play = (file: string, found: string[] = []) => {
    const r = runFile(`shop/scenarios/${file}.pulse`);
    expect(r.model.problems.map((f) => f.kind)).toEqual(found);
    expect(knowledge(r)).toEqual([]);
    expect(r.staleCopies).toEqual([]);
    expect(r.transitions.filter((t) => t.problems.length)).toEqual([]);
    expect(violated(r)).toEqual([]);
    const end = r.views.at(-1)!.state;
    return { r, end, status: (...things: string[]) => things.map((thing) => end.get(thing)!.fields.status).join(' ') };
  };
  const ann = (patch: (text: string) => string) => runFile('shop/scenarios/ann-buys.pulse', undefined, patch);
  const problems = (r: Run) => [...r.model.problems.map((f) => `${f.subject}: ${f.detail}`), ...r.knowledgeViolations.map((v) => `${v.module}: ${v.problems.join('; ')}`)];
  const lampCosts = (price: number) => `      Mia -> ChangeProduct(Lamp, ${price} EUR, "a desk lamp") -> Catalog\n      change Lamp by Catalog from ChangeProduct { price; description; }\n`;

  test('Ann buys a lamp and a chair, and everything goes right', () => {
    const { status } = play('ann-buys');
    expect(status('AnnPacking', 'AnnPayment', 'AnnOrder', 'AnnParcel')).toBe('HandedOver Taken Accepted Delivered');
  });

  test('Ann sends everything back and gets the money', () => {
    const { r, status } = play('returns');
    expect(status('AnnPayment', 'AnnOrder', 'AnnParcel', 'AnnReturn')).toBe('GivenBack Accepted CameBack Refunded');
    expect(r.messages[0].type).toBe('ReturnItem'); // it starts at the return
    expect(r.messages.find((m) => m.type === 'ReturnMoney')!.payload.payment).toEqual({ ref: 'AnnPayment' });
    expect(show(r.views.at(-1)!.state.get('AnnPayment')!.fields.total)).toBe('180 EUR');
  });

  test('a parcel that comes back without the lamp is refused, and the money stays', () => {
    const { r, status } = play('returns');
    expect(status('DanPayment', 'DanParcel', 'DanReturn')).toBe('Taken CameBack Refused');
    expect(violated(r)).toEqual([]);
  });

  test('money that goes back before the items are checked is found by a constraint', () => {
    const r = runFile('shop/scenarios/returns.pulse', undefined, (s: string) =>
      s.replace(/ +change AnnPacking .*\n +Warehouse -> ItemsChecked\(AnnPacking.*\n/, ''));
    expect(violated(r)).toEqual(['RefundedIsChecked/AnnOrder']);
  });

  test('a refund that the provider never confirms is found by a constraint', () => {
    const r = runFile('shop/scenarios/returns.pulse', undefined, (s: string) => s.replace(/ +PaymentProvider -> MoneyReturned.*\n/, ''));
    expect(violated(r)).toEqual(['NoItemsNoMoney/AnnOrder']);
  });

  test('a packing is handed over when it has left, not when somebody asks for it; its delivery is the parcel\'s', () => {
    const waits = ann((s) => s.replace('      Warehouse -> ItemsHandedOver(AnnPacking) -> OrderDesk\n', ''));
    expect(waits.views.at(-1)!.state.get('AnnPacking')!.fields.status).toBe('Packed');
  });

  test('the warehouse works for any shop: it is told nothing of orders, and no part of its knowledge speaks of them', () => {
    const { r } = play('ann-buys');
    expect(JSON.stringify(r.messages.filter((m) => [m.from, m.to].includes('Warehouse')))).not.toContain('AnnOrder');
    expect(r.model.modules.get('Warehouse')!.knows.join()).not.toContain('Order');
    for (const name of ['Warehousing', 'Delivery', 'Paying', 'CardPayment']) expect(r.model.domains.get(name)!.knows.join(), name).not.toContain('Order');
  });

  test('an order is taken back only within the return period, which starts when they arrive', () => {
    const { end } = play('ann-buys');
    expect(base(end.get('AnnReturnPeriod')!.fields.end)).toBe((1 + 14 + 14 / 24) * 86400 + 14);
    const late = runFile('shop/scenarios/returns.pulse', undefined, (s: string) => s.replace('end: 13d;', 'end: 1h;'));
    expect(violated(late)).toEqual(['ReturnedInTime/AnnReturn']);
  });

  test('the last lamp: held for Ben, who does not pay in time, sold out for Cara, and hers when his time is up', () => {
    const { end, status } = play('last-lamp');
    expect(status('BenPacking', 'BenPayment', 'BenOrder')).toBe('Expired Refused Refused');
    expect(status('CaraOrder')).toBe('Refused');
    expect(status('CaraNewPacking', 'CaraNewPayment', 'CaraNewOrder')).toBe('Confirmed Held Accepted');
    expect(end.get('LampStock')!.fields.left).toBe(0);
  });

  test('a refused card and a second one are one payment, and the order is told of it when the money is there', () => {
    const { r, status } = play('second-card');
    expect(status('BenPacking', 'BenPayment', 'BenOrder')).toBe('Confirmed Held Accepted');
    expect(r.transitions.filter((t) => t.entity === 'BenPayment').map((t) => t.to)).toEqual(['Refused', 'Asked', 'Held']);
    expect(r.messages.filter((m) => m.to === 'Checkout' && m.type.startsWith('Payment')).map((m) => m.type)).toEqual(['PaymentSecured']);
  });

  test('a card that is accepted too late, and a deadline later than the items are held, are found by constraints', () => {
    const late = runFile('shop/scenarios/last-lamp.pulse', undefined, (s: string) => s.replace('HoldRefused(BenPayment, "too late") -> Payments\n      Payments -> PaymentFailed(BenPayment, HoldRefused.reason) -> Ben', 'MoneyHeld(BenPayment) -> Payments'));
    expect(violated(late)).toEqual(['HeldInTime/BenPayment']);
    const longer = runFile('shop/scenarios/second-card.pulse', undefined, (s: string) => s.replace('ItemsHeld.until)', 'ItemsHeld.until + 1h)'));
    expect(violated(longer)).toEqual(['PaidWhileItemsAreHeld/BenOrder']);
  });

  test('only Payments knows how cards work, and it is told nothing of orders', () => {
    const { r } = play('second-card');
    expect([...r.model.modules.values()].filter((m) => m.knows.includes('CardPayment')).map((m) => m.name)).toEqual(['Payments', 'PaymentProvider']);
    expect(JSON.stringify(r.messages.filter((m) => [m.from, m.to].includes('Payments')))).not.toContain('BenOrder');
  });

  test('items are held as long as the shop says: not longer, not shorter', () => {
    const lamp = (patch: (s: string) => string) => violated(runFile('shop/scenarios/last-lamp.pulse', undefined, patch));
    const ended = /( *wait )30min(;\n *Warehouse -> HoldExpired)/;
    expect(lamp((s) => s.replace(ended, '$1' + '20min$2'))).toEqual(['HoldEnds/BenPacking']);
    expect(lamp((s) => s.replace(ended, '$1' + '40min$2'))).toEqual(['HoldEnds/BenPacking']);
  });

  test('cancelled in time, the lamp and the money are free again; too late, nothing changes', () => {
    const { end, status } = play('order-is-cancelled');
    expect(status('CaraPacking', 'CaraPayment', 'CaraOrder')).toBe('Stopped Released Cancelled');
    expect(status('DanPacking', 'DanPayment', 'DanOrder')).toBe('HandedOver Taken Accepted');
    expect(end.get('LampStock')!.fields.left).toBe(1);
  });

  test('a cancelled order that the warehouse goes on with is found by a constraint', () => {
    const r = runFile('shop/scenarios/order-is-cancelled.pulse', undefined, (s: string) =>
      s.replace('OrderDesk -> CancelRefused(DanOrder, "it has already left") -> Dan', 'OrderDesk -> OrderCancelled(DanOrder, "you cancelled") -> Dan'));
    expect(violated(r)).toEqual(['CancelledIsStopped/DanOrder']);
  });

  test('a parcel that leaves before the money is taken is found by a constraint', () => {
    expect(violated(ann((s) => s.replace(/ +PaymentProvider -> MoneyTaken.*\n/, '')))).toEqual(['ShippedIsPaid/AnnOrder']);
  });

  test('the price goes up: Dan has ordered and pays the old one; Cara is refused, told why, and sees the new one', () => {
    const r = runFile('shop/scenarios/price-goes-up.pulse');
    const end = r.views.at(-1)!.state;
    expect(show(end.get('DanPayment')!.fields.total)).toBe('80 EUR');
    expect(end.get('CaraOrder')!.fields.status).toBe('Refused');
    expect(r.events.find((e) => e.label.includes('OrderRefused(CaraOrder'))!.label).toContain('the lamp costs 95 euros now, not 80');
    expect(r.events.findLast((e) => e.changed?.name === 'CaraCart')!.label).toMatch(/95 EUR.*was.*80 EUR/);
    // Catalog showed the lamp for 80 before in this story; asked again, it says how the lamp is now.
    const told = r.messages.filter((m) => m.type === 'ShowProducts' && m.time > 36301).map((m) => [m.to, show((m.payload.products as { copy: { price: number } }[])[0].copy.price)]);
    expect(told).toEqual([['Checkout', '95 EUR'], ['Cara', '95 EUR']]);
    expect([violated(r), knowledge(r)]).toEqual([[], []]);
    // Cara did order with an old cart, and the run says so; Checkout only asks which lamp, which uses nothing old.
    expect(r.staleCopies.map((c) => [c.who, ...c.copies.map((x) => `${x.holder} ${x.thing}.${x.field} ${x.copied} -> ${x.now}`)])).toEqual([['Cara', 'CaraCart Lamp.price 80 EUR -> 95 EUR']]);
  });

  test('a cart that is opened again shows all that is in it as it is now, and loses nothing', () => {
    const r = runFile('shop/scenarios/price-goes-up.pulse', undefined, (s: string) => s
      .replace('    story DanOrders at 10h {', `    story Chairs at 9h {
      Mia -> AddProduct(100 EUR, "a wooden chair") -> Catalog
      new Product Chair by Catalog from AddProduct { price; description; }
    }
$&`)
      .replace('Catalog -> ShowProducts([Lamp]) -> Cara\n      new Cart CaraCart by Cara { items: [Lamp]; }', 'Catalog -> ShowProducts([Lamp, Chair]) -> Cara\n      new Cart CaraCart by Cara { items: [Lamp, Chair]; }'));
    const items = r.views.at(-1)!.state.get('CaraCart')!.fields.items as { ref: string; copy: { price: number } }[];
    expect(items.map((x) => [x.ref, show(x.copy.price)])).toEqual([['Lamp', '95 EUR'], ['Chair', '100 EUR']]);
  });

  test('use after change: the run says where it was copied, where it changed and where it was used', () => {
    const r = runFile('shop/scenarios/price-goes-up.pulse');
    const [{ event, copies: [c] }] = r.staleCopies;
    expect([c.copiedIn!, c.changedIn!, event].map((k) => r.events[k].label)).toEqual([
      'Catalog -> ShowProducts([Lamp]) -> Cara',
      'Lamp { price: 95 EUR, was 80 EUR } from ChangeProduct',
      'Cara -> PlaceOrder(CaraCart, "Cara\'s home") -> Checkout',
    ]);
  });

  test('use after change does not depend on whether it is one story or two, also for who was never sent the copy', () => {
    const system = `system X {
      knowledge K { entity Command { power: Number; } message Pass { command: Command; } }
      module Planner { knows: K; writes: Command; }
      module Central { knows: K; }
      module Site { knows: K; }
    }`;
    const used = (stories: string) => simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': `scenarios for "x.pulse" { scenario A { run until 1min; ${stories} } }` } }))
      .staleCopies.map((c) => `${c.who}: ${c.copies.map((x) => `${x.thing}.${x.field} ${x.copied} -> ${x.now}`)}`);
    const make = 'new Command C by Planner { power: 1; }', change = 'change C by Planner { power: 2; }', pass = 'Central -> Pass(C) -> Site';
    const old = ['Central: C.power 1 -> 2'];
    expect(used(`story A at 1s { ${make} ${pass} ${change} ${pass} }`)).toEqual(old);
    expect(used(`story A at 1s { ${make} ${pass} } story B at 10s { ${change} ${pass} }`)).toEqual(old);
    // There from the start, it is the Planner's because it writes it.
    expect(used(`Command C { power: 1; } story A at 1s { ${pass} } story B at 10s { ${change} ${pass} }`)).toEqual(old);
    // The owner sends it as it is now.
    const own = 'Planner -> Pass(C) -> Site';
    expect(used(`Command C { power: 1; } story A at 1s { ${own} } story B at 10s { ${change} ${own} }`)).toEqual([]);
  });

  test('whether a cart is worked on does not depend on what else happens in the scenario', () => {
    // Nobody changes a cart here any more; Ann does in her own scenario.
    const r = runFile('shop/scenarios/price-goes-up.pulse', undefined, (s: string) => (s.includes('CaraCart') && s.includes('DanCart') ? s.replace(/ *change \w+Cart by [^}]*\}\n/g, '') : s));
    expect(r.model.scenario.stories.flatMap((x) => x.lines).some((l) => l.l === 'change' && l.change.name.endsWith('Cart'))).toBe(false);
    expect(r.staleCopies.map((c) => c.who)).toEqual(['Cara']);
  });

  test('a shop that takes the order without looking sells at a price that is gone', () => {
    const r = runFile('shop/scenarios/price-goes-up.pulse', undefined, (s: string) => s.replace(/ *Checkout -> OrderRefused\(CaraOrder.*\n/, `
      Checkout -> HoldItems(CaraOrder.cart.items) -> Warehouse
      new Packing CaraPacking by Warehouse from HoldItems { items; }
      Warehouse -> ItemsHeld(CaraPacking) -> Checkout
      change CaraOrder by Checkout from ItemsHeld { packing; }
`));
    expect(violated(r)).toContain('OrderedAsItIsNow/CaraOrder');
  });

  test('a stale copy is one that is used: a price change after the order is placed touches nothing', () => {
    const inTheCart = ann((s) => s.replace('      wait 1min;\n', `${lampCosts(95)}      wait 1min;\n`));
    expect(inTheCart.staleCopies.flatMap((c) => c.copies.map((x) => `${c.who}: ${x.holder} ${x.thing}.${x.field} ${x.copied} -> ${x.now}`))).toEqual(['Ann: AnnCart Lamp.price 80 EUR -> 95 EUR']);
    const later = ann((s) => s.replace('    story Ship at 14h {', `    story PriceGoesUp at 12h {\n${lampCosts(95)}    }\n    story Ship at 14h {`));
    expect(later.staleCopies).toEqual([]);
    // Statically, both are the same: a Cart is changed after it is made, and holds products that change.
    expect([inTheCart, later].map((r) => r.model.problems.map((f) => f.kind))).toEqual([['stale-copy'], ['stale-copy']]);
  });

  test('an order that is told its payment later is still a record: the cart in it is as it was ordered', () => {
    const r = ann(String);
    expect(r.events.filter((e) => e.changed?.name === 'AnnOrder' && e.kind === 'change').length).toBe(3); // packing, payment, accepted
    expect([r.model.problems, r.staleCopies]).toEqual([[], []]); // Ann empties her cart in between
    // Changing the cart in it would make it something that is worked on.
    const worked = ann((s) => s.replace('from PaymentSecured { payment; }', 'from PaymentSecured { payment; cart: PlaceOrder.cart; }'));
    expect(worked.model.problems.map((f) => `${f.kind} ${f.subject}`)).toEqual(['stale-copy Order.cart']);
  });

  test('a thing is its maker\'s: the cart is Ann\'s, and Checkout cannot empty it', () => {
    expect(problems(ann((s) => s.replace('change AnnCart by Ann from OrderConfirmed', 'change AnnCart by Checkout from OrderConfirmed')))).toEqual([
      'Order, line 47: Checkout changes AnnCart, which is Ann\'s: only Ann changes it',
      'Checkout: changes AnnCart and gives it items, which no module writes',
      'Checkout: changes AnnCart, which is Ann\'s: only Ann changes it',
    ]);
  });

  test('what is another\'s is read only in a copy: the delivery company is sent the address, not the order', () => {
    expect(problems(ann((s) => s.replace('BookDelivery(AnnPacking.address)', 'BookDelivery(AnnOrder.address)')))).toEqual([
      'Warehouse: must know Order.address: makes BookDelivery.address from Order.address',
      'Warehouse: reads AnnOrder.address = Ann\'s home, which is Checkout\'s: it is sent a copy, or asks',
    ]);
  });

  test('a copy keeps no calculated values: they are worked out over it, and cannot be given', () => {
    expect(problems(ann((s) => s.replace('{ cart; address; }', '{ cart; address; total: 5; }')))).toEqual(['AnnOrder.total: is calculated (cart.total); it cannot be given']);
  });

  test('an id says only which one: nothing is worked out from what is behind it', () => {
    const found = (from: string, to: string) => ann((s) => s.replace(from, to)).model.problems.map((f) => `${f.subject} ${f.detail}`);
    expect(found('items: List<Product>;', 'items: List<id Product>;')).toEqual(['Cart.total x.price: x says only which Product it is (id), not its price: hold a copy, or ask its owner']);
    expect(found('cart: Cart;\n', 'cart: id Cart;\n')).toEqual([
      'Order.total cart.total: cart says only which Cart it is (id), not its total: hold a copy, or ask its owner',
      ...[6, 8].map((line) => `Order, line 41, in PrepareOrder, scenes.pulse line ${line} AnnOrder.cart.items: AnnOrder.cart says only which Cart it is (id), not its items: hold a copy, or ask its owner`),
    ]);
    // Also when a story works it out.
    expect(found('AnnPacking.address) -> DeliveryCompany', 'AnnOrder.packing.address) -> DeliveryCompany')).toContainEqual(expect.stringContaining('AnnOrder.packing says only which Packing it is (id), not its address'));
  });

  test('a new thing has a value for each of its fields, or it is said that it can be without', () => {
    const order = '{ cart; address; }';
    expect(problems(ann((s) => s.replace(order, '{ cart; }')))).toContain('Order, line 41, in PrepareOrder, scenes.pulse line 5: AnnOrder has no address: give it one, or put a ? after its type if it can be missing');
    const unknown = (from: string, to: string) => runFile('shop/scenarios/ann-buys.pulse', undefined, (s) => s.replace(order, '{ cart; }').replace(from, to));
    // Can be without: then it is for whoever says the address to have one.
    expect(problems(unknown('address: Text;\n      total', 'address: Text?;\n      total')).filter((p) => p.includes('is none'))).toContain('OrderDesk: says PackItems without address: AnnOrder.address is none');
  });

  test('a line uses only what its maker heard or said in this story', () => {
    // Never shown the lamp, nobody can put it in a cart.
    const never = runFile('shop/scenarios/price-goes-up.pulse', undefined, (s: string) => s.replace('      Catalog -> ShowProducts([Lamp]) -> Cara\n', ''));
    expect(problems(never)).toContain('Cara: copies Lamp, which is Catalog\'s: it is sent a copy, or asks');
    // A value of a message has to be heard in the same story.
    expect(problems(ann((s) => s.replace('new Cart AnnCart by Ann { items: [Lamp]; }', 'new Cart AnnCart by Ann { items: [ChangeProduct.product]; }')))).toContain('Order, line 36: Ann uses ChangeProduct, which it has not heard or said in this story');
  });
});
