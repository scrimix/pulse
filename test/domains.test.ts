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
  /** In base units: MW and seconds. */
  const MWh = 3600;
  /** An energy of every delivery in MWh, in order. */
  const each = (r: Run, field: string) => periods.map((p) => Math.round(Number(at(r, `D${p}`)[field]) / MWh * 100) / 100);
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
      new Activation ThirdCall { start: 1d + 18h + 30min; power: 1; }
      GridBalancer -> CallReserve(ThirdCall) -> Dispatcher
      new Schedule WithThirdCall;
      Dispatcher -> FollowSchedule(WithThirdCall) -> SiteController
      wait 15min;
      new Activation FourthCall { start: 1d + 18h + 45min; power: 1; }
      GridBalancer -> CallReserve(FourthCall) -> Dispatcher
      new Schedule WithFourthCall;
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
    const left = (time: number) => Math.round((r.views.filter((v) => v.time <= time).at(-1)!.state.get('KnownBigBattery')!.fields.chargeLeft as number[]).at(-1)! / MWh * 10) / 10;
    expect(left(h(-9))).toBe(0); // 15:00 the day before: 1 in the battery, 5 to come, 6 promised
    expect(left(h(15.5))).toBe(2); // a better forecast: the sun gives 2 MWh more
    expect(left(h(19))).toBe(2.9); // the extra sun, four periods nobody called, less a little for the cloud
  });

  describe('an offer is checked against what is available, when it is made', () => {
    const complaints = (patch: (text: string) => string) => violated(evening(patch)).filter((v) => v.startsWith('Offered'));
    const reserve = (power: number) => (text: string) => text.replace('Reserve Evening by Trader from FirstLook { power: 1;', `Reserve Evening by Trader from FirstLook { power: ${power};`);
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
      const little = (text: string) => text.replace('BigBattery { capacity: 6; charge: 1;', 'BigBattery { capacity: 6; charge: 0;');
      expect(complaints(little)).toEqual(['OfferedSaleIsAvailable/AuctionSale']);
      expect(complaints((text) => auction('[3, 3, 3, 3, 3, 3, 3, 3]')(little(text)))).toEqual([]);
    });
    test('reserve: at most what every period can give', () => {
      expect(complaints(reserve(5))).toContain('OfferedReserveIsAvailable/Evening');
      expect(complaints(reserve(4))).not.toContain('OfferedReserveIsAvailable/Evening');
    });
  });

  test('a thing is made out of others: whoever makes it knows them, and looks at what is in them', () => {
    const odd = (patch: (text: string) => string) => { const r = runFile(file, undefined, patch); return [...r.model.findings.map((f) => f.detail), ...r.knowledgeViolations.flatMap((v) => v.problems)]; };
    const sale = (from: string) => (text: string) => text.replace('AuctionSale by Trader from AfterReserve', `AuctionSale by Trader from ${from}`);
    expect(odd(String)).toEqual([]);
    expect(odd(sale('AfterReserve, Evening'))).toEqual([]); // several
    expect(odd(sale('AfterReserve, DayBefore'))).toEqual(expect.arrayContaining([expect.stringMatching(/^must know Sun: makes Sale from Forecast/), expect.stringMatching(/^reads DayBefore.power/)]));
    expect(odd(sale('WithMoreSun'))).toContain('makes AuctionSale from WithMoreSun, which is not there yet');
    expect(odd(sale('Nothing'))).toContain('AuctionSale is made from Nothing, which is not a message or a thing');
    expect(runFile(file, undefined, sale('AfterReserve, Evening')).events.find((e) => e.born?.name === 'AuctionSale')!.label).toMatch(/ from AfterReserve, Evening$/);
  });

  test('a value given in a story is read by whoever works it out, and needs knowing like any other', () => {
    const outside = (patch: (text: string) => string) => runFile(file, undefined, patch).knowledgeViolations.map((v) => `${v.module}: ${v.problems.join('; ')}`);
    const noLookup = (text: string) => offers('WithMoreSun.power')(text).replace('reads: Availability, Reserve;', 'reads: Reserve;');
    expect([...evening().usage.used.get('Trader')!.get('Availability')!]).toEqual(['Availability.power', 'Availability.energy']);
    // Told in a message, it need not be looked up; neither told nor looked up, it is a leak.
    expect(outside(noLookup)).toEqual([]);
    expect(outside((text) => without(/ParkIsAvailable\(WithMoreSun/)(noLookup(text)))).toEqual([expect.stringMatching(/^Trader: reads WithMoreSun.power = .*, outside its knowledge; reads WithMoreSun.energy/)]);
    expect(outside(without(/-> PricesPublished\(/))).toEqual([expect.stringContaining('BillingOffice: reads AuctionSale.price')]);
  });

  test('what is available can be old: a part breaks while the trader is selling', () => {
    const r = evening((text) => nothingBreaks(text).replace(/( *)story Day2EveningSun/, `
    story APartBreaksEarly at 1d + 15h + 1s {
      BigBattery -> breakPart(2)
      SiteController -> PowerIsLimited(BigBattery, BigBattery.canGive) -> Dispatcher
      new Availability TooLate;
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
    const calls = (power: number) => (text: string) => text.replace('FirstCall by GridBalancer { start: 1d + 17h + 30min; power: 1; }', `FirstCall by GridBalancer { start: 1d + 17h + 30min; power: ${power}; }`);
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
    expect(before).toMatchObject({ promised: MWh, metered: null, missing: 0 });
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
    expect(r.views.find((v) => v.state.get('BigBattery')!.fields.charge === 6 * MWh)!.time).toBe(h(12) + 1);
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
    const r = ben((text) => text.replace(/( *new DoctorVisit BenLastVisit.*\n)[^]*-> PayBenefit.*\n/, '$1'));
    expect(r.views.at(-1)!.state.get('BenLastVisit')).toMatchObject({ kind: 'DoctorVisit' });
  });
});

describe('online shop', () => {
  const play = (file: string) => {
    const r = runFile(`shop/scenarios/${file}.pulse`);
    expect(r.model.findings).toEqual([]);
    expect(knowledge(r)).toEqual([]);
    expect(r.transitions.filter((t) => t.problems.length)).toEqual([]);
    expect(violated(r)).toEqual([]);
    const end = r.views.at(-1)!.state;
    return { r, end, status: (...things: string[]) => things.map((thing) => end.get(thing)!.fields.status).join(' ') };
  };

  test('Ann buys a lamp and a chair, and everything goes right', () => {
    const { status } = play('ann-buys');
    expect(status('AnnStockShare', 'AnnPayment', 'AnnOrder', 'AnnParcel')).toBe('Sold Taken Shipped Delivered');
  });

  test('Ann sends everything back and gets the money', () => {
    const { r, status } = play('returns');
    expect(status('AnnStockShare', 'AnnPayment', 'AnnOrder', 'AnnParcel', 'AnnReturn')).toBe('Sold GivenBack Shipped CameBack Refunded');
    expect(r.messages[0].type).toBe('ReturnItem'); // it starts at the return
    expect(r.messages.find((m) => m.type === 'ReturnMoney')!.payload.payment).toEqual({ ref: 'AnnPayment' });
    expect(r.views.at(-1)!.state.get('AnnPayment')!.fields.total).toBe(180);
  });

  test('a refund that the provider never confirms is found by a constraint', () => {
    const r = runFile('shop/scenarios/returns.pulse', undefined, (s: string) => s.replace(/ +PaymentProvider -> MoneyReturned.*\n/, ''));
    expect(violated(r)).toEqual(['NoGoodsNoMoney/AnnOrderParcel']);
  });

  test('three people want two lamps: one pays, one never does, one gets that lamp and cancels', () => {
    const { end, status } = play('last-two-lamps');
    expect(status('DanStockShare', 'DanPayment', 'DanOrder', 'DanParcel')).toBe('Sold Taken Shipped Delivered');
    expect(status('BenStockShare', 'BenOrder')).toBe('Expired Refused');
    expect(status('CaraStockShare', 'CaraOrder')).toBe('NotAvailable Refused');
    expect(status('CaraNewStockShare', 'CaraNewPayment', 'CaraNewOrder')).toBe('PutBack Released Cancelled');
    expect(end.get('LampStock')!.fields.left).toBe(1);
  });

  test('the price goes up: Dan has ordered and pays the old one, Cara only has it in the cart and sees and pays the new one', () => {
    const { r, end } = play('price-goes-up');
    expect(['DanPayment', 'CaraPayment'].map((x) => end.get(x)!.fields.total)).toEqual([80, 95]);
    expect(r.messages.filter((m) => m.type === 'ShowCart').map((m) => [m.to, m.payload.total])).toEqual([['Dan', 80], ['Cara', 95]]);
  });

  // The order as it was before the customer said what they agreed to: it works out the total itself.
  const worksOut = (s: string, until = ' until AskForPayment') => s.replace(/items: list id Product;(\s+\/\/.*\n\s+)total: EUR from PlaceOrder;/, `items: list Product;$1total: EUR = sum(x in items: x.price)${until};`)
    .replace('address: symbol; total: EUR; }', 'address: symbol; }').replace(/(PlaceOrder\(\w+, \w+), \w+\.total\)/g, '$1)').replace('knows: Orders, Warehousing, Paying, id Product;', 'knows: Products, Orders, Warehousing, Paying;');

  test('without the lock the total goes on changing while Dan pays, and so does the charge', () => {
    const paid = (lock: string) => {
      const r = runFile('shop/scenarios/price-goes-up.pulse', undefined, (s: string) => worksOut(s, lock));
      return [r.views.at(-1)!.state.get('DanPayment')!.fields.total, r.locks.map((l) => `${l.entity}.${l.field} ${l.by}`)];
    };
    expect(paid(' until AskForPayment')).toEqual([80, ['DanOrder.total AskForPayment', 'CaraOrder.total AskForPayment']]);
    expect(paid('')).toEqual([95, []]);
  });

  test('what is fixed before a scenario starts is given there; a story cannot give it', () => {
    const r = runFile('shop/scenarios/returns.pulse', undefined, (s: string) => worksOut(s).replace('price: 80;', 'price: 95;'));
    expect(r.views.at(-1)!.state.get('AnnOrder')!.fields.total).toBe(180);
    expect(r.locks).toEqual([{ entity: 'AnnOrder', field: 'total', time: 0 }]);
    const given = runFile('shop/scenarios/ann-buys.pulse', undefined, (s: string) => worksOut(s).replace('items: AnnCart.items;', 'items: AnnCart.items; total: 5;'));
    expect(given.model.findings.map((f) => f.detail)).toEqual([expect.stringMatching(/^is calculated .*cannot be given$/)]);
  });

  describe('what somebody agreed to is read again', () => {
    const again = (scenario: string, ...edits: [string | RegExp, string][]) => runFile(`shop/scenarios/${scenario}.pulse`, undefined, (s: string) => edits.reduce((text, [from, to]) => text.replace(from, to), worksOut(s)))
      .rereads.map((r) => `${r.party} ${r.told} ${r.answer}: ${r.use} ${r.how} ${r.facts.map((f) => `${f.fact} (${f.by.join(', ')})`).join(', ')}`);
    const items = 'Ann ShowCart.total PlaceOrder: AnnOrder.items made AnnCart.items (AddToCart)';

    test('found where nothing changes, from the changes the model has', () => {
      expect(again('ann-buys')).toEqual([items, 'Ann ShowCart.total PlaceOrder: AnnOrder.total fixed Lamp.price (ChangeProduct), Chair.price (ChangeProduct)']);
      expect(again('ann-buys', [/from AddProduct, ChangeProduct/g, 'from AddProduct'])).toEqual([items]); // prices never change
      expect(again('returns')).toEqual([]);
    });

    test('gone when the answer carries the value, or the value is fixed when it is shown', () => {
      expect(again('ann-buys', ['= sum(x in items: x.price) until AskForPayment', 'from PlaceOrder'], ['address: symbol; }', 'address: symbol; total: EUR; }'], ['annHome)', 'annHome, AnnCart.total)'])).toEqual([items]); // as the shop does it
      expect(again('ann-buys', ['total: EUR = sum(x in items: x.price);', 'total: EUR = sum(x in items: x.price) until ShowCart;'], ['= sum(x in items: x.price) until AskForPayment', ''], ['items: AnnCart.items;', 'items: AnnCart.items; total: AnnCart.total;'])).toEqual([items]);
    });

    test('not gone when only the story copies it', () => {
      expect(again('ann-buys', ['= sum(x in items: x.price) until AskForPayment', ''], ['items: AnnCart.items;', 'items: AnnCart.items; total: AnnCart.total;'])).toHaveLength(2);
    });

    test('also when the price was seen in another story', () => {
      const found = again('price-goes-up', ['      Checkout -> ShowCart(CaraCart, CaraCart.total) -> Cara\n', '']);
      expect(found.filter((x) => x.startsWith('Cara'))).toEqual(['Cara ShowProduct.price PlaceOrder: CaraOrder.total fixed Lamp.price (ChangeProduct)']);
    });
  });

  test('an id says only which one: nothing is worked out from what is behind it', () => {
    const findings = (from: string, to: string) => runFile('shop/scenarios/ann-buys.pulse', undefined, (s: string) => s.replace(from, to)).model.findings.map((f) => `${f.subject} ${f.detail}`);
    expect(findings('items: list Product from', 'items: list id Product from')).toEqual(['Cart.total x.price: x says only which Product it is (id), not its price']);
    expect(findings('{ order: Order from ReserveItems', '{ order: id Order from ReserveItems')).toEqual(['Stock.reserved', 'Stock.sold'].map((f) => `${f} s.order.items: s.order says only which Order it is (id), not its items`));
    // Also when a story works it out.
    expect(findings('AnnOrder.address) -> DeliveryCompany', 'AnnOrderParcel.order.address) -> DeliveryCompany')).toContainEqual(expect.stringContaining('AnnOrderParcel.order says only which Order it is (id), not its address'));
  });

  test('a lock needs a calculated value, and a message that exists, says which thing it is, and reaches the owner', () => {
    const findings = (from: string, to: string) => runFile('shop/scenarios/ann-buys.pulse', undefined, (s: string) => worksOut(s).replace(from, to)).model.findings.map((f) => `${f.subject} ${f.detail}`);
    expect(findings('until AskForPayment;', 'until Nothing;')).toEqual(['Order.total is calculated until Nothing, which is not defined']);
    expect(findings('items: list Product;\n', 'items: list Product until AskForPayment;\n')).toEqual(['Order.items is not calculated, so there is nothing to fix with until AskForPayment']);
    expect(findings('until AskForPayment;', 'until TakePayment;')).toEqual(['Order.total Checkout writes it but does not send or hear TakePayment']);
    expect(findings('until AskForPayment;', 'until AddProduct;')).toContain('Order.total AddProduct does not say which Order it is about');
  });
});
