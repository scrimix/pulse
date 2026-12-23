// The batteries at sites kept ready as reserve: the run of TheCallOutlastsTheCharge, against the one the project expected
// (the battery stops at about 14:57:30 with about 0.194 MWh; about 0.706 MWh delivered against 0.8).
import { expect, test } from 'vitest';
import { base, runModel } from './helpers';
import { fieldAt } from '../src/core/runtime';

const run = runModel('reserve/scenarios/the-call-outlasts-the-charge.pulse');
const mwh = (v: unknown) => (base(v) as number) / 3600;
const at = (clock: string) => { const [h, m, s = '0'] = clock.split(':'); return Number(h) * 3600 + Number(m) * 60 + Number(s); };

test('the model is right as written, and nobody reads or is told what is not theirs', () => {
  expect(run.model.problems).toEqual([]);
  expect(run.knowledgeViolations).toEqual([]);
});

test('North\'s battery passes its lowest charge while it ramps down, and stops with about 0.194 MWh', () => {
  const stops = run.events.filter((e) => e.kind === 'transition').map((e) => [e.label.replace(/^.* · /, ''), Math.round(e.time)]);
  expect(stops).toEqual([['NorthBattery is Stopping', at('14:56:30')], ['NorthBattery is Empty', at('14:56:57')]]);
  // It stops by itself, and no story hears it: the monitor does not know.
  expect(run.transitions.map((t) => [t.entity, t.from, t.to])).toEqual([['NorthBattery', 'Running', 'Stopping']]);
  expect(mwh(fieldAt(run, 'NorthBattery', 'charge', at('15:10')))).toBeCloseTo(0.194, 3);
  expect(run.violations.map((v) => [v.constraint, v.key])).toContainEqual(['Battery.charge', 'NorthBattery']);
});

test('0.706 MWh comes of the 0.8 MWh called: the call outlasts the charge', () => {
  const report = run.views.at(-1)!.state.get('NorthDelivered')!;
  expect(mwh(report.fields.delivered)).toBeCloseTo(0.706, 3);
  expect(mwh(report.fields.called)).toBeCloseTo(0.8, 6);
  expect(run.violations.map((v) => [v.constraint, v.key])).toContainEqual(['CallIsDelivered', 'NorthDelivered']);
});

test('only North\'s monitor is told of the call; South\'s battery is not touched', () => {
  expect(run.messages.filter((m) => m.type === 'Activate' || m.type === 'Setpoint').map((m) => [m.from, m.type, m.to])).toEqual([
    ['Dispatch', 'Activate', 'Monitor[North]'],
    ['Monitor[North]', 'Setpoint', 'NorthBattery'],
    ['Monitor[North]', 'Setpoint', 'NorthBattery'],
  ]);
  expect(mwh(fieldAt(run, 'SouthBattery', 'charge', at('15:10')))).toBeCloseTo(0.5, 6);
});
