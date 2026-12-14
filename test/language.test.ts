import { describe, expect, test } from 'vitest';
import { parseExpression, parseScenarios, parseSystem, PulseSyntaxError } from '../src/language/parser';
import { isSubtype, knownTypes } from '../src/core/model';
import { furniture, sources } from './helpers';

describe('Pulse language', () => {
  test('parses the furniture line system, layout and scenarios', () => {
    const model = furniture();
    expect([...model.modules.keys()]).toEqual(['SetCatalog', 'Palletization', 'Warehouse', 'Machining', 'Shipping']);
    expect(model.messages.size).toBe(12);
    expect([...model.messages.values()].filter((m) => m.signal).map((m) => m.name)).toEqual(['PartIn', 'Arrived', 'TransferDone']);
    expect(model.modules.get('Warehouse')).toMatchObject({ reads: ['PartSpecs', 'StorageMap'], receiveAreas: { PartIn: 'storage', Arrived: 'storage', TransferDone: 'storage' } });
    expect(model.constraints.map((c) => c.name)).toContain('StackMatchesCargo');
    expect(model.knowledge.get('StoragePosition')).toMatchObject({ owner: 'world', facts: [{ kind: 'Entity', field: 'location', area: 'storage' }] });
    expect(model.modules.get('Warehouse')?.doc).toMatch(/Knows nothing about furniture sets/);
    expect(model.findings).toEqual([]);
    expect(parseScenarios(sources.scenarios).scenarios.map((s) => s.name)).toEqual([
      'CabinetShift', 'TopToLowerLane', 'PalletizationWatchesStorage', 'StartBeforeFullSet', 'PartsBeforeShield',
      'WrongPackingOrder', 'Teleport', 'PartRemovedFromSlot', 'PartsSwapped',
    ]);
  });

  test('expression precedence: implication, at, is, prefix, exists where', () => {
    const e = parseExpression('a and b => c or d');
    expect(e).toMatchObject({ k: 'binary', op: '=>', left: { op: 'and' }, right: { op: 'or' } });
    expect(parseExpression('(x == 1) at first time p.started')).toMatchObject({ k: 'at', when: { k: 'firstTime' } });
    expect(parseExpression('p.place is ShelfSlot')).toMatchObject({ k: 'is', type: 'ShelfSlot' });
    expect(parseExpression('packed is prefix of expected')).toMatchObject({ k: 'prefix' });
    expect(parseExpression('exists s in Shield where s.place == p')).toMatchObject({ k: 'quant', q: 'exists', where: undefined });
    expect(parseExpression('let x = a in x in xs')).toMatchObject({ k: 'let', value: { k: 'name' }, body: { op: 'in' } });
    expect(parseExpression('450ms + 1.2s')).toMatchObject({ left: { value: 0.45 }, right: { value: 1.2 } });
  });

  test('a rule trigger never swallows the rule arrow', () => {
    const [scenario] = parseScenarios('scenarios for "a" layout "b" { scenario S { M: when a == b after 5ms => x.go(); } }').scenarios;
    expect(scenario.rules[0]).toMatchObject({ module: 'M', trigger: { t: 'when', cond: { op: '==' } }, delay: { value: 0.005 } });
    expect(scenario.rules[0].body[0]).toMatchObject({ s: 'command', action: 'go' });
  });

  test('time units up to days, and a periodic trigger: at t every p', () => {
    const [scenario] = parseScenarios('scenarios for "a" { scenario S { M[feed]: at 1h every 15min => x.go(); M: at 2d => y.go(); } }').scenarios;
    expect(scenario.rules[0]).toMatchObject({ label: 'feed', trigger: { t: 'at', time: { value: 3600 }, every: { value: 900 } } });
    expect(scenario.rules[1].trigger).toMatchObject({ t: 'at', time: { value: 172800 } });
    expect(scenario.rules[1].trigger).not.toHaveProperty('every', expect.anything());
  });

  test('syntax errors carry file positions', () => {
    expect(() => parseSystem('system S {\n  widget W;\n}', 'x.pulse')).toThrow(PulseSyntaxError);
    expect(() => parseSystem('system S {\n  widget W;\n}', 'x.pulse')).toThrow('x.pulse:2:3: unknown declaration "widget"');
  });

  test('scenario variants resolve extends and without', () => {
    const model = furniture('TopToLowerLane');
    expect(model.scenario.rules.some((rule) => rule.label === 'laneTop')).toBe(false);
    expect(model.scenario.rules.filter((rule) => rule.src.includes('Top01, to: lowerFeed.entry')).length).toBe(1);
    expect(() => furniture('Nope')).toThrow(/unknown scenario Nope/);
    expect(() => furniture('TopToLowerLane', { scenarios: (s) => s.replace('without laneTop;', 'without lane;') }))
      .toThrow(/no step labelled lane/);
  });

  test('a lifecycle lists the states of an entity and what moves it; steps name the decision they play', () => {
    const model = furniture();
    const lifecycle = model.lifecycles.get('Cargo.status')!;
    expect(lifecycle.states).toEqual(['Created', 'Active', 'Ready', 'Palletizing', 'Outputting', 'Done']);
    expect(lifecycle.transitions.map((t) => Object.keys(t.cause)[0])).toEqual(['by', 'when', 'by', 'when', 'on']);
    expect(lifecycle.transitions[2]).toMatchObject({ cause: { by: { module: 'Palletization', decision: 'startCargo' } }, guard: { k: 'quant' } });
    expect(model.kinds.get('Cargo')!.fields.find((f) => f.name === 'status')).toMatchObject({ state: true, init: { name: 'Created' } });
    expect(model.modules.get('Palletization')!.decides).toEqual(['composeCargo', 'startCargo', 'releaseNext', 'pack']);
    expect(model.scenario.rules.find((r) => r.label === 'startPallet')).toMatchObject({ module: 'Palletization', decision: 'startCargo' });
  });

  test('`status: lifecycle;` and `lifecycle E` belong together', () => {
    const system = (body: string) => () => parseSystem(`system S { ${body} }`);
    expect(system('entity E { state: lifecycle; }')).toThrow();
    expect(system('entity E { mood: lifecycle; }')).toThrow(/only `status` is a lifecycle, not mood/);
    expect(system('lifecycle E { }')).toThrow(/lifecycle E needs transitions/);
    const details = (from: string | RegExp, to: string) => furniture(undefined, { system: (s) => s.replace(from, to) }).findings.map((f) => f.detail);
    expect(details('status: lifecycle;', '')).toContain('Cargo has no `status: lifecycle;`');
    expect(details(/lifecycle Cargo \{[^}]*\}/, '')).toContain('there is no `lifecycle Cargo { … }`');
  });

  test('entities have traits: located things move, carriers carry, nodes hold; a carrier is not a node', () => {
    const model = furniture();
    expect(model.kinds.get('Part')).toMatchObject({ tag: 'entity', located: true, carries: undefined });
    expect(model.kinds.get('Stack')).toMatchObject({ tag: 'entity', located: true, carries: ['Part', 'Shield'] });
    // A cargo is a planned target set, not a physical thing.
    expect(model.kinds.get('Cargo')).toMatchObject({ tag: 'entity', located: false });
    expect(model.kinds.get('FurnitureSet')).toMatchObject({ tag: 'entity', located: false });
    expect(model.kinds.get('ShieldZone')).toMatchObject({ tag: 'node', holds: 'many' });
    // An arm carries what it holds at its tool: no grip node.
    expect(model.kinds.get('Arm')).toMatchObject({ tag: 'device', carries: ['Entity'], carryAt: { name: 'tool' }, nodes: [] });
    expect([isSubtype(model, 'Stack', 'Node'), isSubtype(model, 'Stack', 'Location'), isSubtype(model, 'ShelfSlot', 'Location')]).toEqual([false, true, true]);
    // `Entity.location` makes known only the kinds that have a location, not every entity.
    const known = knownTypes(model, 'Shipping');
    expect(['Part', 'Shield', 'Stack', 'Node'].every((k) => known.has(k))).toBe(true);
    expect(known.has('FurnitureSet')).toBe(false);
    expect(known.has('Cargo')).toBe(false);
  });

  test('the layout map is the logical view: it declares every node, the groups and the edges', () => {
    const model = furniture();
    const nodes = model.instances.filter((i) => model.kinds.get(i.kind)?.tag === 'node');
    expect(nodes.length).toBe(24);
    expect(nodes.every((i) => i.inMap)).toBe(true);
    expect(model.instances.filter((i) => i.inMap).every((i) => model.kinds.get(i.kind)?.tag === 'node')).toBe(true);
    const moved = furniture(undefined, { layout: (s) => s.replace('    RailStop output at (792, 1300);\n', '').replace('layout FurnitureLine {', 'layout FurnitureLine {\n  RailStop output at (792, 1300);') });
    expect(moved.findings).toEqual([{ kind: 'model', subject: 'output', detail: "node RailStop output is declared outside the layout's map" }]);
    expect(model.edges[0]).toMatchObject({ from: [{ k: 'name', name: 'mll' }], to: [{ k: 'member', field: 'entry' }], by: { name: 'MllRobot' } });
    expect(model.edges.find((e) => e.src.startsWith('rack1'))!.from).toHaveLength(2);
    expect(model.nodeGroups[0]).toMatchObject({ name: 'rack1', members: [{ name: 'R1S1' }, { name: 'R1S2' }] });
  });

  test('a key field names a record type\'s values: specs show as their article', async () => {
    const { show } = await import('../src/core/values');
    const model = furniture();
    expect([...model.keyFields]).toEqual(['article']);
    const spec = { article: 'CAB600L', kind: 'sidePanel', layout: 'Cabinet600Left' };
    expect(show([spec], model.keyFields)).toBe('[CAB600L]');
    expect(show(spec)).toBe('{ article: CAB600L; kind: sidePanel; layout: Cabinet600Left }');
  });

  test('static checks: a fact owned by two knowledge items', () => {
    const model = furniture(undefined, {
      system: (s) => s.replace('facts: Cargo;', 'facts: Cargo, Stack.location;'),
    });
    // Palletization claiming where the stack is: one finding per world item, one per area.
    expect(model.findings.map((f) => [f.kind, f.subject])).toEqual(['storage', 'machining', 'packing', 'shipping']
      .map((area) => ['owned-twice', `Stack.location / Entity.location within ${area}`]));
    expect(model.findings[2].detail).toBe('owned by Palletization (PackingProgress) and world (PackingPosition)');
  });

  test('static checks: undeclared decisions in scenarios and statuses', () => {
    const model = furniture(undefined, {
      system: (s) => s.replace('by Palletization.composeCargo', 'by Palletization.compose').replace('on StackShipped;', 'on Shipped;'),
      scenarios: (s) => s.replace('Palletization.pack: when Left01', 'Palletization.packLeft: when Left01'),
    });
    expect(model.findings).toEqual([
      { kind: 'model', subject: 'Cargo.status', detail: 'Created -> Active by Palletization.compose: Palletization does not declare decision compose' },
      { kind: 'model', subject: 'Cargo.status', detail: 'Outputting -> Done on Shipped: unknown message Shipped' },
      { kind: 'model', subject: 'Palletization.packLeft', detail: 'a scenario step plays a decision Palletization does not declare' },
    ]);
  });

  test('static knowledge checks: a message field the receiver does not need is a leak', () => {
    const model = furniture(undefined, {
      system: (s) => s.replace('message RetrievePart { request: RequestId; spec: PartSpec; }',
        'message RetrievePart { request: RequestId; spec: PartSpec; set: FurnitureSet; }'),
    });
    expect(model.findings).toEqual([
      { kind: 'leak', subject: 'RetrievePart.set', detail: 'Warehouse receives FurnitureSet but reads no knowledge about it' },
    ]);
  });
});
