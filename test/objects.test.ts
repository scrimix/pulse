// Objects: physical things of the world, that lie at a point or on a carrier; a node is the system's name for an area of the floor.
import { expect, test } from 'vitest';
import { locationAt, positionOf } from '../src/core/runtime';
import { show } from '../src/core/values';
import { runModel } from './helpers';

const arm = (scenario: string, patch?: (source: string) => string) => runModel('arm-cell/scenarios/part-is-stored.pulse', scenario, patch);
const errors = (r: ReturnType<typeof arm>) => r.model.problems.filter((p) => p.kind === 'error').map((p) => p.detail);
const end = (r: ReturnType<typeof arm>, id: string) => show(locationAt(r, id, r.until));
const picked = (r: ReturnType<typeof arm>) => r.messages.find((m) => m.type === 'Pick')!.time;
const put = 'detach (RealPart at gripper) into spot;';

test('an object put in a node lies at its point; its location is the node whose area it lies in', () => {
  const r = arm('PartIsTooHeavy');
  expect(errors(r)).toEqual([]);
  expect(show(r.views.at(-1)!.state.get('O7')!.fields.location)).toBe('(0, 0)');
  expect(end(r, 'O7')).toBe('Conveyor1');
});

test('the area a node names is around its point: a part put down in it is in that node, one put down outside any is in none', () => {
  const inArea = arm('PartIsStored', (s) => s.replace(put, `move gripper to (point(spot)[0] + 15, point(spot)[1] - 10) over 1s; ${put}`));
  expect(end(inArea, 'O7')).toBe('R2S4');
  const between = arm('PartIsStored', (s) => s.replace(put, `move gripper to base over 1s; ${put}`));
  expect(end(between, 'O7')).toBe('none');
  expect(between.hops.map((h) => [h.from, h.to])).toEqual([]);
});

test('the code on a label is an id: it can name a record that is made later, in a story', () => {
  const r = arm('PartIsStored');
  expect(show(r.views[0].state.get('O7')!.fields.code)).toBe('P7');
});

test('an object lies at a point or on an element: putting it on a node is an error that says so', () => {
  const onNode = () => arm('PartIsStored', (s) => s.replace(put, 'let part = RealPart at gripper;\n        part.location = spot;'));
  expect(onNode).toThrow('part.location = spot: O7 is an object, and lies at a point, or on an element or a carrier; R2S4 is a name for an area: point(R2S4)');
  const onElement = () => arm('PartIsStored', (s) => s.replace('attach part to gripper;', 'part.location = gripper;'));
  expect(onElement).toThrow('part.location = gripper: an object is attached to an element: attach part to gripper;');
  const notMine = () => arm('PartIsStored', (s) => s.replace('attach part to gripper;', 'attach part to spot;'));
  expect(notMine).toThrow('attach part to spot: spot is no element of Arm1');
});

test('an object is the world\'s: it is declared outside knowledge, it has a place already, and only an object lies somewhere', () => {
  const inKnowledge = () => arm('PartIsStored', (s) => s.replace('  object RealPart { code: id Part; weight: kg; }\n', '').replace('    node Spot;', '    node Spot;\n    object RealPart { code: id Part; weight: kg; }'));
  expect(inKnowledge).toThrow("an object is the world's, not knowledge");
  const located = () => arm('PartIsStored', (s) => s.replace('object RealPart {', 'object RealPart located {'));
  expect(located).toThrow('an object has a place already');
  const record = arm('PartIsStored', (s) => s.replace('let part = RealPart at spot;', 'let part = Part at spot;'));
  expect(errors(record)).toContainEqual(expect.stringContaining('Part is no object; only an object lies somewhere'));
});

test('an element is a point of a device, relative to its base: what is attached to it follows it, also when the base moves', () => {
  const r = arm('PartIsStored');
  // The gripper takes the part on Conveyor1, at (0, 0), and brings it to the base.
  expect(show(positionOf(r, 'O7', picked(r) + 4.5))).toBe('(30, 10)');
  expect(show(locationAt(r, 'O7', picked(r) + 4.5))).toBe('Arm1.gripper');
  expect(r.hops.map((h) => [h.thing, h.from, h.to, h.device])).toEqual([['O7', 'Conveyor1', 'R2S4', 'Arm1']]);
  // A base that moves takes the gripper along, and the part in it.
  const moved = arm('PartIsStored', (s) => s.replace('attach part to gripper;', 'attach part to gripper;\n        move base to (60, 60) over stroke;'));
  expect(show(positionOf(moved, 'Arm1.gripper', picked(moved) + 6))).toBe('(0, 40)');
  expect(show(positionOf(moved, 'O7', picked(moved) + 6))).toBe('(0, 40)');
});

test('an arm sent further than its gripper gets breaks WithinReach, and nothing stops it', () => {
  const r = arm('PartIsStored', (s) => s.replace('reach: 80;', 'reach: 60;'));
  expect(r.violations.map((v) => v.constraint)).toEqual(['WithinReach', 'WithinReach']);
  expect(show(locationAt(r, 'O7', r.until))).toBe('R2S4');
});

test('the attach rule: a gripper that closes away from the part does not take it, and the run says so; nothing is put right', () => {
  expect(arm('PartIsStored').violations).toEqual([]);
  const r = arm('PartIsStored', (s) => s.replace('attach part to gripper;', 'move gripper to (point(spot)[0] + 12, point(spot)[1]) over 1s;\n        attach part to gripper;'));
  expect(r.violations.map((v) => [v.constraint, v.key, v.detail])).toEqual([
    ['Attach', 'O7', 'Arm1.gripper closes 12 from O7, and does not take it'],
    ['Detach', 'Arm1', 'Arm1 puts down RealPart at gripper, which is none'],
  ]);
  expect(end(r, 'O7')).toBe('Conveyor1');
});

test('the detach rule: what the gripper holds lies where the gripper is; put down outside the spot it was put into, the run says so', () => {
  const r = arm('PartIsStored', (s) => s.replace('detach (RealPart at gripper) into spot;', 'move gripper to (point(spot)[0], point(spot)[1] - 20) over 1s;\n        detach (RealPart at gripper) into spot;'));
  expect(r.violations.map((v) => [v.constraint, v.key, v.detail])).toEqual([['Detach', 'O7', 'Arm1.gripper puts O7 down at (120, 20), in no node, not into R2S4']]);
  expect(show(r.views.at(-1)!.state.get('O7')!.fields.location)).toBe('(120, 20)');
  expect(r.events.some((e) => e.label.includes('O7 put down at (120, 20), in no node'))).toBe(true);
});

// A stack in the slot, for the tests: a thing put down where it lies goes onto it.
const stacked = (s: string) => s
  .replace('  object RealPart { code: id Part; weight: kg; }\n', '  object RealPart { code: id Part; weight: kg; }\n  object Stack carries RealPart;\n  object Package = RealPart | Stack;\n')
  .replace('RealPart O7 { code: P7; weight: 12; }', 'RealPart O7 { code: P7; weight: 12; }\n    Stack S1 in R2S4;');

test('one of several object kinds is a union, like an enum of kinds: `Package at x` is whichever of them lies there', () => {
  const r = arm('PartIsStored', (s) => stacked(s).replaceAll('RealPart at spot', 'Package at spot'));
  expect(errors(r)).toEqual([]);
  expect(r.hops.map((h) => [h.thing, h.from, h.to])).toEqual([['O7', 'Conveyor1', 'R2S4']]);
  // A thing is always one of them: there is no package that is none of these.
  expect(errors(arm('PartIsStored', (s) => stacked(s).replace('Stack S1 in R2S4;', 'Package S1 in R2S4;')))).toContain('S1 is a Package, which is one of RealPart, Stack: say which');
  expect(errors(arm('PartIsStored', (s) => stacked(s).replace('RealPart | Stack;', 'RealPart | Part;')))).toContain('Package is one of RealPart, Part, and Part is no object');
  // Of records too: the warehouse's record is one of its kinds of record, never a thing on the floor.
  expect(errors(arm('PartIsStored', (s) => s.replace('    message PartRemoved', '    entity Batch { size: Number; }\n    entity Lot = Part | Batch;\n    message PartRemoved')))).toEqual([]);
  expect(errors(arm('PartIsStored', (s) => s.replace('    message PartRemoved', '    entity Lot = Part | RealPart;\n    message PartRemoved')))).toContain('Lot is one of Part, RealPart, and RealPart is no entity: a record is one of records');
});

test('a thing put down where something lies that carries it lies on that thing, and goes where it goes', () => {
  const r = arm('PartIsStored', stacked);
  expect(errors(r)).toEqual([]);
  expect(r.events.find((e) => e.label.includes('put down'))!.label).toContain('O7 put down on S1 at (120, 40), in R2S4');
  expect(show(r.views.at(-1)!.state.get('O7')!.fields.location)).toBe('S1');
  // Its node is the node of what it lies on.
  expect(r.hops.map((h) => [h.thing, h.from, h.to])).toEqual([['O7', 'Conveyor1', 'R2S4']]);
  // Nothing that carries it: it lies at the point.
  const plain = arm('PartIsStored', (s) => stacked(s).replace('object Stack carries RealPart;', 'object Stack;'));
  expect(show(plain.views.at(-1)!.state.get('O7')!.fields.location)).toBe('(120, 40)');
});

test('an element holds only what it carries: a gripper for parts closes on a stack, does not take it, and the run says so', () => {
  const r = arm('PartIsStored', (s) => stacked(s)
    .replace('element gripper;', 'element gripper carries RealPart;')
    .replace('let part = RealPart at spot;', 'let part = Stack at spot;')
    .replace('Stack S1 in R2S4;', 'Stack S1 in Conveyor1;'));
  expect(errors(r)).toEqual([]);
  expect(r.violations.find((v) => v.constraint === 'Attach')!.detail).toBe('Arm1.gripper closes on S1, a Stack, and does not take it: it takes RealPart');
  expect(end(r, 'S1')).toBe('Conveyor1');
});

test('several things in one place lie one on another: the one put down last is on top, and is the one taken', () => {
  const r = arm('PartIsStored', (s) => s
    .replace('RealPart O7 { code: P7; weight: 12; }', 'RealPart O7 { code: P7; weight: 12; }\n    RealPart O8 { code: P7; weight: 5; }')
    .replace('      Olaf does put(O7, Conveyor1)\n', '      Olaf does put(O8, Conveyor1)\n      Olaf does put(O7, Conveyor1)\n'));
  expect(errors(r)).toEqual([]);
  expect(r.hops.map((h) => [h.thing, h.from, h.to])).toEqual([['O7', 'Conveyor1', 'R2S4']]);
  expect(end(r, 'O8')).toBe('Conveyor1');
});

test('only the world and devices touch an object: a record, a message or a module that names one, even by id, is an error', () => {
  const said = (detail: string) => `${detail}, a thing on the floor: only the world and devices touch it`;
  expect(errors(arm('PartIsStored', (s) => s.replace('entity Part { weight: kg; at: id Spot?; }', 'entity Part { weight: kg; at: id Spot?; held: id RealPart?; }'))).join('\n')).toContain(said('Part.held is id RealPart'));
  expect(errors(arm('PartIsStored', (s) => s.replace('message PartArrived { part: id Part; }', 'message PartArrived { part: id Part; seen: List<RealPart>; }'))).join('\n')).toContain(said('PartArrived.seen is RealPart'));
  expect(errors(arm('PartIsStored', (s) => s.replace('module Warehouse { knows: Floor, Parts,', 'module Warehouse { knows: id RealPart, Floor, Parts,'))).join('\n')).toContain(said('Warehouse knows id RealPart'));
  // A device does: the camera reads the label of what lies in its view.
  expect(errors(arm('PartIsStored'))).toEqual([]);
});
