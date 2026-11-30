import { describe, expect, test } from 'vitest';
import { parsePulse, PulseSyntaxError } from '../src/language/parser';
import furnitureSource from '../src/models/furniture-line.pulse?raw';

describe('Pulse source', () => {
  test('parses the furniture line and its knowledge boundaries', () => {
    const system = parsePulse(furnitureSource, 'furniture-line.pulse');
    expect(system.name).toBe('FurnitureLine');
    expect(system.declarations.map(({ kind, name }) => `${kind} ${name}`)).toEqual(expect.arrayContaining([
      'topology Line',
      'world PhysicalLine',
      'module Warehouse',
      'module Machining',
      'knowledge MachiningResult',
      'constraint NoPartOverlap',
    ]));
    const stock = system.declarations.find(({ name }) => name === 'PhysicalStock');
    expect(stock?.entries.find(({ key }) => key === 'facts')?.values).toMatchObject([
      { kind: 'reference', path: ['Part', 'blank'] },
      { kind: 'reference', path: ['Part', 'location'] },
      { kind: 'reference', path: ['ShelfSlot', 'occupants'] },
    ]);
  });

  test('parses comments, literals, and optional names', () => {
    const source = 'system Cell {\n  // A quoted value can contain //\n  entity Trial { initial amount: -2.5, "// quoted"; }\n}';
    const [entity] = parsePulse(source).declarations;
    expect(entity.entries).toMatchObject([{
      key: 'initial',
      name: 'amount',
      values: [{ kind: 'number', value: -2.5 }, { kind: 'string', value: '// quoted' }],
    }]);
    expect(entity.at).toEqual({ line: 3, column: 3 });
  });

  test('reports syntax errors and source locations', () => {
    const read = () => parsePulse('system Cell {\r\n  entity Part { state location: Place }\r\n}', 'sample.pulse');
    expect(read).toThrow(PulseSyntaxError);
    expect(read).toThrow('sample.pulse:2:39: expected ";"');
  });

  test.each(['assumption', 'hole', 'scenario'])('treats %s as an unknown system declaration', (kind) => {
    expect(() => parsePulse(`system Cell { ${kind} Draft {} }`)).toThrow(`unknown declaration "${kind}"`);
  });
});
