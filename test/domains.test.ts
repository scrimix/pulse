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
