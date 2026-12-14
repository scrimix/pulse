import { describe, expect, test } from 'vitest';
import { knowledgeMatrix } from '../src/core/report';
import { positionOf } from '../src/core/runtime';
import { run, violated } from './helpers';

const topUp = 'Top01 rack3 -> upperFeed.entry';

describe('furniture line runtime', () => {
  test('a run is deterministic', () => {
    const strip = (r: ReturnType<typeof run>) => JSON.stringify({ events: r.events, violations: r.violations, messages: r.messages });
    expect(strip(run())).toBe(strip(run()));
  });

  test('seed 7 shuffles the arrivals; equal-time events keep scheduling order', () => {
    const r = run();
    expect(r.events.filter((e) => e.kind === 'arrival').map((e) => [e.time, e.label])).toEqual([
      [5, 'Right01 arrives at mll'], [35, 'Top01 arrives at mll'], [65, 'Left01 arrives at mll'],
    ]);
    const at0 = r.events.filter((e) => e.time === 0).map((e) => e.kind);
    expect(at0).toEqual(['start', 'decision', 'message']);
  });

  test('the cabinet shift packs in set order and ships; two design findings remain', () => {
    const r = run();
    const packed = r.events.flatMap((e) => e.writes)
      .filter((w) => w.field === 'location' && JSON.stringify(w.after) === '{"ref":"Stack01"}');
    expect(packed.map((w) => w.entity)).toEqual(['Shield01', 'Left01', 'Right01', 'Top01']);
    expect(r.views.at(-1)!.state.get('chariot')!.fields.stop).toEqual({ ref: 'output' });
    // Warehouse commands robot 1 to deliver Left01 while it still returns from storing it: Warehouse
    // has no knowledge of robot state. Machining sends Top01 to a lane robot 2 cannot reach.
    // The map has no edge for it either: robot 2 does not serve the upper infeed.
    expect(violated(r)).toEqual(['OneActionPerDevice/WarehouseRobot1', `MovesAlongEdges/${topUp}`, 'ArmReach/WarehouseRobot2']);
    expect(r.violations[1].detail).toBe('no edge rack3 -> upperFeed.entry by WarehouseRobot2 in the map');
    expect(r.violations[2].detail).toBe('distance(a.base, a.tool) <= a.reach: 258.909 <= 180 is false');
    expect(r.knowledgeViolations).toEqual([]);
  });

  test('positions interpolate during simulated transitions', () => {
    const r = run();
    // Right01 rides rackFeed12 from (1797, 470) to (1797, 690) at 20 units/s, from 19.333s to 30.333s.
    const mid = positionOf(r, 'Right01', 24.8333)!;
    expect(mid[0]).toBeCloseTo(1797);
    expect(mid[1]).toBeCloseTo(580, 0);
    // Parts inside the pallet move with it on the chariot deck.
    expect(positionOf(r, 'Left01', 599)).toEqual([792, 1300]);
  });

  test('each variation shows the violation it was written for', () => {
    const busy = 'OneActionPerDevice/WarehouseRobot1';
    // On the lower line robot 2 reaches the infeed, but the lower pallet robot cannot reach zone 1.
    const top = [`MovesAlongEdges/${topUp}`, 'ArmReach/WarehouseRobot2'];
    expect(violated(run('TopToLowerLane'))).toEqual([busy, 'MovesAlongEdges/Top01 lowerCnc.end -> zone1', 'ArmReach/PalletRobot2']);
    expect(violated(run('StartBeforeFullSet'))).toEqual([busy, ...top]);
    expect(violated(run('PartsBeforeShield'))).toEqual([busy, 'ShieldUnderParts/Left01', ...top]);
    expect(violated(run('WrongPackingOrder'))).toEqual([busy, ...top, 'StackMatchesCargo/CabinetCargo']);
    const teleport = run('Teleport');
    expect(teleport.violations[0]).toMatchObject({ constraint: 'NoTeleport', key: 'Left01', detail: 'point(m) jumped from (1875, 491) to (1797, 690)' });
  });

  test('a decision based on knowledge the module lacks is a knowledge violation, and the run continues', () => {
    const r = run('PalletizationWatchesStorage');
    expect(r.knowledgeViolations).toHaveLength(1);
    expect(r.knowledgeViolations[0].module).toBe('Palletization');
    expect(r.knowledgeViolations[0].time).toBeCloseTo(106.667);
    expect(r.knowledgeViolations[0].problems).toContain('reads Left01.location = R2S1, outside its knowledge');
    expect(r.knowledgeViolations[0].problems).toContain('names node R2S1, outside the areas it knows');
    expect(r.events.at(-2)!.label).toMatch(/StackShipped/);
  });

  test('commands, sends and writes outside a module boundary are knowledge violations', () => {
    const first = (step: string) => run(undefined, {
      scenarios: (s) => s.replace('    // Packing straight from the end of the CNC line.', `    ${step}\n    // Packing straight from the end of the CNC line.`),
    }).knowledgeViolations[0];
    expect(first('Palletization: at 0.5s => WarehouseRobot1.transfer(Shield01, Stack01);')).toMatchObject({
      module: 'Palletization', problems: ['commands WarehouseRobot1.transfer, which it may not command'],
    });
    expect(first('Warehouse: at 5s => CabinetCargo.zone = zone2;')).toMatchObject({
      module: 'Warehouse',
      problems: [
        'writes CabinetCargo.zone (Cargo), outside the knowledge it writes (CabinetCargo.zone = zone2)',
        'names CabinetCargo (Cargo), which it has no knowledge about',
        'names node zone2, outside the areas it knows',
      ],
    });
    // Palletization owns the cargo's plan, not where it is: the world owns its location.
    expect(first('Palletization: at 0.5s => Stack01.location = zone1;')).toMatchObject({
      module: 'Palletization',
      problems: ['writes Stack01.location (Stack), outside the knowledge it writes (Stack01.location = zone1)'],
    });
    expect(first('Machining: at 0.5s => send Shipping.StackReady(stack: Stack01, zone: zone1);')).toMatchObject({
      module: 'Machining',
      problems: [
        'sends StackReady, which it does not declare',
        'names node zone1, outside the areas it knows',
      ],
    });
  });

  test('the cargo moves through its lifecycle; every transition is checked and recorded', () => {
    const r = run();
    expect(r.transitions.map((t) => [t.to, t.module, t.decision ?? null, t.problems])).toEqual([
      ['Active', 'Palletization', 'composeCargo', []],
      ['Ready', 'Palletization', null, []],
      ['Palletizing', 'Palletization', 'startCargo', []],
      ['Outputting', 'Palletization', null, []],
      ['Done', 'Palletization', null, []],
    ]);
    expect(r.views.at(-1)!.state.get('CabinetCargo')!.fields.status).toBe('Done');
    expect(r.decisions.get('Palletization.pack')).toBe(3);
    expect(r.decisions.get('Warehouse.allocate')).toBe(3);
  });

  test('lifecycle violations: undeclared transition, failed condition, failed guard; the write still happens', () => {
    const early = run('StartBeforeFullSet').transitions.filter((t) => t.problems.length);
    expect(early).toMatchObject([{ from: 'Active', to: 'Palletizing', problems: ['Active -> Palletizing is not a transition of Cargo.status'] }]);
    const wrong = run('WrongPackingOrder').transitions.filter((t) => t.problems.length);
    expect(wrong).toHaveLength(1);
    // Packed in the order left, top, right: the specs do not match the set's order.
    expect(wrong[0].problems[0]).toBe('Palletizing -> Outputting when: map(p in entryOrder(stack, Part): p.spec) == target: [CAB600L, CAB600T, CAB600R] == [CAB600L, CAB600R, CAB600T] is false');
    // Teleport moves Left01 off its shelf after it was allocated: Palletization starts on stale
    // allocation messages, and the start guard catches it.
    const teleport = run('Teleport');
    expect(teleport.transitions.filter((t) => t.problems.length)).toMatchObject([
      { to: 'Palletizing', decision: 'startCargo', problems: [expect.stringMatching(/^guard failed: p = Left01: p.location = .* is not ShelfSlot$/)] },
    ]);
    // The robot then reaches into the empty slot and carries nothing: the cargo never completes.
    expect(teleport.views.at(-1)!.state.get('CabinetCargo')!.fields.status).toBe('Palletizing');
  });

  test('a decision transition made by a step that does not play it, or a message transition made without the message', () => {
    const problems = (scenarios: (s: string) => string) => run(undefined, { scenarios }).transitions.flatMap((t) => t.problems);
    expect(problems((s) => s.replace('Palletization.startCargo[startPallet]:', 'Palletization[startPallet]:'))).toEqual([
      'Ready -> Palletizing by Palletization.startCargo: made by a Palletization step that plays no decision',
    ]);
    expect(problems((s) => s.replace('Palletization: on StackShipped(stack: Stack01)', 'Palletization: when CabinetCargo.status == Outputting after 5s'))).toEqual([
      'Outputting -> Done on StackShipped: not made on StackShipped',
    ]);
  });

  test('a decision creates the cargo: it does not exist before, and creating is checked like writing', () => {
    const r = run();
    const created = r.events.find((e) => e.writes.some((w) => w.entity === 'CabinetCargo'))!;
    expect(created).toMatchObject({ time: 3, module: 'Palletization', kind: 'decision' });
    expect(r.views[created.index - 1].state.has('CabinetCargo')).toBe(false);
    expect(r.views[created.index].state.get('CabinetCargo')!.fields).toMatchObject({ status: 'Active', zone: { ref: 'zone1' }, stack: { ref: 'Stack01' }, assigned: {} });
    expect(r.model.created.get('CabinetCargo')).toBe('Cargo');
    const bad = run(undefined, {
      scenarios: (s) => s.replace('    // Packing straight', '    Warehouse: at 1s => create Cargo Other { zone: zone2; };\n    // Packing straight'),
    }).knowledgeViolations.find((v) => v.module === 'Warehouse')!;
    expect(bad.problems).toEqual([
      'writes Other.zone (Cargo), outside the knowledge it writes (create Cargo Other { zone: zone2; })',
      'creates Other (Cargo), outside the knowledge it writes (create Cargo Other { zone: zone2; })',
      'names node zone2, outside the areas it knows',
    ]);
  });

  test('a robot picks whatever is on top at a node; it carries nothing from an empty one', () => {
    const r = run('Teleport');
    const reach = r.actions.find((a) => a.device === 'WarehouseRobot1' && JSON.stringify(a.args.from) === '{"ref":"R2S1"}' && a.start.time > 106)!;
    expect(reach).toBeDefined();
    expect(r.hops.filter((h) => h.device === 'WarehouseRobot1' && h.time > 106)).toEqual([]);
  });

  test('copies and drift: a removed part, swapped parts, and decisions made on a wrong copy', () => {
    expect(run().drifts).toEqual([]);
    expect(run().driftDecisions).toEqual([]);

    const removed = run('PartRemovedFromSlot');
    expect(removed.drifts).toMatchObject([
      { entity: 'WarehouseStock', field: 'at', key: 'Left01', believed: { ref: 'R2S1' }, actual: null, start: { time: 105 }, end: { time: expect.closeTo(106.667, 3) } },
    ]);
    expect(removed.driftDecisions).toMatchObject([
      { module: 'Warehouse', time: expect.closeTo(106.667, 3), drifts: ['WarehouseStock.at[Left01] = R2S1, modelled world: none'] },
    ]);
    expect(removed.events.find((e) => e.kind === 'disturbance')).toMatchObject({ time: 105, label: 'at 105s => Left01.location = none;' });

    const swapped = run('PartsSwapped');
    expect(swapped.drifts.map((d) => [d.key, d.end ? 'closed' : 'open'])).toEqual([['Right01', 'open'], ['Left01', 'closed']]);
    expect(swapped.driftDecisions.map((d) => d.drifts)).toEqual([['WarehouseStock.at[Left01] = R2S1, modelled world: R1S2']]);
    // The robot delivers what is in the slot: Right01, where Left01 should be.
    expect(violated(swapped)).toContain('StackMatchesCargo/CabinetCargo');
    expect(swapped.violations.find((v) => v.constraint === 'StackMatchesCargo')!.detail).toBe('[CAB600R] is not a prefix of [CAB600L, CAB600R, CAB600T]');
    // A disturbance is not a module: no knowledge checks.
    expect(swapped.knowledgeViolations).toEqual([]);
  });

  test('signals: devices and nodes tell the modules wired to them; Warehouse keeps its stock from them', () => {
    const r = run();
    const signals = r.messages.filter((m) => m.emitter);
    expect(signals.every((m) => m.from === 'world' && m.to === 'Warehouse')).toBe(true);
    // Only devices and nodes in storage reach Warehouse: no PalletRobot or upperFeed signal.
    expect([...new Set(signals.map((m) => m.emitter))]).toEqual(['mll', 'MllRobot', 'rackFeed12', 'WarehouseRobot1', 'rackFeed34', 'WarehouseRobot2']);
    // Identity enters only at the MLL; other signals carry devices and nodes.
    expect(signals.filter((m) => m.type === 'PartIn').map((m) => m.payload.part)).toEqual([{ ref: 'Right01' }, { ref: 'Top01' }, { ref: 'Left01' }]);
    expect(signals.find((m) => m.type === 'Arrived')!.payload).toEqual({ device: { ref: 'rackFeed12' }, node: { ref: 'rackFeed12.end' } });
    // The stock follows every move by signal, at the instant it happens: no drift, no decision on drift.
    expect(r.drifts).toEqual([]);
    expect(r.driftDecisions).toEqual([]);
    expect(r.views.at(-1)!.state.get('WarehouseStock')!.fields.at).toEqual({ Right01: null, Top01: null, Left01: null });
  });

  test('a module that sees only signals cannot read positions, and a missed signal leaves its copy behind', () => {
    // Warehouse reading where a part is: outside its knowledge now.
    const reads = run('Teleport', { scenarios: (s) => s.replace('when WarehouseStock.at [Left01] == R2S1 after 1s', 'when Left01.location == R2S1 after 1s') });
    expect(reads.knowledgeViolations.map((v) => v.problems[0])).toEqual(['reads Left01.location = R2S1, outside its knowledge']);
    // The rack feed sensors are not wired to Warehouse: the stock still says rackFeed12.entry when
    // the first part waits at the end. Nothing is stored; nothing reports a stall yet.
    const deaf = run(undefined, { system: (s) => s.replace('Arrived within storage,', '') });
    expect(deaf.drifts[0]).toMatchObject({ entity: 'WarehouseStock', key: 'Right01', believed: { ref: 'rackFeed12.entry' }, actual: { ref: 'rackFeed12.end' } });
    expect(deaf.drifts[0].start.time).toBeCloseTo(30.333, 3);
    expect(deaf.drifts[0].end).toBeUndefined();
    expect(deaf.events.some((e) => e.label.startsWith('store · when WarehouseStock.at [Right01]'))).toBe(false);
  });

  test('the map: things move node to node along declared edges; grips, transits and carriers are passed through', () => {
    const r = run();
    const hops = (thing: string) => r.hops.filter((h) => h.thing === thing).map((h) => `${h.from} -> ${h.to} by ${h.device}`);
    expect(hops('Left01')).toEqual([
      'mll -> rackFeed12.entry by MllRobot', 'rackFeed12.entry -> rackFeed12.end by rackFeed12', 'rackFeed12.end -> rack2 by WarehouseRobot1',
      'rack2 -> upperFeed.entry by WarehouseRobot1', 'upperFeed.entry -> upperFeed.end by upperFeed', 'upperFeed.end -> upperCnc.entry by upperFeed',
      'upperCnc.entry -> upperCnc.end by upperCnc', 'upperCnc.end -> zone1 by PalletRobot1',
    ]);
    // The shield is put into the cargo at zone 1; the cargo itself is pulled onto the deck. Things on
    // the cargo ride along without hops of their own.
    expect(hops('Shield01')).toEqual(['ShieldZone1 -> chariot.deck by gantry1', 'chariot.deck -> zone1 by chariot']);
    expect(hops('Stack01')).toEqual(['zone1 -> chariot.deck by chariot']);
    expect(r.edges).toHaveLength(43);
    // The slot is still the location; the rack is the node.
    expect(r.views.some((v) => JSON.stringify(v.state.get('Right01')!.fields.location) === '{"ref":"R1S2"}')).toBe(true);
    expect(hops('Right01')).toContain('rackFeed12.end -> rack1 by WarehouseRobot1');
    expect(r.nodeMembers.get('rack2')).toEqual(['R2S1', 'R2S2']);
  });

  test('a declared edge beyond a robot\'s reach is caught by the geometry; a move with no edge is caught by the map', () => {
    const r = run(undefined, { layout: (s) => s.replace('rackFeed34.end -> rack3', 'rackFeed34.end -> upperFeed.entry, rack3') });
    const bad = r.violations.filter((v) => v.constraint === 'EdgesWithinReach');
    expect(bad).toMatchObject([{ key: 'WarehouseRobot2 rackFeed34.end -> upperFeed.entry', start: { time: 0 } }]);
    expect(bad[0].detail).toBe('p = upperFeed.entry: distance(e.device.base, p) <= e.device.reach: 258.909 <= 180 is false');
    expect(() => run(undefined, { layout: (s) => s.replace('mll -> rackFeed12.entry by MllRobot', 'mll -> rackFeed12.entry by mll') }))
      .toThrow('map: mll in "mll -> rackFeed12.entry by mll" is not a device');
    expect(() => run(undefined, { layout: (s) => s.replace('rackFeed12.end -> rack1, rack2', 'rackFeed12.end -> rack1, R2S1') }))
      .toThrow('map: R2S1 in "rackFeed12.end -> rack1, R2S1 by WarehouseRobot1" is inside node rack2; use the node');
    // A belt hands over along its map edge; a belt without one cannot release (a model error).
    expect(() => run(undefined, {
      scenarios: (s) => s.replace('    // Packing straight', '    Warehouse: at 1s => rackFeed34.release(Top01);\n    // Packing straight'),
    })).toThrow('nextNode(rackFeed34.end, rackFeed34): no edge in the map');
  });

  test('the knowledge matrix shows what each module actually used', () => {
    const rows = knowledgeMatrix(run());
    const row = (module: string, item: string) => rows.find((r) => r.module === module && r.item === item)!;
    expect(row('Palletization', 'PackingPosition').used).toEqual([
      'Part.location = Stack01', 'Part.location = upperCnc.end', 'Shield.location = Stack01',
    ]);
    expect(row('Warehouse', 'PartSpecs').used).toEqual([]);
    expect(row('Shipping', 'ShippingPosition').used).toContain('Chariot.stop');
  });
});
