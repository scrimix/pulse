import { describe, expect, test } from 'vitest';
import { stateAt } from '../src/core/sim';
import { parsePulse, parseScenarios } from '../src/language/parser';
import { runFurnitureScenario } from '../src/models/furnitureScenario';
import { assertKnowledgeBoundaries } from '../src/language/knowledge';
import source from '../src/models/furniture-line.pulse?raw';
import scenarioSource from '../src/models/furniture-line.scenario.pulse?raw';
import seedSource from '../src/models/furniture-line.seed.json?raw';

const system = parsePulse(source);
const scenarios = parseScenarios(scenarioSource);
const seed: unknown = JSON.parse(seedSource);
const runScenario = (fixture = seed, document = scenarios) => runFurnitureScenario(system, document.scenarios[0], fixture);

describe('furniture scenario messages', () => {
  test('a relative send follows the actual delivery and records it as the cause', () => {
    const run = runScenario();
    const first = (type: string) => run.trace.find((event) => event.message?.type === type)!;
    expect(first('FeedWarehouse')).toMatchObject({ time: 1.23, cause: first('PartArrived').id,
      message: { from: 'Warehouse', to: 'WarehouseRobot1', payload: { part: 'Right01', section: 'rackFeed' } } });
    expect(first('PartOnWarehouseFeed').message).toMatchObject({ from: 'WarehouseRobot1', to: 'rackFeed' });
    expect(first('StorePart')).toMatchObject({ cause: first('WarehouseFeedReady').id, message: { to: 'WarehouseRobot1' } });
    expect(stateAt(run, 1.21).state.Right01.location).toEqual({ source: 'mll' });
    expect(stateAt(run, 1.3).state.Right01.location).toEqual({ device: 'WarehouseRobot1' });
    expect(stateAt(run, 1.4).state.Right01.location).toEqual({ section: 'rackFeed', position: 'entry' });
    expect(stateAt(run, 1.55).state.Right01.location).toEqual({ slot: 'R1S2' });
  });

  test('the busy transfer breaks capacity at the delivered command', () => {
    const blocked = JSON.parse(seedSource);
    blocked.states.ShiftInProgress.packages.P2 = { section: 'rackFeed', position: 'end', parts: [] };
    const run = runScenario(blocked);
    const [violation] = run.violations;
    expect(violation).toMatchObject({ constraint: 'OnePackagePerSection', entities: ['rackFeed', 'P2', 'Right01'], start: 1.37 });
    expect(run.trace[violation.startEvent].message).toMatchObject({ type: 'PartOnWarehouseFeed', to: 'rackFeed', payload: { part: 'Right01' } });
    const snapshot = stateAt(run, violation.start).state;
    expect(snapshot.Right01.location).toMatchObject({ section: 'rackFeed' });
    expect(snapshot.P2.location).toMatchObject({ section: 'rackFeed' });
  });

  test('the same seed delivers the same part IDs and times on repeated runs', () => {
    const arrivals = () => runScenario().trace
      .filter((event) => event.message?.type === 'PartArrived')
      .map((event) => ({ time: event.time, source: event.message?.from, payload: event.message?.payload }));
    const expected = arrivals();
    expect(expected).toMatchObject([
      { time: 1.2, source: 'mll', payload: { part: 'Right01' } },
      { time: 1.65, source: 'mll', payload: { part: 'Top01' } },
      { time: 2.1, source: 'mll', payload: { part: 'Left01' } },
    ]);
    expect(arrivals()).toEqual(expected);
  });

  test('a chariot cannot drive to a zone outside its rail', () => {
    const invalid = parseScenarios(scenarioSource.replace('EnableChariot(stop: zone1)', 'EnableChariot(stop: zone4)'));
    expect(() => runScenario(seed, invalid)).toThrow("zone4 is not on chariot's rail");
  });

  test('changing a device duration shifts the reaction without editing the script', () => {
    const changed = JSON.parse(seedSource);
    changed.devices.rackFeed.travelSeconds = 0.23;
    const run = runScenario(changed);
    expect(run.trace.find((event) => event.message?.type === 'WarehouseFeedReady')?.time).toBe(1.6);
  });

  test('removing the robot handoff leaves the parts at MLL', () => {
    const withoutFeed = parseScenarios(scenarioSource.replace(/    on mll -> PartArrived[^\n]*\n[^\n]*\n/, ''));
    const run = runScenario(seed, withoutFeed);
    expect(run.trace.some((event) => event.message?.type === 'PartArrived' && event.message.from === 'mll')).toBe(true);
    expect(run.trace.some((event) => event.message?.type === 'WarehouseFeedReady')).toBe(false);
    expect(stateAt(run, run.until).state.Right01.location).toEqual({ source: 'mll' });
    expect(run.violations).toEqual([]);
  });

  test('a script cannot address a robot that is absent from the seed', () => {
    const unknown = parseScenarios(scenarioSource.replace('section: rackFeed) -> WarehouseRobot1;', 'section: rackFeed) -> noSuchRobot;'));
    expect(() => runScenario(seed, unknown)).toThrow('unknown receiver noSuchRobot');
  });

  test('a reaction reports a reference to an unbound payload variable', () => {
    const invalid = parseScenarios(scenarioSource.replace('FeedWarehouse(part: $part', 'FeedWarehouse(part: $other'));
    expect(() => runScenario(seed, invalid)).toThrow('unbound message value $other');
  });

  test('the warehouse receives the matching attributes from the catalog without the set or milling layout', () => {
    expect(scenarios.scenarios.map(({ name }) => name)).toEqual(['FurnitureLineShift']);
    const run = runScenario();
    const spec = run.trace.find((event) => event.message?.type === 'ComponentSpec')!;
    const needs = run.trace.filter((event) => event.message?.type === 'NeedComponent');
    expect(spec.message?.payload).toMatchObject({ set: 'Cabinet600', millingLayout: 'Cabinet600Left' });
    expect(needs).toHaveLength(3);
    expect(needs[0]).toMatchObject({ cause: spec.id, message: { to: 'Warehouse', payload: { request: 'PickLeft', blank: { lining: { side: 'left' } } } } });
    for (const { message } of needs) expect(Object.keys(message?.payload as object)).toEqual(['request', 'blank']);
  });

  test('rejects direct and nested set knowledge in a warehouse message declaration', () => {
    const direct = source.replace('message NeedComponent { field request:', 'message NeedComponent { field set: SetSpecId; field request:');
    expect(() => assertKnowledgeBoundaries(parsePulse(direct))).toThrow('Warehouse cannot receive NeedComponent.set (SetSpecId)');
    const nested = source.replace('message NeedComponent {', 'type Envelope { field spec: RequiredComponent; }\n  message NeedComponent { field details: Envelope;');
    expect(() => assertKnowledgeBoundaries(parsePulse(nested))).toThrow('Warehouse cannot receive NeedComponent.details (Envelope)');
  });

  test('a scenario cannot relabel a captured set ID as a warehouse request ID', () => {
    const invalid = parseScenarios(scenarioSource
      .replace('ComponentSpec(request: $request, blank: $blank)', 'ComponentSpec(set: $set, blank: $blank)')
      .replace('NeedComponent(request: $request', 'NeedComponent(request: $set'));
    expect(() => runScenario(seed, invalid)).toThrow('$set carries SetSpecId but NeedComponent.request expects RetrievalId');
  });

  test('palletization waits for all three stored parts and dispatches the specified packing order', () => {
    const variant = parseScenarios(scenarioSource.replace('seed 7', 'seed 6'));
    const run = runScenario(seed, variant);
    const availability = run.trace.filter((event) => event.message?.type === 'PartAllocated');
    const begin = run.trace.find((event) => event.message?.type === 'BeginPallet')!;
    expect(availability).toHaveLength(3);
    expect(begin).toMatchObject({ time: 2.52, cause: availability[2].id });
    const beforeStart = stateAt(run, 2.47).state;
    for (const part of ['Left01', 'Right01', 'Top01']) expect(beforeStart[part].location).toHaveProperty('slot');
    const final = stateAt(run, run.until).state;
    expect(final.CabinetPallet).toMatchObject({
      location: { device: 'chariot' }, complete: true, packingHistory: ['Left01', 'Right01', 'Top01'],
    });
    expect(final.chariot.location).toEqual({ at: 'output' });
    expect(run.violations).toEqual([]);
  });

  test('a premature pallet start is recorded as a constraint failure', () => {
    const early = parseScenarios(scenarioSource
      .replace(/    on all \{[\s\S]+?after 80ms:/, '    at 0s')
      .replace(/    on zone1 -> PalletStarted[^\n]*\n[^\n]*\n/, ''));
    const run = runScenario(seed, early);
    const violation = run.violations.find(({ constraint }) => constraint === 'FullSetBeforePalletizing')!;
    expect(violation).toMatchObject({ key: 'CabinetPallet', start: 0 });
    expect(run.trace[violation.startEvent].message?.type).toBe('BeginPallet');
  });

  test('the packing check uses the actual CNC result', () => {
    const wrong = parseScenarios(scenarioSource.replace('part: Left01, layout: Cabinet600Left', 'part: Left01, layout: Cabinet600Right'));
    const run = runScenario(seed, wrong);
    const violation = run.violations.find(({ constraint }) => constraint === 'CorrectFurnitureSet')!;
    expect(violation).toMatchObject({ key: 'CabinetPallet', start: 3.61 });
    const placement = run.trace[violation.startEvent];
    expect(placement.label).toBe('PalletRobot1 places Left01 on CabinetPallet');
    expect(run.trace[placement.cause!].message?.type).toBe('PlaceOnPallet');
  });

  test('four robots serve shared racks and move parts from central to the pallet', () => {
    const run = runScenario();
    expect(run.model.entities.filter(({ kind }) => kind === 'Robot').map(({ id }) => id)).toEqual([
      'WarehouseRobot1', 'WarehouseRobot2', 'PalletRobot1', 'PalletRobot2',
    ]);
    expect(run.model.entities.filter(({ kind }) => kind === 'ConveyorSection').map(({ id }) => id)).toEqual(['rackFeed', 'upperLane', 'lowerLane', 'central']);
    const stored = stateAt(run, 2.47).state;
    expect(stored.Left01.location).toEqual({ slot: 'R2S1' });
    expect(stored.Right01.location).toEqual({ slot: 'R1S2' });
    expect(stored.Top01.location).toEqual({ slot: 'R3S1' });
    expect(stateAt(run, 3.45).state.Left01.location).toEqual({ section: 'central', position: 'end' });
    expect(stateAt(run, 3.5).state.Left01.location).toEqual({ device: 'PalletRobot1' });
    expect(stateAt(run, 3.62).state.Left01.location).toEqual({ package: 'CabinetPallet' });
    expect(run.trace.filter((event) => event.message?.type === 'PartPacked').map((event) => event.message?.from)).toEqual([
      'PalletRobot1', 'PalletRobot1', 'PalletRobot1',
    ]);
  });

  test('the stationary chariot deck loads the pallet before the rail drive runs', () => {
    const run = runScenario();
    const delivery = (type: string) => run.trace.find((event) => event.message?.type === type)!;
    const arrived = delivery('ChariotArrived');
    const load = delivery('LoadPallet');
    const loaded = delivery('PalletLoaded');
    const dispatch = run.trace.find((event) => event.message?.type === 'EnableChariot' && (event.message.payload as { stop: string }).stop === 'output')!;
    expect(arrived.message).toMatchObject({ from: 'chariot', payload: { stop: 'zone1' } });
    expect(load).toMatchObject({ cause: delivery('PalletReady').id, message: { to: 'chariot' } });
    expect(loaded.message).toMatchObject({ from: 'chariot' });
    expect(dispatch.cause).toBe(loaded.id);
    expect(stateAt(run, arrived.time).state).toMatchObject({
      chariot: { location: { at: 'zone1' }, motion: null }, CabinetPallet: { location: { device: 'zone1' } },
    });
    expect(stateAt(run, load.time).state).toMatchObject({
      chariot: { location: { at: 'zone1' }, enabled: false, deckEnabled: true, loading: 'CabinetPallet' },
      CabinetPallet: { location: { device: 'zone1' }, motion: { fromZone: 'zone1', chariot: 'chariot' } },
    });
    expect(stateAt(run, dispatch.time).state).toMatchObject({
      chariot: { motion: { from: 'zone1', to: 'output' } }, CabinetPallet: { location: { device: 'chariot' } },
    });
    expect(stateAt(run, run.until).state).toMatchObject({
      chariot: { location: { at: 'output' }, enabled: false }, CabinetPallet: { location: { device: 'chariot' } },
    });
  });

  test('the shield is staged before the first part and both CNC lines are used', () => {
    const run = runScenario();
    const shield = run.trace.find((event) => event.message?.type === 'ShieldArrived')!;
    const firstPart = run.trace.find((event) => event.message?.type === 'PartArrived')!;
    expect(run.model.entities.filter(({ kind }) => kind === 'ShieldStack')).toHaveLength(4);
    expect(run.snapshots[0].state.Shield01.location).toEqual({ device: 'ShieldStack1' });
    expect(stateAt(run, 0.1).state.Shield01.location).toEqual({ device: 'shieldGantry' });
    expect(stateAt(run, 0.5).state).toMatchObject({
      chariot: { enabled: true, deckEnabled: false, motion: { from: 'shieldPickup', to: 'zone1' } }, Shield01: { location: { device: 'chariot' } },
    });
    expect(stateAt(run, 0.9).state.chariot).toMatchObject({ enabled: false, deckEnabled: true });
    expect(shield).toMatchObject({ time: 1.05, message: { from: 'chariot', payload: { shield: 'Shield01' } } });
    expect(firstPart.time).toBe(1.2);
    expect(stateAt(run, shield.time).state.Shield01.location).toEqual({ device: 'zone1' });
    expect(run.trace.filter((event) => event.message?.type === 'Mill').map(({ message }) => message?.to)).toEqual([
      'cncUpper', 'cncLower', 'cncUpper',
    ]);
  });

  test('a late shield records a violation and delays palletizing until it is staged', () => {
    const late = parseScenarios(scenarioSource.replace('at 0s Shipping -> PickShield', 'at 1.6s Shipping -> PickShield'));
    const run = runScenario(seed, late);
    expect(run.violations.find(({ constraint }) => constraint === 'ShieldBeforeParts')).toMatchObject({ start: 1.2, key: 'CabinetPallet' });
    const start = run.trace.find((event) => event.message?.type === 'BeginPallet')!;
    expect(start.time).toBe(2.73);
    expect(run.trace[start.cause!].message?.type).toBe('ShieldArrived');
  });

  test('milling keeps the part on its conveyor and handoff joins two adjoining ports', () => {
    const run = runScenario();
    expect(stateAt(run, 3).state.Left01.location).toEqual({ section: 'upperLane', position: 'work' });
    const milled = run.trace.find((event) => event.message?.type === 'Milled')!;
    const spindle = run.trace[milled.cause!];
    expect(spindle.writes.some((write) => write.field === 'location')).toBe(false);
    const handoff = run.trace.find((event) => event.message?.type === 'MovePart')!;
    expect(handoff.writes).toContainEqual({ entity: 'Left01', field: 'location',
      before: { section: 'upperLane', position: 'end' }, after: { section: 'central', position: 'entry' } });
    expect(run.violations).toEqual([]);
  });

  test('skipping the CNC outfeed reports a teleport on the attempted movement', () => {
    const shortcut = parseScenarios(scenarioSource
      .replace(/    on cncUpper -> Milled[^\n]*\n[^\n]*\n/, '')
      .replace('upperLane -> OutfeedReady(part: $part) -> Conveyors', 'cncUpper -> Milled(part: $part) -> Machining'));
    const run = runScenario(seed, shortcut);
    const violation = run.violations.find(({ constraint }) => constraint === 'NoMaterialTeleport')!;
    expect(violation.detail).toContain('Left01 moved from upperLane.work to central.entry without adjoining conveyor ports');
    expect(run.trace[violation.startEvent].message?.type).toBe('MovePart');
  });

  test('a physical gap between connected belts still reports a teleport', () => {
    const gap = JSON.parse(seedSource);
    gap.devices.central.path[0][0] += 5;
    expect(runScenario(gap).violations.filter(({ constraint }) => constraint === 'NoMaterialTeleport')).toHaveLength(3);
  });

  test('a robot can reach the conveyor pickup and still exceed its placement range', () => {
    const shortReach = JSON.parse(seedSource);
    shortReach.devices.PalletRobot1.reach = 45;
    const run = runScenario(shortReach);
    const reach = run.violations.find(({ constraint }) => constraint === 'RobotReach')!;
    expect(reach.detail).toBe('PalletRobot1 reach 45: pickup at 40.0, placement at 66.2');
    expect(run.trace[reach.startEvent].message?.type).toBe('PlaceOnPallet');
  });

  test('the deck cannot bridge a larger gap just because it is at the named dock', () => {
    const gap = JSON.parse(seedSource);
    gap.devices.zone1.point[0] += 10;
    const violations = runScenario(gap).violations.filter(({ constraint }) => constraint === 'NoMaterialTeleport');
    expect(violations.map(({ entities }) => entities)).toEqual([['Shield01'], ['CabinetPallet']]);
  });
});
