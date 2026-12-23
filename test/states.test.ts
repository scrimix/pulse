// A device's states: what it does in each, the messages it takes there, a story that waits while it does something, and what it says.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { fieldAt, locationAt, positionOf } from '../src/core/runtime';
import { besides } from '../src/player/models';
import { baseOf, show } from '../src/core/values';
import { formatPulse } from '../src/language/format';
import { allFiles, runModel } from './helpers';

const arm = (scenario: string, patch?: (source: string) => string) => runModel('arm-cell/scenarios/part-is-stored.pulse', scenario, patch);
const said = (r: ReturnType<typeof arm>) => r.knowledgeViolations.flatMap((v) => v.problems.map((p) => `${v.rule}: ${p}`));
const errors = (r: ReturnType<typeof arm>) => r.model.problems.filter((p) => p.kind === 'error').map((p) => p.detail);
const at = (r: ReturnType<typeof arm>, id: string, field: string, time: number) => show(fieldAt(r, id, field, time));
// Seconds from the moment the warehouse tells the arm to pick.
const picked = (r: ReturnType<typeof arm>) => r.messages.find((m) => m.type === 'Pick')!.time;
const armSaid = (r: ReturnType<typeof arm>) => r.messages.filter((m) => m.from === 'Arm1' || m.to === 'Arm1').map((m) => [m.type, m.time - picked(r)]);
const lies = (r: ReturnType<typeof arm>, id: string, after: number) => show(locationAt(r, id, picked(r) + after));

test('the arm picks and places: a line that waits while it does something goes on when it stops, a line it says when it goes into that state', () => {
  const r = arm('PartIsStored');
  expect(errors(r)).toEqual([]);
  expect(said(r)).toEqual([]);
  expect(r.stuck).toEqual([]);
  expect(armSaid(r)).toEqual([['Pick', 0], ['Holding', 6], ['Place', 7], ['Idle', 13]]);
  expect(r.actions.filter((a) => a.device === 'Arm1').map((a) => [a.action, a.start.time - picked(r), a.end && a.end.time - picked(r)])).toEqual([['Picking', 0, 6], ['Holding', 6, 7], ['Placing', 7, 13], ['Idle', 13, undefined]]);
  expect(lies(r, 'O7', -1)).toBe('Conveyor1');
  expect(lies(r, 'O7', 4)).toBe('Arm1.gripper');
  expect(lies(r, 'O7', 30)).toBe('R2S4');
  expect(at(r, 'O7', 'location', picked(r) + 30)).toBe('(120, 40)');
});

test('a part too heavy aborts the picking; the arm stops where it is, with nothing in it', () => {
  const r = arm('PartIsTooHeavy');
  expect(said(r)).toEqual([]);
  expect(armSaid(r)).toEqual([['Pick', 0], ['Aborted', 0]]);
  expect(at(r, 'Arm1', 'mode', 8 * 3600 + 30)).toBe('Aborted');
  expect(show(positionOf(r, 'Arm1.gripper', 8 * 3600 + 30))).toBe('(60, 20)');
  expect(lies(r, 'O7', 30)).toBe('Conveyor1');
});

test('a story that waits for the arm to say a state it never goes into is stuck there, and told what it does instead', () => {
  const r = arm('PartIsStored', (s) => s.replaceAll('weight: 12', 'weight: 40'));
  expect(said(r)).toEqual([]);
  expect(r.stuck.map((s) => [s.line, s.since - picked(r), s.now])).toEqual([['Arm1 -> Holding -> Warehouse', 1, 'Arm1 is Aborted since 8:00 + 2s: weight > maxLoad (40 kg > 25 kg)']]);
});

test('what the arm says is what it is: a value the story gives that the arm does not say is waited for', () => {
  const r = arm('PartIsTooHeavy', (s) => s.replace('Aborted(reason: Arm1.reason)', 'Aborted(reason: nothingThere)'));
  expect(r.stuck.map((s) => s.line)).toEqual(['Arm1 -> Aborted(reason: nothingThere) -> Warehouse']);
});

test('a story that waits while the arm does something it never stops doing is stuck there', () => {
  const r = arm('PartIsTooHeavy', (s) => s.replace('Arm1 -> Aborted(reason: Arm1.reason) -> Warehouse', 'Arm1 does Aborted'));
  expect(r.stuck.map((s) => [s.story, s.line])).toEqual([['StorePart', 'Arm1 does Aborted']]);
});

test('states, the steps that go into one, and what a story says of them are checked before the run', () => {
  const files = besides(allFiles, '../src/models/arm-cell/scenarios/');
  const broken = (from: string, to: string) => compile({ scenarioFile: 'part-is-stored.pulse', files: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, text.replace(from, to)])) }, 'PartIsStored')
    .problems.filter((p) => p.kind === 'error').map((p) => p.detail);
  expect(broken('      Holding;\n    }', '      Hold;\n    }')).toContainEqual('RobotArm has no state Hold; it has Idle, Picking, Holding, Placing, Aborted, Releasing, GoingHome');
  expect(broken('on Pick(at, weight) => Picking(at, weight);', 'on Pick(at, weight) => Picking(at);')).toContainEqual('Picking takes spot, weight; given 1');
  expect(broken('Arm1 does Placing', 'Arm1 does Dancing')).toContainEqual('RobotArm has no state Dancing; it has Idle, Picking, Holding, Placing, Aborted, Releasing, GoingHome');
  expect(broken('Arm1 -> Idle -> Warehouse', 'Arm1 -> Placed -> Warehouse')).toContainEqual('message Placed is not defined');
  expect(broken('reason = none;', 'mode = Idle;')).toContainEqual('mode = Idle: a step that names a state goes into it (Idle;)');
  expect(broken('on Reset() => GoingHome;', 'on Reset(how) => GoingHome;')).toContainEqual('Reset carries nothing; named 1');
  expect(broken('on Pick(at, weight) => Picking(at, weight);', 'on Pick(gripper, weight) => Picking(gripper, weight);')).toContainEqual("gripper is RobotArm's own field: give the value another name");
  expect(broken('in Picking(spot: Spot, weight: kg)', 'in Picking(reason: Spot, weight: kg)')).toContainEqual("reason is RobotArm's own field: give the value another name");
});

test('the formatter keeps states, a step that goes into one, and a line that waits while a device does something', () => {
  const device = 'device A {\n  in Idle {\n    on Pick(at) => Picking(at);\n  }\n  in Picking(at: Spot) {\n    if x then { Aborted; }\n    Idle;\n  }\n}\n';
  expect(formatPulse(device)).toBe(device);
  const story = 'story S at 0s {\n  W -> Pick(at: C1) -> Arm1\n  Arm1 does Picking\n  Arm1 -> Holding -> W\n}\n';
  expect(formatPulse(story)).toBe(story);
});

// The battery: `until`, an action called from its states, `on` with several steps, and the world's frequency.
const battery = (scenario: string, patch?: (source: string) => string) => runModel('site-battery/scenarios/the-evening-peak.pulse', scenario, patch);
const h = (hours: number) => hours * 3600;
// MWh and MW, from the base units (MW and seconds).
const level = (r: ReturnType<typeof arm>, hours: number) => [baseOf(fieldAt(r, 'Battery1', 'charge', h(hours)))! / 3600, baseOf(fieldAt(r, 'Battery1', 'power', h(hours)))!].map((v) => Math.round(v * 1e5) / 1e5);

test('the battery gives what it is asked as fast as its power can change; a new setpoint while it discharges keeps it discharging', () => {
  const r = battery('TheBatteryLastsTheEvening');
  expect(errors(r)).toEqual([]);
  expect(said(r)).toEqual([]);
  expect(r.stuck).toEqual([]);
  expect(r.transitions).toEqual([]);
  // 0.2 MW/s: 2 MW after 10 s, of which 1 MWh·s less than at once.
  expect([17, 17 + 5 / 3600, 18.5, 20, 20.1].map((t) => level(r, t))).toEqual([[5.4, 0], [5.39931, 1], [2.40278, 2], [0.90208, 1], [0.90139, 0]]);
  expect(r.actions.map((a) => [a.action, a.start.time / 3600, a.end && a.end.time / 3600])).toEqual([['Discharging', 17, 20], ['Standby', 20, undefined]]);
});

test('at its lowest charge the battery is Empty by itself, at the moment it gets there, and says so', () => {
  const r = battery('TheBatteryRunsOut');
  expect(said(r)).toEqual([]);
  expect(r.transitions).toEqual([]);
  // (5.4 MWh - 0.6 MWh) / 2 MW = 2.4 h, and 5 s for the ramp.
  expect(r.messages.map((m) => [m.type, m.time - h(17)])).toEqual([['Setpoint', 0], ['Empty', h(2.4) + 5], ['Setpoint', h(3)]]);
  expect(r.events.find((e) => e.kind === 'transition')?.label).toBe('Battery1: drained: charge <= chargeLimits.min (0.6 MWh <= 0.6 MWh) · Battery1 is Empty');
  expect([18, 19.5, 20.4].map((t) => level(r, t))).toEqual([[3.40278, 2], [0.6, 0], [0.6, 0]]);
});

test('an empty battery told to charge charges, and does not stop at once at its lowest charge', () => {
  // The last Setpoint(0) of the file is TheBatteryRunsOut's.
  const r = battery('TheBatteryRunsOut', (s) => s.replace(/Setpoint\(0\)(?![\s\S]*Setpoint\(0\))/, 'Setpoint(-1)'));
  expect(said(r)).toEqual([]);
  expect(r.actions.map((a) => a.action)).toEqual(['Discharging', 'Empty', 'Charging']);
  expect(level(r, 20.5)).toEqual([1.09931, -1]);
});

test('a story that expects the battery to last is told when it ran out, and why', () => {
  const r = battery('TheBatteryLastsTheEvening', (s) => s.replace('Setpoint(1)', 'Setpoint(2)'));
  expect(said(r)).toEqual([]);
  expect(r.stuck.map((s) => [s.line, s.now])).toEqual([['Battery1 -> Standby -> SiteController', 'Battery1 is Empty since 19:24 + 5s: drained: charge <= chargeLimits.min (0.6 MWh <= 0.6 MWh)']]);
  // A story waits for it: it is not reported as unexpected.
  expect(r.transitions).toEqual([]);
});

test('a device that goes into a state by itself, with no story waiting for it, is reported', () => {
  const r = battery('TheBatteryRunsOut', (s) => s.replace('      Battery1 does Discharging\n      Battery1 -> Empty -> SiteController\n', ''));
  expect(r.transitions.map((t) => [t.entity, show(t.from), show(t.to), t.time - h(17), t.problems])).toEqual([
    ['Battery1', 'Discharging', 'Empty', h(2.4) + 5, ['goes there by itself (drained: charge <= chargeLimits.min (0.6 MWh <= 0.6 MWh)), and no story waits for it (Battery1 does Discharging, or Battery1 -> Empty -> …)']],
  ]);
});

test('balancing, the battery gives and takes with the frequency by itself, within the band it was asked for', () => {
  const r = runModel('site-battery/scenarios/the-frequency-drops.pulse', 'ThePlantTrips');
  expect(errors(r)).toEqual([]);
  expect(said(r)).toEqual([]);
  expect(r.transitions).toEqual([]);
  // 49.8 Hz: all of the 2 MW, after 10 s; 49.9 Hz: half of it.
  expect([9.3, 9 + 20 / 60 + 5 / 3600, 9 + 21 / 60, 9.5, 9.75].map((t) => level(r, t))).toEqual([[3, 0], [2.99931, 1], [2.96944, 2], [2.80208, 1], [2.71806, 0]]);
  // Above 50 Hz it takes, down to the band's least.
  const high = runModel('site-battery/scenarios/the-frequency-drops.pulse', 'ThePlantTrips', (s) => s.replace('frequency: 49.8;', 'frequency: 50.3;').replace('Balance(-2 MW..2 MW)', 'Balance(-1 MW..2 MW)'));
  expect(level(high, 9 + 21 / 60)[1]).toBe(-1);
});

test('told to discharge while it still charges, near full, it is cut at its capacity and goes on to discharge', () => {
  // 5.99 MWh: by 17:00 + 21s it has taken 0.00889 MWh, and the 0.00111 MWh left it takes while its power comes up from -2 MW.
  const r = battery('TheBatteryRunsOut', (s) => s.replaceAll('charge: 5.4;\n    }\n\n    story Evening at 17:00 {\n      SiteController -> Setpoint(2) -> Battery1\n      Battery1 does Discharging', 'charge: 5.99;\n    }\n\n    story Evening at 17:00 {\n      SiteController -> Setpoint(-2) -> Battery1\n      wait 20s;\n      SiteController -> Setpoint(2) -> Battery1\n      Battery1 does Discharging'));
  expect(r.violations).toEqual([]);
  expect(r.actions.map((a) => a.action)).toEqual(['Charging', 'Discharging', 'Empty']);
  // It touches its capacity, its power is cut to zero there, and comes up from zero.
  const highest = Math.max(...[...Array(40).keys()].map((k) => level(r, 17 + k / 3600)[0]));
  expect(highest).toBeLessThanOrEqual(6);
  expect(highest).toBeGreaterThan(5.9999);
  expect(level(r, 17 + 60 / 3600)[1]).toBe(2);
});

test('balancing at its lowest charge it holds there, and still takes when the frequency is high', () => {
  const r = runModel('site-battery/scenarios/the-frequency-drops.pulse', 'ThePlantTrips', (s) => s.replace('charge: 3;', 'charge: 0.65;').replace('frequency: 49.9;', 'frequency: 50.2;'));
  expect(r.violations).toEqual([]);
  // 0.05 MWh at 2 MW lasts 90 s: it is drained before 9:22, and the frequency goes up then.
  expect(at(r, 'Battery1', 'mode', h(9 + 21 / 60 + 50 / 3600))).toBe('Balancing');
  expect(level(r, 9 + 21 / 60 + 50 / 3600)).toEqual([0.6, 0]);
  expect(level(r, 9 + 25 / 60)[1]).toBe(-2);
});

test('asked to balance, it balances whatever it was doing: while it discharges, and when it is empty', () => {
  const r = battery('TheBatteryRunsOut', (s) => s.replaceAll('    story PeakEnds at 20:00 {\n      SiteController -> Setpoint(0) -> Battery1', '    story PeakEnds at 20:00 {\n      SiteController -> Balance(-2 MW..2 MW) -> Battery1'));
  expect(errors(r)).toEqual([]);
  expect(r.actions.map((a) => a.action)).toEqual(['Discharging', 'Empty', 'Balancing']);
  const busy = battery('TheBatteryLastsTheEvening', (s) => s.replace('SiteController -> Setpoint(1) -> Battery1', 'SiteController -> Balance(-2 MW..2 MW) -> Battery1'));
  expect(at(busy, 'Battery1', 'mode', h(19))).toBe('Balancing');
});

test('the band is for balancing only: a setpoint after it goes up to what the battery can give', () => {
  const r = runModel('site-battery/scenarios/the-frequency-drops.pulse', 'ThePlantTrips', (s) => s.replace('SiteController -> Setpoint(0) -> Battery1', 'SiteController -> Setpoint(3) -> Battery1'));
  expect(at(r, 'Battery1', 'mode', 10 * 3600 + 60)).toBe('Discharging');
  expect(level(r, 10 + 1 / 60)[1]).toBe(3);
});

test('the actions a state calls, and the states they go into, are checked before the run', () => {
  const files = besides(allFiles, '../src/models/site-battery/scenarios/');
  const broken = (from: string, to: string) => compile({ scenarioFile: 'the-evening-peak.pulse', files: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, text.replace(from, to)])) }, 'TheBatteryRunsOut')
    .problems.filter((p) => p.kind === 'error').map((p) => p.detail);
  expect(broken('until filled { approach(setpoint); }', 'until filled { approaches(setpoint); }')).toContainEqual('Battery has no action approaches; it has approach, follow');
  expect(broken('until filled { approach(setpoint); }', 'until filled { approach(setpoint); wait 1s; }')).toContainEqual("wait 1s: an until's steps are done in each dt, and only change values (x = …, let, if, or an action that does only these)");
  expect(broken('follow(asked);\n      on Balance', 'follow();\n      on Balance')).toContainEqual('follow takes asked; given 0');
  expect(broken('          Discharging;\n        } else if', '          Discharge;\n        } else if')).toContainEqual('Battery has no state Discharge; it has Standby, Discharging, Charging, Balancing, Empty, Full');
});

test('a person stops the arm in any state: it stays where it has got to, with the part in the gripper, and the warehouse hears nothing of it', () => {
  const r = runModel('arm-cell/scenarios/arm-is-stopped.pulse', 'PartIsTakenOut');
  expect(errors(r)).toEqual([]);
  expect(said(r)).toEqual([]);
  expect(r.stuck).toEqual([]);
  expect(r.violations).toEqual([]);
  expect(armSaid(r)).toEqual([['Pick', 0], ['Holding', 6], ['Place', 7], ['Stop', 8], ['Reset', 10]]);
  expect(show(positionOf(r, 'Arm1.gripper', picked(r) + 9))).toBe('(80, 26.667)');
  expect(lies(r, 'O7', 8.5)).toBe('Arm1.gripper');
  // Taken out by hand, it is in the cell no more; the warehouse knows from the button.
  expect(lies(r, 'O7', 9.5)).toBe('none');
  expect(show(r.views.at(-1)!.state.get('P7')!.fields.at)).toBe('none');
  expect(at(r, 'Arm1', 'mode', r.until)).toBe('Idle');
});

test('a stopped arm puts the part down where a person says, and stays stopped until it is reset', () => {
  const r = runModel('arm-cell/scenarios/arm-is-stopped.pulse', 'PartIsReleased');
  expect(errors(r)).toEqual([]);
  expect(said(r)).toEqual([]);
  expect(r.stuck).toEqual([]);
  expect(r.violations).toEqual([]);
  expect(r.actions.filter((a) => a.device === 'Arm1').map((a) => [a.action, a.start.time - picked(r)])).toEqual([['Picking', 0], ['Holding', 6], ['Placing', 7], ['Aborted', 8], ['Releasing', 9], ['Aborted', 15], ['GoingHome', 16], ['Idle', 19]]);
  expect(lies(r, 'O7', 13)).toBe('Conveyor1');
  expect(lies(r, 'O7', 16)).toBe('none');
});

const cracks = (scenario: string, patch?: (source: string) => string) => runModel('arm-cell/scenarios/the-pipe-cracks.pulse', scenario, patch);

test('a fault comes when the scenario says, in any state: the part falls where the gripper is, and the device finds out with its on', () => {
  const r = cracks('ArmFindsOut');
  expect(errors(r)).toEqual([]);
  expect(said(r)).toEqual([]);
  expect(r.stuck).toEqual([]);
  expect(r.violations).toEqual([]);
  expect(r.events.find((e) => e.label.startsWith('Arm1 does pipeCracks'))!.label).toBe('Arm1 does pipeCracks · O7 falls at (80, 26.667), in no node · Arm1 is Aborted');
  // The switch stops it at once, mid-move, over the part.
  expect(at(r, 'Arm1', 'mode', picked(r) + 8.5)).toBe('Aborted');
  expect(at(r, 'Arm1', 'reason', picked(r) + 8.5)).toBe('suctionLost');
  expect(show(positionOf(r, 'Arm1.gripper', picked(r) + 8.5))).toBe('(80, 26.667)');
  expect(show(r.views.at(-1)!.state.get('P7')!.fields.at)).toBe('none');
});

test('an arm without the vacuum switch does not find out: it puts nothing down, and the warehouse writes the part onto the slot', () => {
  const r = cracks('NobodyFindsOut');
  expect(errors(r)).toEqual([]);
  expect(r.stuck).toEqual([]);
  expect(r.violations.map((v) => [v.constraint, v.detail])).toEqual([['Detach', 'Arm1 puts down RealPart at gripper, which is none']]);
  expect(at(r, 'Arm1', 'mode', r.until)).toBe('Idle');
  expect(show(r.views.at(-1)!.state.get('P7')!.fields.at)).toBe('R2S4');
  expect(at(r, 'O7', 'location', r.until)).toBe('(80, 26.667)');
});

test('a fault is not done by the device, and does not move it into a state', () => {
  const called = cracks('ArmFindsOut', (s) => s.replace('in GoingHome {', 'in GoingHome {\n        pipeCracks();'));
  expect(errors(called)).toEqual(['pipeCracks is a fault of RobotArm: it is not done by RobotArm, and comes when a scenario says (… does pipeCracks)']);
  const goes = cracks('ArmFindsOut', (s) => s.replace('suction = false;', 'suction = false;\n        Aborted;'));
  expect(errors(goes)).toEqual(['Aborted: a fault does not move RobotArm into a state; it changes what there is, and the device finds out with an on (on pipeCracks() => Aborted;)']);
  const onAction = cracks('ArmFindsOut', (s) => s.replace('on pipeCracks() =>', 'on takeOut(part) =>'));
  expect(errors(onAction)).toContain('takeOut is not a message');
});

test('a device that stands in the system says what it knows, and is checked like a module', () => {
  const knows = (patch?: (s: string) => string) => arm('PartIsStored', patch).model.problems.filter((p) => ['must-know', 'error', 'indirect'].includes(p.kind)).map((p) => `${p.subject}: ${p.detail}`);
  expect(knows()).toEqual([]);
  // The camera knows parts only by their codes.
  expect(knows((s) => s.replace('knows: Cameras, id Part, id Spot;', 'knows: Cameras, id Spot;'))).toEqual(['QrCamera: must know id Part: QrCamera.part, PartArrived, Cameras speaks of it (PartArrived)']);
  expect(knows((s) => s.replace('    knows: Floor, Arms;\n    // How far', '    knows: Arms;\n    // How far'))).toEqual(['RobotArm: must know Floor: in Picking(spot), in Placing(spot), in Releasing(spot)', 'RobotArm: must know id Spot: Pick, Place, Release, Arms speaks of it (Pick, Place, Release)']);
  // One that is still in a knowledge block is known by whoever knows the block.
  expect(knows((s) => s.replace('    message Aborted { reason: Reason; }\n  }', '    message Aborted { reason: Reason; }\n    device Gauge { knows: Floor; }\n  }'))).toEqual(['Gauge: knows what it knows, and is in knowledge Arms: a device that says what it knows stands in the system, beside the modules']);
});

test("an entity declared in a module is the module's own: others know it by id, and one that uses it whole is a border to judge", () => {
  // A made-up record of the warehouse's, for the test.
  const own = (s: string) => s.replace('writes: Part; }', 'writes: Part; entity Plan { slot: id Spot; } }');
  const knows = (patch: (s: string) => string) => arm('PartIsStored', (s) => patch(own(s))).model.problems.filter((p) => ['must-know', 'error', 'indirect'].includes(p.kind)).map((p) => `${p.subject}: ${p.detail}`);
  expect(knows((s) => s)).toEqual([]);
  // Its id is like any id: whoever speaks of it says so.
  expect(knows((s) => s.replace('    message Holding;\n', '    message Holding;\n    message Planned { plan: id Plan; }\n'))).toEqual(['RobotArm: must know id Plan: Arms speaks of it (Planned)', 'Operator: must know id Plan: Arms speaks of it (Planned)', 'Arms: does not know id Plan, but uses it: Planned.plan']);
  expect(knows((s) => s.replace('    message Holding;\n', '    message Holding;\n    message Planned { plan: Plan; }\n'))).toEqual(["Arms: uses what is Warehouse's own: Planned.plan is Plan"]);
  expect(knows((s) => s.replace('knows: Cameras, id Part, id Spot;', 'knows: Cameras, Warehouse, id Part, id Spot;'))).toEqual(["QrCamera: knows Warehouse, which is Warehouse's own: others know its things by id (id Plan), or it is shared in knowledge"]);
  expect(() => arm('PartIsStored', (s) => s.replace('writes: Part; }', 'writes: Part; message Plan; }'))).toThrow('a message is said between parties: declare it in the knowledge both know');
});
