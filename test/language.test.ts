import { describe, expect, test } from 'vitest';
import { parseExpression, parseScenarios, parseSystem, PulseSyntaxError } from '../src/language/parser';
import { furniture, sources } from './helpers';

describe('Pulse language', () => {
  test('parses the furniture line system, layout and scenarios', () => {
    const model = furniture();
    expect([...model.modules.keys()]).toEqual(['SetCatalog', 'Palletization', 'Warehouse', 'Machining', 'Shipping']);
    expect(model.messages.size).toBe(8);
    expect(model.constraints.map((c) => c.name)).toContain('CorrectFurnitureSet');
    expect(model.knowledge.get('StoragePosition')).toMatchObject({ owner: 'world', facts: [{ kind: 'Material', field: 'place', area: 'storage' }] });
    expect(model.modules.get('Warehouse')?.doc).toMatch(/Knows nothing about furniture sets/);
    expect(model.findings).toEqual([]);
    expect(parseScenarios(sources.scenarios).scenarios.map((s) => s.name)).toEqual([
      'CabinetShift', 'TopToLowerLane', 'PalletizationWatchesStorage', 'StartBeforeFullSet', 'PartsBeforeShield',
      'WrongPackingOrder', 'Teleport',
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

  test('static knowledge checks: a message field the receiver does not need is a leak', () => {
    const model = furniture(undefined, {
      system: (s) => s.replace('message RetrievePart { request: RequestId; blank: Blank; }',
        'message RetrievePart { request: RequestId; blank: Blank; set: FurnitureSet; }'),
    });
    expect(model.findings).toEqual([
      { kind: 'leak', subject: 'RetrievePart.set', detail: 'Warehouse receives FurnitureSet but needs no knowledge about it' },
    ]);
  });
});
