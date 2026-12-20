// Knowledge blocks use only their own things, and those of the blocks they say they know.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { besides } from '../src/player/models';
import { modelFiles } from './helpers';

const products = 'knowledge Products { entity Product { price: Number; } message Priced { product: id Product; } }';
const orders = (knows = 'knows: Products;') => `knowledge Orders { ${knows} entity Cart { items: list of Product; } entity Order { cart: Cart; } }`;
const found = (...blocks: string[]) => compile({
  scenarioFile: 's.pulse',
  files: { 'x.pulse': `system X { ${blocks.join('\n')} }`, 's.pulse': 'scenarios for "x.pulse" { scenario A { run until 1s; } }' },
}).problems.map((f) => `${f.kind} ${f.subject}: ${f.detail}`);

describe('a knowledge block says what it knows of others', () => {
  test('a whole thing of another block', () => {
    expect(found(products, orders(''))).toEqual(['indirect Orders: does not know Products, but uses it: Cart.items is Product, Order.cart has Product in it']);
    expect(found(products, orders())).toEqual([]);
  });

  test('nothing is passed on: who knows Orders does not know Products through it', () => {
    const stock = (knows: string) => `knowledge Stock { knows: ${knows}; entity Share { order: Order; worth: Number = sum(x in order.cart.items: x.price); } }`;
    expect(found(products, orders(), stock('Orders'))).toEqual(['indirect Stock: does not know Products, but uses it: Share.order has Product in it, Share.worth reads Product.price']);
    expect(found(products, orders(), stock('Orders, Products'))).toEqual([]);
  });

  test('an id needs only the id; a formula that looks through every thing of a kind needs the block', () => {
    const stock = (knows: string, more = '') => `knowledge Stock { ${knows} entity Share { product: id Product; ${more} } }`;
    expect(found(products, stock(''))).toEqual(['indirect Stock: does not know id Product, but uses it: Share.product']);
    expect(found(products, stock('knows: id Product;'))).toEqual([]);
    expect(found(products, stock('knows: id Product;', 'all: Number = sum(p in Product: p.price);'))).toEqual(['indirect Stock: does not know Products, but uses it: Share.all looks through every Product, Share.all reads Product.price']);
  });

  test('a status that a message of another block moves, and a rule', () => {
    const shelf = (knows: string) => `knowledge Shelves { ${knows} entity Label { status: lifecycle; } lifecycle Label { Old -> New on Priced; } constraint Cheap { kind: quality; formula { forall p in Product: p.price < 5 } } }`;
    expect(found(products, shelf(''))).toEqual(['indirect Shelves: does not know Products, but uses it: Label becomes New on Priced, Cheap looks through every Product, Cheap reads Product.price']);
    expect(found(products, shelf('knows: Products;'))).toEqual([]);
  });

  test('constraints of the whole system see everything', () => {
    expect(found(products, 'constraint Cheap { kind: quality; formula { forall p in Product: p.price < 5 } }')).toEqual([]);
  });

  test('it knows what is there, and not itself', () => {
    expect(found(products, orders('knows: Products, Prices;'))).toEqual(['error Orders: knows Prices, which is not described']);
    expect(found(products, orders('knows: Products, Orders;'))).toEqual(['error Orders: says that it knows itself']);
  });
});

test('the models use nothing without saying so', () => {
  const open = (path: string) => {
    const folder = `../src/models/${path.slice(0, path.lastIndexOf('/') + 1)}`;
    const files = besides(modelFiles, folder);
    return compile({ scenarioFile: path.slice(path.lastIndexOf('/') + 1), files }).problems.filter((f) => f.kind === 'indirect').map((f) => `${f.subject}: ${f.detail.match(/^does not know (.*), but/)![1]}`);
  };
  expect(open('shop/scenarios/last-lamp.pulse')).toEqual([]);
  expect(open('furniture/scenarios/cabinet-is-shipped.pulse')).toEqual([]);
  expect(open('healthcare/scenarios/ben-is-ill-for-three-weeks.pulse')).toEqual([]);
  expect(open('energy/scenarios/summer-day-goes-wrong.pulse')).toEqual([]);
});
