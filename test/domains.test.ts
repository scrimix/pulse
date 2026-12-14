// The examples beyond the furniture line: one whose state is a continuous
// quantity, and the online shop, told in stories. Each test pins the finding its scenario is there to show.
import { describe, expect, test } from 'vitest';
import type { Run } from '../src/core/runtime';
import { runModel as runFile, violated } from './helpers';

const knowledge = (r: Run) => r.knowledgeViolations.flatMap((v) => v.problems);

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

  test('the horizon is an event', () => {
    const r = runFile(file, 'EveningPeak');
    expect(r.events.at(-1)).toMatchObject({ kind: 'end', time: r.until });
  });

  test('a variation can start from another state: its instance replaces the base\'s', () => {
    const r = runFile(file, 'FreshReading', (text) => text.replace(/(scenario FreshReading extends \w+ \{)/, `$1\n    Site Home2Site { reserve: 3; }`));
    expect(r.views[0].state.get('Home2Site')!.fields.reserve).toBe(3);
  });

  test('a run is deterministic', () => {
    const strip = (r: Run) => JSON.stringify({ events: r.events, violations: r.violations });
    expect(strip(runFile(file))).toBe(strip(runFile(file)));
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
