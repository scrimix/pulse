// The examples beyond the furniture line: systems with no floor (records and messages), and one whose
// state is a continuous quantity. Each test pins the finding its scenario is there to show.
import { describe, expect, test } from 'vitest';
import type { Run } from '../src/core/runtime';
import { runModel as runFile, violated } from './helpers';

const drifts = (r: Run) => r.drifts.map((d) => `${d.entity}.${d.field}${d.key ? `[${d.key}]` : ''}`);
const onDrift = (r: Run) => r.driftDecisions.map((d) => `${d.module}@${d.time}`);
const knowledge = (r: Run) => r.knowledgeViolations.flatMap((v) => v.problems);

describe('offboarding (no layout: records and messages)', () => {
  const file = 'offboarding/offboarding.scenario.pulse';

  test('AliceLeaves: Payroll serves on a stale session past the five-minute policy', () => {
    const r = runFile(file, 'AliceLeaves');
    expect(violated(r)).toEqual(['RevokedWithinFiveMinutes/global']);
    expect(r.drifts.map((d) => [d.entity, d.start.time, d.end?.time])).toEqual([['AlicePayroll', 160, 900]]);
    expect(onDrift(r)).toEqual(['Payroll@300', 'Payroll@600']);
    expect(r.knowledgeViolations).toEqual([]);
  });

  test('ShortTokens: the copy still lags, within the policy', () => {
    const r = runFile(file, 'ShortTokens');
    expect(violated(r)).toEqual([]);
    expect(r.drifts.map((d) => [d.entity, d.start.time, d.end?.time])).toEqual([['AlicePayroll', 160, 240]]);
  });

  test('RevocationLost: Wiki\'s copy never recovers', () => {
    const r = runFile(file, 'RevocationLost');
    expect(r.drifts.find((d) => d.entity === 'AliceWiki')?.end).toBeUndefined();
    expect(onDrift(r)).toContain('Wiki@700');
  });

  test('WikiAsksHR: reading HR\'s record is a knowledge violation', () => {
    const r = runFile(file, 'WikiAsksHR');
    expect(knowledge(r)).toContain('reads Alice.employed = false, outside its knowledge');
  });

  test('the horizon is an event, and now() is its time', () => {
    const r = runFile(file, 'AliceLeaves');
    expect(r.events.at(-1)).toMatchObject({ kind: 'end', time: 1200 });
  });
});

describe('battery fleet (continuous quantities, sites as areas)', () => {
  const file = 'energy/battery-fleet.scenario.pulse';

  test('EveningPeak: dispatch on a stale copy; B2 runs empty and the fleet under-delivers', () => {
    const r = runFile(file, 'EveningPeak');
    expect(violated(r)).toEqual(['ActivationDelivered/Act1']);
    expect([r.violations[0].start.time, r.violations[0].end?.time]).toEqual([6500, 7100]);
    expect(r.driftDecisions[0].drifts).toEqual(['Pool.soc[B2] = 5.056, modelled world: 3.333']);
    expect(r.views.at(-1)!.state.get('B2')!.fields.soc).toBe(0);
  });

  test('FreshReading and ReserveAtHome deliver; a home acting during the activation does not', () => {
    expect(violated(runFile(file, 'FreshReading'))).toEqual([]);
    expect(violated(runFile(file, 'ReserveAtHome'))).toEqual([]);
    expect(violated(runFile(file, 'HomeDuringActivation'))).toEqual(['ActivationDelivered/Act1', 'OneActionPerDevice/B2']);
  });

  test('a run is deterministic', () => {
    const strip = (r: Run) => JSON.stringify({ events: r.events, violations: r.violations });
    expect(strip(runFile(file))).toBe(strip(runFile(file)));
  });
});

describe('medication (one allergy list or two)', () => {
  const file = 'medication/medication.scenario.pulse';

  test('LateAllergy is clean: the pharmacist checks the profile when verifying, not when the order arrived', () => {
    const r = runFile(file, 'LateAllergy');
    expect(violated(r)).toEqual([]);
    expect(r.transitions.filter((t) => t.entity === 'O1').map((t) => t.to)).toEqual(['Rejected']);
    expect(r.transitions.filter((t) => t.entity === 'O2').map((t) => t.to)).toEqual(['Verified', 'Dispensed']);
    expect(drifts(r)).toEqual(['BobProfile.allergies']);
    expect(onDrift(r)).toEqual([]);
  });

  test('InterfaceDown: verified on a stale profile, held by the bedside check', () => {
    const r = runFile(file, 'InterfaceDown');
    expect(violated(r)).toEqual([]);
    expect(onDrift(r)).toEqual(['Pharmacy@1500']);
    const doses = [...r.views.at(-1)!.state.values()].filter((e) => e.kind === 'Administration');
    expect(doses.map((d) => d.fields.given)).toEqual([false]);
  });

  test('FreeTextAllergy: no check can match a note, and the allergen is given', () => {
    const r = runFile(file, 'FreeTextAllergy');
    expect(violated(r)).toEqual(['NoReportedAllergenGiven/Administration1']);
    expect(drifts(r)).toEqual(['BobProfile.notes']);
  });

  test('NotesReviewed is clean: the note stops the order and is coded before the reorder', () => {
    const r = runFile(file, 'NotesReviewed');
    expect(violated(r)).toEqual([]);
    expect(knowledge(r)).toEqual([]);
    expect(r.transitions.filter((t) => t.entity === 'O2').map((t) => t.to)).toEqual(['Verified', 'Dispensed']);
  });
});

describe.each([
  { sketch: 'sketch1', money: 'Payment1' },
])('online shop $sketch: order, payment, delivery, returns', ({ sketch, money }) => {
  const file = `shop/${sketch}/shop.scenario.pulse`;
  const decisionsBy = (r: Run, module: string) => r.events.filter((e) => e.kind === 'decision' && e.module === module);
  const problems = (r: Run) => r.transitions.filter((t) => t.problems.length);

  test('TwoCustomers is clean: ordered, shipped, delivered, one returned and refunded', () => {
    const r = runFile(file, 'TwoCustomers');
    expect(violated(r)).toEqual([]);
    expect(knowledge(r)).toEqual([]);
    expect(problems(r)).toEqual([]);
    expect(r.drifts).toEqual([]);
    const end = r.views.at(-1)!.state;
    expect(end.get('Parcel1')!.fields.place).toBe('warehouse');
    expect(end.get('Parcel2')!.fields.place).not.toBe('carrier');
    expect(end.get(money)!.fields).toMatchObject({ captured: 80, refunded: 80 });
    expect(end.get('Lamp')!.fields).toMatchObject({ onHand: 5, available: 5 });
  });

  test('the stock feed tells the storefront only of sell-outs and restocks, 15 minutes late', () => {
    const feeds = (r: Run) => r.events.filter((e) => e.kind === 'message' && e.label.includes('StockFeed')).map((e) => [e.time, e.label.match(/product: (\w+), available: (\d+)/)!.slice(1).join(' ')]);
    expect(feeds(runFile(file, 'TwoCustomers'))).toEqual([[900, 'Lamp 4'], [900, 'Chair 3']]);
    expect(feeds(runFile(file, 'LastUnit'))).toEqual([[900, 'Lamp 0'], [900, 'Chair 3'], [1501, 'Lamp 0']]);
  });

  test('LastUnit: Ben orders on the storefront\'s stale copy, and the lamp is promised twice', () => {
    const r = runFile(file, 'LastUnit');
    expect(violated(r)).toEqual(['PromisesWithinStock/Lamp', 'ShippedWithinTwoDays/Order2']);
    expect(drifts(r)).toEqual(['Lamp.shownInStock']);
    expect(onDrift(r)).toEqual(['Checkout@720']);
    expect(r.transitions.filter((t) => t.entity === 'Order2' && t.lifecycle === 'Order.allocation').map((t) => t.to)).toEqual(['Backordered']);
  });

  test('a variation can start from another state: its instance replaces the base\'s', () => {
    const r = runFile(file, 'LastUnit');
    expect(r.views[0].state.get('Lamp')!.fields).toMatchObject({ available: 1, onHand: 1 });
    expect(r.views[0].state.get('BenCart')!.fields.product).toEqual({ ref: 'Lamp' });
  });

  test('LiveAvailability: no oversell, but checkout reads stock outside its knowledge', () => {
    const r = runFile(file, 'LiveAvailability');
    expect(violated(r)).toEqual([]);
    expect(knowledge(r)).toEqual(['reads Lamp.available = 1, outside its knowledge']);
  });

  test('PromotionEnds: charged the cart\'s price, invoiced at the list price', () => {
    const r = runFile(file, 'PromotionEnds');
    expect(violated(r)).toEqual(['ChargedAtListedPrice/Order1', 'InvoiceMatchesCapture/Invoice1']);
    expect(r.driftDecisions[0].drifts).toEqual(['AnnCart.price = 80, modelled world: 100']);
  });

  test('RefundOnFirstScan: refunded on the drop-off scan, the parcel lost, tracking never knows', () => {
    const r = runFile(file, 'RefundOnFirstScan');
    expect(violated(r)).toEqual(['RefundedGoodsBack/Return1']);
    expect(r.drifts.map((d) => [d.entity, d.start.time, d.end?.time])).toEqual([['Parcel1', 4 * 86400 + 3600, undefined]]);
  });

  test('GoodwillCredit: store credit from an agent, then a card refund from returns', () => {
    const r = runFile(file, 'GoodwillCredit');
    expect(violated(r)).toEqual(['PaidBackOnce/Case1']);
    expect(r.violations[0].start.time).toBe(9 * 86400);
  });

  test('CancelWhilePacking: the warehouse is never told, ships, and the capture is refused', () => {
    const r = runFile(file, 'CancelWhilePacking');
    expect(violated(r)).toEqual(['InvoiceMatchesCapture/Invoice2', 'GoodsPaid/Parcel2']);
    expect(problems(r).map((t) => `${t.entity}: ${t.from} -> ${t.to}`)).toEqual(['Order2: Released -> Cancelled']);
  });

  test('a run is deterministic', () => {
    const strip = (r: Run) => JSON.stringify({ events: r.events, violations: r.violations });
    expect(strip(runFile(file, 'GoodwillCredit'))).toBe(strip(runFile(file, 'GoodwillCredit')));
  });
});

describe('online shop sketch 2: five customers, one run', () => {
  const r = runFile('shop/sketch2/shop.scenario.pulse', 'FiveCustomers');
  const end = r.views.at(-1)!.state;

  test('each customer meets one typical problem', () => {
    expect(violated(r).sort()).toEqual([
      'ChargedAtListedPrice/Order3', // Cara: the promotion ended between cart and payment
      'GoodsPaid/Parcel3', // Eve: cancelled, shipped anyway, the void refused the capture
      'InvoiceMatchesCapture/Invoice2', // Cara: invoiced at the list price
      'InvoiceMatchesCapture/Invoice3', // Eve: invoiced, nothing captured
      'PromisesWithinStock/Lamp', // Ben: the last lamp, sold twice
      'RefundedGoodsBack/Return1', // Ann: refunded on the first scan, the parcel lost
      'ShippedWithinTwoDays/Order2', // Ben: backordered
      'ShippedWithinTwoDays/Order4', // Dan: declined, nobody acts
    ]);
    expect(onDrift(r)).toEqual(['Checkout@720', 'Checkout@1200']);
    expect(r.transitions.filter((t) => t.problems.length).map((t) => `${t.entity}: ${t.from} -> ${t.to}`)).toEqual(['Order5: Released -> Cancelled']);
  });

  test('Dan\'s declined order keeps the sofa reserved', () => {
    expect(r.messages.filter((m) => m.type === 'ChargeDeclined').map((m) => m.payload.reason)).toEqual(['insufficientFunds']);
    expect(end.get('Order4')!.fields.allocation).toBe('Reserved');
    expect(end.get('Sofa')!.fields.available).toBe(0);
  });

  test('the external systems know only their own records and the contract\'s references', () => {
    const reads = r.events.filter((e) => e.module === 'DeliveryCompany' || e.module === 'PaymentProvider').flatMap((e) => e.reads ?? []);
    expect(reads.filter((read) => /^(Order|Parcel|Payment|Customer)\./.test(read.fact))).toEqual([]);
    expect(reads.some((read) => read.fact.startsWith('Consignment.'))).toBe(true);
  });

  test('deterministic', () => {
    const again = runFile('shop/sketch2/shop.scenario.pulse', 'FiveCustomers');
    expect(again.events.map((e) => `${e.time} ${e.label}`)).toEqual(r.events.map((e) => `${e.time} ${e.label}`));
  });
});

describe('online shop sketch 3: stories of who tells whom', () => {
  // Scenario → the buyer's order at the end: items, payment, what the buyer was told, what became of it after that.
  const expected: Record<string, Record<string, string>> = {
    'ann-buys': { AnnBuysThreeThings: 'Ann Shipped Taken Accepted Invoiced', PriceChanges: 'Ann ReadyToPack Held Accepted Open' },
    'ben-is-late': { LastLamp: 'Ben NotAvailable NotAsked Refused -', MoreLampsArrive: 'BenNew ReadyToPack Held Accepted Open', PaysTooLate: 'Ben Expired Released Refused -' },
    'cara-cancels': {
      OrderAccepted: 'Cara ReadyToPack Held Accepted Open', CancelsInTime: 'Cara Stopped Released Accepted Cancelled', ParcelOnTheWay: 'Cara Shipped Taken Accepted Invoiced',
      CancelsTooLate: 'Cara ToRefund GivenBack Accepted MoneyBack', ReturnsItBroken: 'Cara ReturnRefused Taken Accepted NoMoneyBack',
    },
    'dan-cannot-pay': { CardRefused: 'Dan Reserved Refused Placed -', PaysWithAnotherCard: 'Dan Shipped Taken Accepted Invoiced', GivesUp: 'Dan Expired Refused Refused -' },
    'shop-fails': {
      OrderAccepted: 'Ann ReadyToPack Held Accepted Open', LampIsMissing: 'Ann Missing Released Accepted Cancelled', ShipsLate: 'Ann Shipped Taken Accepted Invoiced',
      ParcelOnTheWay: 'Ann Shipped Taken Accepted Invoiced', ParcelIsLost: 'Ann ToRefund GivenBack Accepted MoneyBack', NobodyIsHome: 'Ann ToRefund GivenBack Accepted MoneyBack',
    },
  };
  const played = new Set<string>();
  const moving = new Set<string>();

  for (const [file, scenarios] of Object.entries(expected)) for (const [name, outcome] of Object.entries(scenarios)) {
    test(`${file} ${name}`, () => {
      const r = runFile(`shop/sketch3/scenarios/${file}.pulse`, name);
      const who = outcome.split(' ')[0];
      const end = r.views.at(-1)!.state;
      const state = (what: string, field: string, none = 'NotAsked') => end.get(`${who}${what}`)?.fields[field] ?? none;
      expect([who, state('Reservation', 'items'), state('Payment', 'money'), state('Order', 'answer'), state('File', 'status', '-')].join(' ')).toBe(outcome);
      expect(r.model.findings).toEqual([]);
      expect(knowledge(r)).toEqual([]);
      expect(r.transitions.filter((t) => t.problems.length)).toEqual([]);
      expect(violated(r)).toEqual([]);
      for (const message of r.messages) played.add(message.type);
      for (const l of r.model.lifecycles.values()) for (const t of l.transitions) if ('on' in t.cause) moving.add(t.cause.on);
    });
  }

  test('every message a lifecycle waits for is played by some scenario', () => {
    expect([...moving].filter((message) => !played.has(message))).toEqual([]);
  });
});
