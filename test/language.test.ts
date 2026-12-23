import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { isSubtype } from '../src/core/model';
import { simulate } from '../src/core/runtime';
import { parseExpression, parseScenarios, parseSystem, PulseSyntaxError } from '../src/language/parser';
import reference from '../plugins/pulse/skills/pulse/references/language.md?raw';
import extension from '../editors/vscode-pulse/package.json';
import { COLOURS } from '../src/language/colours';
import { furniture } from './helpers';

const model = furniture('cabinet-is-shipped').model;
/** What the static checks say after changing the furniture line. */
const staticProblems = (from: string | RegExp, to: string) => furniture('cabinet-is-shipped', undefined, (s) => s.replace(from, to)).model.problems.map((f) => f.detail);

describe('Pulse language', () => {
  test('parses the furniture line: system, layout and scenarios', () => {
    expect([...model.modules.keys()]).toEqual(['SetCatalog', 'Palletization', 'Warehouse', 'Machining', 'Shipping']);
    expect([...model.domains.keys()]).toEqual(['Parts', 'FurnitureSets', 'Plant', 'Moving', 'Storage', 'Milling', 'PlantStop', 'Packing', 'Dispatch', 'Machining', 'Shipping']);
    expect(model.modules.get('Warehouse')).toMatchObject({ knows: ['Parts', 'Plant', 'Moving', 'Storage', 'PlantStop', 'id PartRequest'], writes: ['StoredPart'], reads: [] });
    expect(model.modules.get('Warehouse')!.receives).toEqual(['RequestPart', 'PartIn', 'TransferDone', 'Ready', 'Arrived', 'Deliver']);
    expect(model.problems).toEqual([]);
  });

  test('expression precedence: implication, for, is, exists where', () => {
    const e = parseExpression('if a and b then c or d');
    expect(e).toMatchObject({ k: 'binary', op: '=>', left: { op: 'and' }, right: { op: 'or' } });
    expect(parseExpression('if a then b else c')).toMatchObject({ k: 'if' });
    expect(() => parseExpression('a => b')).toThrow('unexpected "=>"');
    expect(parseExpression('x == 1 for 1d and y')).toMatchObject({ op: 'and', left: { k: 'for', e: { op: '==' }, over: { value: 86400 } } });
    expect(parseExpression('p.place is ShelfSlot')).toMatchObject({ k: 'is', type: 'ShelfSlot' });
    expect(parseExpression('exists s in Shield where s.place == p')).toMatchObject({ k: 'quant', q: 'exists', where: undefined });
    expect(parseExpression('let x = a in x in xs')).toMatchObject({ k: 'let', value: { k: 'name' }, body: { op: 'in' } });
    expect(parseExpression('450ms + 1.2s')).toMatchObject({ left: { value: 0.45 }, right: { value: 1.2 } });
  });

  test('a state that waits until something holds', () => {
    const { decls: [device] } = parseSystem('system S { device D { in Waiting { wait until a == b; Going; } in Going {} } }');
    expect(device).toMatchObject({ states: [{ name: 'Waiting', body: [{ s: 'until', cond: { op: '==' }, body: [] }, { s: 'go', state: 'Going' }] }, { name: 'Going' }] });
  });

  test('stories start at a time, again after a while, or after other stories; time units up to days', () => {
    const [{ stories }] = parseScenarios('scenarios for "a" { scenario S { story A at 1h every 15min { } story B at 2d { } story C after A, B { X -> M(1) -> Y X does act(2) Z -> N() -> X } } }').scenarios;
    expect(stories[0]).toMatchObject({ start: { value: 3600 }, every: { value: 900 }, after: [] });
    expect(stories[1]).toMatchObject({ start: { value: 172800 }, every: undefined });
    expect(stories[2]).toMatchObject({ start: undefined, after: ['A', 'B'], lines: [{ message: 'M', to: ['Y'] }, { message: 'act', to: [] }, { message: 'N', to: ['X'] }] });
  });

  test('the older form is gone', () => {
    expect(() => parseSystem('system S { knowledge K { owner: M; facts: A; } }')).toThrow(/knowledge holds entities/);
    expect(() => parseSystem('system S { module M { decides: x; } }')).toThrow(/unknown entry "decides"/);
    expect(() => parseSystem('system S { signal X; }')).toThrow(/unknown declaration "signal"/);
    expect(() => parseScenarios('scenarios for "a" { scenario S { M: at 1s => x.go(); } }')).toThrow(PulseSyntaxError);
  });

  test('syntax errors carry file positions', () => {
    expect(() => parseSystem('system S {\n  widget W;\n}', 'x.pulse')).toThrow(PulseSyntaxError);
    expect(() => parseSystem('system S {\n  widget W;\n}', 'x.pulse')).toThrow('x.pulse:2:3: unknown declaration "widget"');
  });

  test('an unknown scenario, and a story that follows an unknown one', () => {
    expect(() => furniture('cabinet-is-shipped', 'Nope')).toThrow(/unknown scenario Nope/);
    expect(staticProblems('story Ship after StackTop', 'story Ship after StakTop')).toEqual(['starts after StakTop, which is not a story']);
  });

  test('`status: lifecycle;` and `lifecycle E` belong together', () => {
    const system = (body: string) => () => parseSystem(`system S { ${body} }`);
    expect(system('entity E { state: lifecycle; }')).toThrow();
    expect(system('entity E { mood: lifecycle; }')).toThrow(/only `status` is a lifecycle, not mood/);
    expect(system('lifecycle E { }')).toThrow(/lifecycle E needs transitions/);
    expect(model.lifecycles.get('Shipment.status')).toMatchObject({ states: ['Planned', 'ShieldLaid', 'Stacked', 'OnChariot'], transitions: [{ on: 'Shifted' }, { on: 'CargoStacked' }, { on: 'Shifted' }] });
    expect(staticProblems(/(zone: id PalletizationZone;\n {6})status: lifecycle;/, '$1')).toContain('Shipment has no `status: lifecycle;`');
    expect(staticProblems(/lifecycle Shipment \{[^}]*\}/, '')).toContain('there is no `lifecycle Shipment { … }`');
    expect(staticProblems('ShieldLaid -> Stacked on CargoStacked;', 'ShieldLaid -> Stacked on CargoStaked;')).toContain('ShieldLaid -> Stacked on CargoStaked: unknown message CargoStaked');
  });

  test('things on the floor and records: objects lie somewhere, carriers carry, nodes hold; a carrier is not a node', () => {
    // The record of a part, and the panel on the floor whose label names it.
    expect(model.kinds.get('Part')).toMatchObject({ tag: 'entity', located: false });
    expect(model.kinds.get('Part')!.object).toBeUndefined();
    expect(model.kinds.get('RealPart')).toMatchObject({ tag: 'entity', object: true });
    expect(model.kinds.get('Stack')).toMatchObject({ object: true, carries: ['RealPart', 'Shield'] });
    expect(model.kinds.get('Package')).toMatchObject({ object: true, union: ['RealPart', 'Shield', 'Stack'] });
    // A cargo is a plan, not a physical thing.
    expect(model.kinds.get('Cargo')).toMatchObject({ tag: 'entity', located: false });
    expect(model.kinds.get('ShieldZone')).toMatchObject({ tag: 'node', holds: 'many' });
    // An arm holds what it takes in its tool, an element; a vacuum gripper takes parts only.
    expect(model.kinds.get('Arm')!.fields.find((f) => f.name === 'tool')).toMatchObject({ element: true, carries: ['RealPart'] });
    expect([isSubtype(model, 'Stack', 'Node'), isSubtype(model, 'Stack', 'Location'), isSubtype(model, 'ShelfSlot', 'Location'), isSubtype(model, 'Shield', 'Package')]).toEqual([false, true, true, true]);
  });

  test('the layout map is the logical view: it declares every node, the groups and the edges', () => {
    const nodes = model.instances.filter((i) => model.kinds.get(i.kind)?.tag === 'node');
    expect(nodes.length).toBe(24);
    expect(nodes.every((i) => i.inMap)).toBe(true);
    const outside = (s: string) => s.replace('    RailStop output at (792, 1300);\n', '').replace('layout FurnitureLine {', 'layout FurnitureLine {\n  RailStop output at (792, 1300);');
    expect(furniture('cabinet-is-shipped', undefined, outside).model.problems).toEqual([{ kind: 'error', subject: 'output', detail: "node RailStop output is declared outside the layout's map" }]);
    expect(model.edges[0]).toMatchObject({ from: [{ k: 'name', name: 'mll' }], to: [{ k: 'member', field: 'entry' }], by: { name: 'MllRobot' } });
    expect(model.nodeGroups[0]).toMatchObject({ name: 'rack1', members: [{ name: 'R1S1' }, { name: 'R1S2' }] });
  });

  test('a key field names a record type\'s values', async () => {
    const { show } = await import('../src/core/values');
    const spec = { article: 'CAB600L', kind: 'sidePanel' };
    expect(show([spec], new Set(['article']))).toBe('[CAB600L]');
    expect(show(spec)).toBe('{ article: CAB600L; kind: sidePanel }');
  });

  test('writes name data that exists; a module does not read what is not its own', () => {
    expect(staticProblems('writes: StoredPart;', 'writes: StoredPart, Shelf;')).toEqual(['writes Shelf, which is not described']);
    expect(staticProblems('writes: StoredPart;', 'writes: StoredPart, Part.colour;')).toContain('writes Part.colour; Part has no colour');
    expect(() => staticProblems('writes: StoredPart;', 'writes: StoredPart;\n    reads: Part;')).toThrow('a module does not read what is not its own: it asks the owner in a message, or is sent a copy');
  });

  test('a value must fit: any node or carrier is a Location, a word is not', () => {
    expect(staticProblems('Shipping -> Drive(output)', 'Shipping -> Drive(zone1)')).toEqual(['Drive.to is RailStop; given PalletizationZone']);
    expect(staticProblems('CabinetCargo.articles, upper)', '[CAB600L, Stack01], upper)')).toEqual(['MillParts names Stack01, a thing on the floor: only the world and devices touch it; the system knows of it by what it is told, a place or a record', 'MillParts.articles is Article; given Stack']);
    expect(staticProblems('[upper, upper, upper]', '[upper, middle, upper]')).toEqual(['PartsAreIn.sides is upper, lower; given middle']);
    expect(staticProblems('Deliver(Left01, upperFeed.entry)', 'Deliver(Left01, upperFeed.entri)')).toEqual(['Deliver.to is Location; given a word']);
  });

  test('what a module is told it must understand', () => {
    // The warehouse would learn about the cargo a part is for.
    expect(staticProblems('message Deliver { part: id Part;', 'message Deliver { cargo: Cargo; part: id Part;')).toContainEqual(expect.stringMatching(/^must know Packing: .*Deliver carries Cargo/));
  });

  test('what a device says is a message like any other, with the values of its state and its own', () => {
    expect(staticProblems('message StoppedAt { stop: id RailStop; }', 'message StoppedAt { at: id RailStop; }')).toContain('going into StoppedAt says it, and StoppedAt carries at: give the state or Chariot a value named at');
  });
});

describe('the skill\'s language reference', () => {
  const blocks = [...reference.matchAll(/```pulse\n([\s\S]*?)```/g)].map((m) => m[1]);

  test('its complete model runs without a finding', () => {
    const model = compile({ scenarioFile: 'ann-buys.pulse', files: { '../shop.pulse': blocks[0], 'ann-buys.pulse': blocks[1] } });
    expect(model.problems).toEqual([]);
    const run = simulate(model);
    expect([run.violations, run.knowledgeViolations, run.staleCopies]).toEqual([[], [], []]);
    expect(run.views.at(-1)!.state.get('AnnOrder')!.fields.status).toBe('Accepted');
  });

  test('its lines that make and change things are valid', () => {
    const lines = blocks.find((b) => b.startsWith('Mia -> AddProduct'))!;
    expect(() => parseScenarios(`scenarios for "x.pulse" { scenario S { run until 1h; story A at 0s { ${lines} } } }`)).not.toThrow();
  });
});

test('VS Code shows the colours of the player', () => {
  const { contributes } = extension;
  const rules = contributes.configurationDefaults['editor.semanticTokenColorCustomizations']['[*Dark*]'].rules;
  const named = Object.fromEntries(Object.entries(COLOURS).map(([kind, colour]) => [`pulse${kind[0].toUpperCase()}${kind.slice(1)}`, colour]));
  expect(rules).toEqual(Object.fromEntries(Object.entries(named).map(([type, colour]) => [`${type}:pulse`, colour])));
  expect(contributes.semanticTokenTypes.map((t) => t.id)).toEqual(Object.keys(named));
});

test('a formula can name an item and its place in the list', () => {
  const at = (formula: string) => {
    const system = `system S { knowledge K { entity E { a: List<Number>; b: List<Number>; out: List<Number> = ${formula}; } } constraint Small { kind: quality; formula { forall x, i in first(map(e in E: e.a)): x < 3 } } }`;
    const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': 'scenarios for "x.pulse" { scenario A { run until 1s; E One { a: [1, 2, 3]; b: [10, 20, 30]; } } }' } }));
    expect(run.model.problems).toEqual([]);
    return { x: run.views.at(-1)!.state.get('One')!.fields.out, violated: run.violations.map((v) => v.key) };
  };
  expect(at('map(x, i in a: x + b[i])')).toEqual({ x: [11, 22, 33], violated: ['2'] });
  expect(at('map(x, i in a where i > 0: x)').x).toEqual([2, 3]); // the place in the whole list
  expect(at('[count(x, i in a where i < 2), sum(x, i in a: x * b[i])]').x).toEqual([2, 140]);
});
