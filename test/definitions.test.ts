// Ctrl+click in VS Code: from a name to where it is defined.
import { expect, test } from 'vitest';
import { definitionAt } from '../src/language/definitions';
import { modelFiles } from './helpers';

const root = '../src/models/';
/** Clicks on `word` in the first line that has `line`, and gives the line it leads to. */
const click = (file: string, line: string, word: string, files = modelFiles) => {
  const lines = files[root + file].split('\n');
  const n = lines.findIndex((l) => l.includes(line));
  const found = definitionAt(root + file, n + 1, lines[n].indexOf(word, lines[n].indexOf(line)) + 2, (path) => files[path]);
  return found && `${found.file.replace(/^.*\//, '')}: ${files[found.file].split('\n')[found.line - 1].trim()}`;
};
const lamp = 'shop/scenarios/last-lamp.pulse';

test('a scene, from where it is played and imported, and the file it is in', () => {
  const scene = 'scenes.pulse: scene PrepareOrder(order, packing, payment) {';
  expect(click(lamp, 'play PrepareOrder', 'PrepareOrder')).toBe(scene);
  expect(click(lamp, 'import', 'PrepareOrder')).toBe(scene);
  expect(click(lamp, 'import', '"scenes')).toBe(`scenes.pulse: ${modelFiles[`${root}shop/scenarios/scenes.pulse`].split('\n')[0]}`);
  expect(click('shop/scenarios/scenes.pulse', 'new Order order', 'order by')).toBe(scene);
});

test('messages, modules and kinds are in the system', () => {
  expect(click(lamp, 'Ben -> PlaceOrder', 'PlaceOrder')).toMatch(/^shop.pulse: message PlaceOrder /);
  expect(click(lamp, 'Ben -> PlaceOrder', 'Checkout')).toBe('shop.pulse: module Checkout {');
  expect(click(lamp, 'new Cart BenCart', 'Cart')).toBe('shop.pulse: entity Cart {');
  expect(click('shop/shop.pulse', 'receives: ', 'x')).toBeUndefined();
});

test('things are where they are made, or given to the scene that makes them; stories and scenarios too', () => {
  expect(click(lamp, 'Ben -> PlaceOrder', 'BenCart')).toBe('last-lamp.pulse: new Cart BenCart by Ben { items: [Lamp]; }');
  expect(click(lamp, 'Ben -> PlaceOrder', 'Ben ')).toBe('last-lamp.pulse: Customer Ben;');
  expect(click(lamp, 'HoldRefused(BenPayment', 'BenPayment')).toBe('last-lamp.pulse: play PrepareOrder(BenOrder, BenPacking, BenPayment)');
  const cabinet = 'furniture/scenarios/cabinet-is-shipped.pulse';
  expect(click(cabinet, 'extends PartsAreStored', 'PartsAreStored')).toBe('parts-are-stored.pulse: scenario PartsAreStored {');
  expect(click(cabinet, 'after StartCargo', 'StartCargo')).toMatch(/^parts-are-stored.pulse: story StartCargo /);
  expect(click(cabinet, 'WarehouseRobot1', 'WarehouseRobot1')).toMatch(/^furniture-line.layout.pulse: Arm WarehouseRobot1/);
});

test('a field leads nowhere, and neither does a name that is not defined', () => {
  expect(click(lamp, 'LampStock.availability', 'availability')).toBeUndefined();
  const files = { ...modelFiles, [root + lamp]: `${modelFiles[root + lamp]}\nstory Broken { Ben -> Nope(` };
  expect(click(lamp, 'Nope(', 'Nope', files)).toBeUndefined();
  expect(click(lamp, 'Ben -> PlaceOrder', 'Checkout', files)).toBe('shop.pulse: module Checkout {');
});

test('the extension puts these files into one, where no name may be there twice', () => {
  const sources = import.meta.glob<string>('../src/language/*.ts', { query: '?raw', import: 'default', eager: true });
  const build = (import.meta.glob<string>('../editors/vscode-pulse/build.mjs', { query: '?raw', import: 'default', eager: true }))['../editors/vscode-pulse/build.mjs'];
  const bundled = [...build.matchAll(/read\('(\w+\.ts)'\)/g)].map((m) => m[1]);
  expect(bundled).toContain('definitions.ts');
  const names = bundled.flatMap((file) => [...sources[`../src/language/${file}`].matchAll(/^(?:export )?(?:const|function|class) (\w+)/gm)].map((m) => m[1]));
  expect(names.filter((name, k) => names.indexOf(name) !== k)).toEqual([]);
});
