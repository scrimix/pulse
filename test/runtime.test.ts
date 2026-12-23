// The furniture line: devices, sensors, the map, copies that drift, and stories that wait.
import { describe, expect, test } from 'vitest';
import { locationAt, positionOf, type Run } from '../src/core/runtime';
import { formatRun } from '../src/core/report';
import { formatPulse } from '../src/language/format';
import { furniture, unnoticed, violated, without } from './helpers';

const shipped = (patch?: (s: string) => string) => furniture('cabinet-is-shipped', undefined, patch);
const byHand = (scenario: string, patch?: (s: string) => string) => furniture('parts-go-wrong', scenario, patch);
const otherSide = (patch?: (s: string) => string) => furniture('part-is-on-the-other-side', undefined, patch);
const problems = (r: Run) => r.knowledgeViolations.flatMap((v) => v.problems);
const status = (r: Run, id: string) => r.views.at(-1)!.state.get(id)?.fields.status;
/** Where a thing on the floor is at the end: its node, or what it lies on. */
const placeAtEnd = (r: Run, id: string) => (locationAt(r, id, r.until) as { ref?: string } | null)?.ref ?? null;

/** Well told: nothing undefined, nothing said without knowing it, no status out of order. */
const told = (r: Run) => {
  expect(r.model.problems).toEqual([]);
  expect(problems(r)).toEqual([]);
  expect(r.transitions.filter((t) => t.problems.length)).toEqual([]);
  return r;
};

describe('furniture line', () => {
  test('CabinetIsShipped: stacked in order and driven out, with nothing wrong', () => {
    const r = told(shipped());
    expect([violated(r), r.stuck, r.drifts, r.driftDecisions]).toEqual([[], [], [], []]);
    const packed = r.events.flatMap((e) => e.writes).filter((w) => w.field === 'location' && JSON.stringify(w.after) === '{"ref":"Stack01"}');
    expect(packed.map((w) => w.entity)).toEqual(['Shield01', 'LeftPanel', 'RightPanel', 'TopPanel']);
    expect(status(r, 'CabinetShipment')).toBe('OnChariot');
    expect(positionOf(r, 'LeftPanel', 599)).toEqual([792, 1300]); // rides on the stack, on the chariot
  });

  test('a run is deterministic', () => {
    const strip = (r: Run) => JSON.stringify({ events: r.events, violations: r.violations, messages: r.messages });
    expect(strip(shipped())).toBe(strip(shipped()));
  });

  test('PartIsOnTheOtherSide: milled on its own side, then handed over the central belt', () => {
    const r = told(otherSide());
    expect([violated(r), r.stuck]).toEqual([[], []]);
    const route = r.hops.filter((h) => h.thing === 'LeftPanel').map((h) => `${h.from} -> ${h.to} by ${h.device}`);
    expect(route).toEqual(expect.arrayContaining(['rack3 -> lowerFeed.entry by WarehouseRobot2', 'lowerCnc.end -> central.end by PalletRobot2', 'central.end -> zone1 by PalletRobot1']));
    // Palletization hears on which side each part is before it chooses the zone.
    const said = (type: string) => r.messages.find((m) => m.type === type)!;
    expect(said('PartsAreIn').payload.sides).toEqual(['lower', 'upper', 'upper']);
    expect(said('PartsAreIn').time).toBeLessThan(said('ShipCargo').time);
  });

  test('one robot for the whole way across does not reach', () => {
    const r = otherSide((s) => s.replaceAll('lowerCnc.end, central.end)', 'lowerCnc.end, zone1)'));
    expect(violated(r)).toEqual(['WithinReach/PalletRobot2']);
  });

  test('milling does not wait for the shield, placing does', () => {
    const slow = told(shipped((s) => s.replaceAll('liftTime: 3s', 'liftTime: 60s').replace('run until 600s', 'run until 900s')));
    const at = (type: string, to: string) => slow.messages.find((m) => m.type === type && m.to === to)!.time;
    expect(at('PartMilled', 'Palletization')).toBeLessThan(at('ShieldInPlace', 'Palletization'));
    expect(at('Transfer', 'PalletRobot1')).toBeGreaterThan(at('ShieldInPlace', 'Palletization'));
    expect([violated(slow), status(slow, 'CabinetShipment')]).toEqual([[], 'OnChariot']);
  });

  test('a robot gets a second order while it is still on the first: it does nothing with it, and that is said', () => {
    expect(problems(shipped((s) => s.replace('TopRequest, 35s)', 'TopRequest, 15s)')))).toContain('tells MllRobot Transfer while it is Transferring; nothing happens');
  });

  test('PartIsGone: the warehouse notices, nobody tells Machining, and the cargo starts without the part', () => {
    const r = told(byHand('PartIsGone'));
    expect(violated(r)).toEqual(['StartsComplete/LeftRequest']);
    expect(r.violations[0].detail).toBe('other = LeftRequest: no o in RealPart satisfies o.code == other.part and o.location is ShelfSlot');
    expect([r.drifts, r.driftDecisions, status(r, 'StoredPart[Left01]')]).toEqual([[], [], 'TakenOut']);
  });

  test('PartIsGone, and the shelf does not notice: the robot brings nothing, and the run says who waits', () => {
    const r = unnoticed();
    // What the operator does is said by nobody.
    expect([r.model.problems, problems(r)]).toEqual([[], []]);
    expect(violated(r)).toEqual(['StartsComplete/LeftRequest']);
    expect(r.drifts).toMatchObject([{ entity: 'StoredPart[Left01]', field: 'believedAt', believed: { ref: 'R2S1' }, actual: null, start: { time: 110 } }]);
    expect(r.driftDecisions).toMatchObject([{ module: 'Warehouse', drifts: ['StoredPart[Left01].believedAt = R2S1, modelled world: none'] }]);
    expect(r.stuck).toMatchObject([{ story: 'FeedLeft', line: 'upperCnc -> TakenIn(upperFeed.end) -> Machining', held: [] }]);
    expect(r.hops.some((h) => h.device === 'WarehouseRobot1' && h.time > 110)).toBe(false);
    expect(formatRun(r)).toContain('Stories still waiting at the end\n  FeedLeft since ');
  });

  test('PartsAreSwapped: both parts fail in the CNC line and go back, each as the part it is not', () => {
    const r = told(byHand('PartsAreSwapped'));
    expect([violated(r), r.stuck]).toEqual([['StartsComplete/RightRequest'], []]);
    expect(r.messages.filter((m) => m.type === 'JobFailed')).toHaveLength(2);
    const last = r.views.at(-1)!.state;
    expect(last.get('CabinetCargo')!.fields.skipped).toEqual([{ ref: 'CAB600L' }, { ref: 'CAB600R' }]);
    expect(['RightPanel', 'LeftPanel', 'TopPanel'].map((id) => placeAtEnd(r, id))).toEqual(['R2S1', 'R1S2', 'Stack01']);
    // Both are offered to the next cargo again.
    expect([status(r, 'StoredPart[Left01]'), status(r, 'StoredPart[Right01]')]).toEqual(['Stored', 'Stored']);
    expect(r.drifts.filter((d) => !d.end).map((d) => d.entity).sort()).toEqual(['StoredPart[Left01]', 'StoredPart[Right01]']);
    // Carried by hand: the part does not jump, and no edge is needed.
    expect(r.hops.filter((h) => h.device === 'Olaf').map((h) => `${h.thing} ${h.from} -> ${h.to}`)).toEqual(['RightPanel rack1 -> rack2', 'LeftPanel rack2 -> rack1']);
  });

  test('CargoIsSplit: what is stacked leaves, and the top goes on a shield of its own', () => {
    const r = told(byHand('CargoIsSplit'));
    expect([violated(r), r.stuck, r.drifts]).toEqual([[], [], []]);
    const last = r.views.at(-1)!.state;
    expect(['LeftPanel', 'RightPanel', 'TopPanel'].map((id) => placeAtEnd(r, id))).toEqual(['Stack01', 'R1S2', 'Stack02']);
    expect([status(r, 'CabinetShipment'), status(r, 'TopShipment')]).toEqual(['OnChariot', 'Stacked']);
    // A failed job stops nothing.
    expect(r.messages.some((m) => m.type === 'DeviceFailed')).toBe(false);
    expect([placeAtEnd(r, 'RightPanel'), status(r, 'StoredPart[Right01]')]).toEqual(['R1S2', 'Stored']);
  });

  test('RobotFails: it stops with the part in its grip, the plant waits, and nobody finishes the move', () => {
    const r = told(byHand('RobotFails'));
    expect(violated(r)).toEqual([]);
    const failed = r.messages.filter((m) => m.type === 'DeviceFailed');
    expect(failed.map((m) => m.to)).toEqual(['Warehouse', 'Machining', 'Palletization', 'Shipping']);
    // Failed: the arm stands where it was, and what it was doing is over.
    const at = failed[0].time;
    expect(positionOf(r, 'RightPanel', at)).not.toEqual(positionOf(r, 'RightPanel', at - 1));
    expect(positionOf(r, 'RightPanel', 600)).toEqual(positionOf(r, 'RightPanel', at));
    expect(r.actions.filter((a) => a.device === 'WarehouseRobot1' && a.action === 'Transferring').at(-1)!.end!.time).toBe(at);
    expect(r.actions.filter((a) => a.device === 'WarehouseRobot1' && !a.end).map((a) => a.action)).toEqual(['Ready']);
    const restart = r.messages.find((m) => m.type === 'PlantRestarted')!.time;
    expect(r.messages.some((m) => m.type === 'Transfer' && m.time > at && m.time < restart)).toBe(false);
    expect(r.stuck).toMatchObject([{ story: 'FeedRight' }]);
    expect(r.drifts).toMatchObject([{ entity: 'StoredPart[Right01]', believed: { ref: 'R1S2' }, actual: { ref: 'WarehouseRobot1.tool' } }]);
  });

  test('a robot gets an order while the plant is stopped', () => {
    const r = told(byHand('RobotFails', (s) => s.replace('story StackLeft after MillLeft, LayShield, Failure', 'story StackLeft after MillLeft, LayShield')));
    expect(violated(r).join()).toContain('NothingStartsWhileStopped');
  });
});

describe('furniture line: what else can go wrong', () => {
  test('a cargo starts before all its parts are there', () => {
    const early = shipped((s) => s.replace('story StartCargo after PlanCargo, Store', 'story StartCargo after PlanCargo').replace('story FeedRight after FeedLeft', 'story FeedRight after StartCargo'));
    expect(violated(early)).toContain('StartsComplete/RightRequest');
    // Nothing is in the warehouse's record for the left side yet, so there is no place to send the robot to.
    expect(problems(early)).toContain('tells WarehouseRobot1 Transfer without saying from; nothing happens');
  });

  test('parts are stacked without a shield', () => {
    expect(violated(shipped((s) => without(/Shift\(chariot\.deck, zone1\)|Shifted\(chariot\.deck, zone1\)/)(s)))).toContain('ShieldUnderParts/LeftPanel');
  });

  test('the top is stacked before the right side', () => {
    const r = shipped((s) => s.replace('FeedRight after FeedLeft', 'FeedRight after FeedTop').replace('FeedTop after FeedRight', 'FeedTop after FeedLeft').replace('MillRight after MillLeft', 'MillRight after MillTop').replace('MillTop after MillRight', 'MillTop after MillLeft').replace('StackRight after MillRight, StackLeft', 'StackRight after MillRight, StackTop').replace('StackTop after MillTop, StackRight', 'StackTop after MillTop, StackLeft').replace('Ship after StackTop', 'Ship after StackRight'));
    // Each of the two was not the next one planned.
    expect(violated(r)).toEqual(['StackIsTheCargo/CabinetShipment', 'StackIsTheCargo/CabinetShipment']);
  });

  test('the CNC line takes a part in only when it is set up and empty', () => {
    const r = told(shipped());
    const at = (type: string) => r.messages.filter((m) => m.type === type && m.from === 'upperCnc').map((m) => m.time);
    const loads = r.messages.filter((m) => m.type === 'Load').map((m) => m.time);
    at('TakenIn').forEach((time, k) => {
      expect(time).toBeGreaterThanOrEqual(loads[k] + 30);
      if (k) expect(time).toBeGreaterThan(at('Milled')[k - 1]);
    });
    // The next part is already waiting on the infeed.
    const right = r.hops.find((h) => h.thing === 'RightPanel' && h.to === 'upperFeed.end')!;
    expect(right.time).toBeLessThan(at('Milled')[0]);
  });

  test('no good program: the part passes through as it is, and the line says so', () => {
    const r = shipped((s) => s.replace('Load(CAB600L, CAB600L.layout)', 'Load(CAB600L, none)'));
    expect(r.messages.some((m) => m.type === 'Milled')).toBe(false);
    expect(r.stuck).toMatchObject([{ story: 'MillLeft', line: 'upperCnc -> Milled(upperCnc.end) -> Machining' }, { story: 'FeedRight' }]);
    expect(r.views.at(-1)!.state.get('LeftPanel')!.fields.milled ?? null).toBeNull();
  });

  test('two parts go into one slot', () => {
    expect(violated(shipped((s) => s.replace('(Top01, TopPanel, CAB600T, R1S1,', '(Top01, TopPanel, CAB600T, R1S2,')))).toContain('OnePartPerSlot/R1S2');
  });
});

describe('stories that wait for a device', () => {
  test('the line happens when the device says it, and the next one a second later', () => {
    const r = shipped();
    const at = (type: string, from: string) => r.messages.find((m) => m.type === type && m.from === from)!;
    const arrived = r.actions.find((a) => a.device === 'MllRobot')!.start.time + 40 / 3 + 11; // two thirds of a cycle, and the belt
    expect(at('Arrived', 'rackFeed12').time).toBeCloseTo(arrived, 3);
    expect(at('Arrived', 'rackFeed12').payload).toEqual({ node: { ref: 'rackFeed12.end' } });
    expect(r.messages.find((m) => m.type === 'Transfer' && m.to === 'WarehouseRobot1')!.time).toBeCloseTo(arrived + 1, 3);
  });

  test('who brings identity: only the source says which part it is', () => {
    const r = shipped();
    const said = r.messages.filter((m) => r.model.kinds.has(r.views[0].state.get(m.from)?.kind ?? ''));
    expect(said.filter((m) => Object.values(m.payload).some((v) => JSON.stringify(v).includes('01"') && !JSON.stringify(v).includes('Stack01'))).map((m) => m.type)).toEqual(['PartIn', 'PartIn', 'PartIn']);
  });

  test('a device may finish before the story gets there', () => {
    // The deck is done before Shipping listens for it.
    const r = told(shipped((s) => s.replaceAll('deckTime: 8s', 'deckTime: 0.5s')));
    expect([violated(r), r.stuck, status(r, 'CabinetShipment')]).toEqual([[], [], 'OnChariot']);
    const shifted = r.messages.find((m) => m.type === 'Shifted')!;
    expect(shifted.time).toBeCloseTo(r.messages.find((m) => m.type === 'Shift')!.time + 0.5, 3); // heard when it was said
  });

  test('two stories that wait for the same belt: the one that began first is told first', () => {
    const r = shipped((s) => s.replace('TopRequest, 35s)', 'TopRequest, 27s)'));
    expect(problems(r)).toEqual([]);
    expect(r.messages.filter((m) => m.type === 'Arrived' && m.from === 'rackFeed12')).toHaveLength(3);
    expect(status(r, 'CabinetShipment')).toBe('OnChariot');
  });

  test('a sensor that is silent: the story waits, and what follows it never starts', () => {
    const silent = shipped((s) => s.replace('move tool to base over cycle / 3;\n      Ready;', 'move tool to base over cycle / 3;\n      if RealPart at from != none then { Ready; }'));
    expect(silent.stuck.map((x) => [x.story, x.held])).toEqual(expect.arrayContaining([['Store[Left01]', expect.arrayContaining(['StartCargo', 'LayShield', 'MillLeft', 'StackLeft', 'MillRight', 'MillTop', 'Ship'])]]));
    expect(silent.hops.some((h) => h.thing === 'Shield01')).toBe(false);
  });

  test('a device says something else than the story expects: that line never comes', () => {
    const r = shipped((s) => s.replace('chariot -> StoppedAt(output)', 'chariot -> StoppedAt(zone2Dock)'));
    expect(r.stuck).toMatchObject([{ story: 'Ship', line: 'chariot -> StoppedAt(zone2Dock) -> Shipping' }]);
  });

  test('what a device does unasked is `does`, with no receiver; a message has one', () => {
    const staticProblems = (from: string, to: string) => byHand('PartIsGone', (s) => s.replace(from, to)).model.problems.map((f) => f.detail);
    expect(staticProblems('Olaf does takeAway(R2S1)', 'Warehouse does takeAway(R2S1)')).toEqual(['takeAway is an action of Operator; Warehouse is not one', 'sends takeAway, which its definition does not list']);
    expect(() => byHand('PartIsGone', (s) => s.replace('device Operator {\n    knows: Moving, PlantStop;', 'entity Operator {'))).toThrow('only a device has actions');
    expect(staticProblems('Olaf does takeAway(R2S1)', 'Olaf -> takeAway(R2S1)')).toContain('takeAway is an action that Olaf does by itself: Olaf does takeAway(R2S1)');
    expect(staticProblems('Olaf -> PartLifted(R2S1) -> Warehouse', 'Olaf does PartLifted(R2S1)')).toContain('PartLifted is a message, not an action: tell somebody (Olaf -> PartLifted(…) -> Whom)');
    expect(() => byHand('PartIsGone', (s) => s.replace('Olaf does takeAway(R2S1)', 'Olaf does takeAway(R2S1) -> Warehouse'))).toThrow('Olaf does it by itself, and nobody is told');
    expect(staticProblems('Shipping -> ShieldInPlace(CabinetCargo) -> Palletization', 'Shipping -> ShieldInPlace(CabinetCargo)')).toContain('nobody is told ShieldInPlace');
    expect(formatPulse('story X at 0s {\nOlaf   does takeAway( R2S1 )\nA -> Told(x) -> B\n}')).toBe('story X at 0s {\n  Olaf does takeAway(R2S1)\n  A -> Told(x) -> B\n}\n');
  });
});

describe('what a module can know', () => {
  test('a module that sees only signals cannot look where a part is: the panel is the world\'s, and naming it is an error', () => {
    const r = shipped((s) => s.replace('Transfer(StoredPart[part].believedAt, upperFeed.entry)', 'Transfer(LeftPanel.location, upperFeed.entry)'));
    // The line is in a scene, and is reported where each of its three stories plays it.
    expect(r.model.problems.map((p) => p.detail)).toEqual(Array(3).fill('Transfer names LeftPanel, a thing on the floor: only the world and devices touch it; the system knows of it by what it is told, a place or a record'));
    expect(problems(r)).toContain('reads LeftPanel.location = R2S1, which is the world: a device tells it');
  });

  test('a module cannot name what nobody told it about, nor quote another module\'s record', () => {
    const start = 'Machining -> Deliver(Left01, upperFeed.entry) -> Warehouse';
    expect(problems(shipped(without(/PartReserved\(request/)))).toContain('names Left01, which nobody told Machining about');
    expect(problems(shipped((s) => s.replace(start, start.replace('Left01', 'StoredPart[Left01].part'))))).toContain('reads StoredPart[Left01].part = Left01, which is Warehouse\'s: it is sent a copy, or asks');
  });

  test('being sent a list of things is being told what is in them', () => {
    const known = 'SetContents(Cabinet600, Cabinet600.articles)';
    expect(problems(shipped())).toEqual([]);
    expect(problems(shipped(without(new RegExp(known.replace(/[().]/g, '\\$&')))))).toContain('reads layout of CAB600L, CAB600R, CAB600T, which is SetCatalog\'s: it is sent a copy, or asks');
  });

  test('being sent a whole thing is being told which things it names; being sent its id is not', () => {
    // The warehouse tells Machining its record of the part, instead of which part it is.
    const sent = (type: string) => problems(shipped((x) => x
      .replace('message PartReserved { request: id PartRequest; part: id Part; side: PlantSide; }', `message PartReserved { request: id PartRequest; stored: ${type}; side: PlantSide; }`)
      .replace('Warehouse -> PartReserved(request, part, upper) -> Machining', 'Warehouse -> PartReserved(request, StoredPart[part], upper) -> Machining')
      .replace('change request by Machining from PartReserved { part; side; }', 'change request by Machining from PartReserved { side; }')));
    expect(sent('id StoredPart')).toContain('names Left01, which nobody told Machining about');
    expect(sent('StoredPart')).toEqual([]);
  });

  test('the warehouse keeps its record from its own robots, not from the pallet robot', () => {
    const r = shipped();
    expect(r.transitions.filter((t) => t.entity === 'StoredPart[Left01]').map((t) => [t.from, t.to])).toEqual([['OnItsWay', 'Stored'], ['Stored', 'TakenOut']]);
    expect([...r.usage.used.get('Shipping')!]).toEqual([]); // it needs nobody's data
  });
});

describe('the map and the geometry', () => {
  test('positions are interpolated while devices move things', () => {
    const r = shipped();
    // RightPanel rides rackFeed12 from (1797, 470) to (1797, 690) at 20 units/s, from 19.333s to 30.333s.
    const mid = positionOf(r, 'RightPanel', 24.8333)!;
    expect(mid[0]).toBeCloseTo(1797);
    expect(mid[1]).toBeCloseTo(580, 0);
  });

  test('things move node to node along declared edges; grips, transits and carriers are passed through', () => {
    const r = shipped();
    const hops = (thing: string) => r.hops.filter((h) => h.thing === thing).map((h) => `${h.from} -> ${h.to} by ${h.device}`);
    expect(hops('LeftPanel')).toEqual([
      'mll -> rackFeed12.entry by MllRobot', 'rackFeed12.entry -> rackFeed12.end by rackFeed12', 'rackFeed12.end -> rack2 by WarehouseRobot1',
      'rack2 -> upperFeed.entry by WarehouseRobot1', 'upperFeed.entry -> upperFeed.end by upperFeed', 'upperFeed.end -> upperCnc.end by upperCnc',
      'upperCnc.end -> zone1 by PalletRobot1',
    ]);
    expect(hops('Shield01')).toEqual(['ShieldZone1 -> chariot.deck by gantry1', 'chariot.deck -> zone1 by chariot']);
    expect(hops('Stack01')).toEqual(['zone1 -> chariot.deck by chariot']);
    expect(r.edges).toHaveLength(50);
    // The slot is still the location; the rack is the node.
    expect(r.views.some((v) => JSON.stringify(locationAt(r, 'RightPanel', v.time)) === '{"ref":"R1S2"}')).toBe(true);
    expect(r.nodeMembers.get('rack2')).toEqual(['R2S1', 'R2S2']);
  });

  test('edges that make no sense', () => {
    expect(() => shipped((s) => s.replace('mll -> rackFeed12.entry by MllRobot', 'mll -> rackFeed12.entry by mll'))).toThrow('map: mll in "mll -> rackFeed12.entry by mll" is not a device');
    expect(() => shipped((s) => s.replace('rackFeed12.end -> rack1, rack2', 'rackFeed12.end -> rack1, R2S1'))).toThrow('map: R2S1 in "rackFeed12.end -> rack1, R2S1 by WarehouseRobot1" is inside node rack2; use the node');
  });
});
