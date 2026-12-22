// `start { change … }`: a variation says what is different at the start, and nothing else.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { formatRun } from '../src/core/report';
import { simulate } from '../src/core/runtime';
import { coloured } from '../src/language/colours';
import { formatPulse } from '../src/language/format';
import { base as inBase, furniture } from './helpers';

const system = `system X {
  unit EUR;
  knowledge All {
    entity Lamp { price: EUR; twice: EUR = price * 2; note: Text?; }
    entity Offer { price: EUR; }
    entity Slot[n: Number] { free: Number; }
    message Show { price: EUR; }
  }
  module A { knows: All; sends: Show; }
  module B { knows: All; }
}`;
const base = `scenario Base {
    run until 1h;
    Lamp Desk { price: 80; }
    Offer Best { price: Desk.twice; }
    for n in [1, 2] { Slot[n] { free: 5; } }
    story Tell at 1s { A -> Show(Best.price) -> B }
  }`;
const play = (body: string, name?: string, more: Record<string, string> = {}) => {
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': `${more['base.pulse'] ? 'import Base from "base.pulse";\n' : ''}scenarios for "x.pulse" {\n  ${body}\n}`, ...more } }, name));
  return { run, errors: run.model.problems.filter((p) => p.kind === 'error').map((p) => `${p.subject}: ${p.detail}`), at: (name: string) => inBase(run.views[0].state.get(name)!.fields) };
};
const refuses = (body: string, name = 'V') => { try { play(body, name); } catch (error) { return (error as Error).message; } return 'nothing'; };

test('only what is different is written, and what is worked out from it follows', () => {
  const { run, errors, at } = play(`${base}\n  scenario V extends Base { start { change Desk { price: 50; note: "used"; } } }`, 'V');
  expect(errors).toEqual([]);
  expect(at('Desk')).toMatchObject({ price: 50, twice: 100, note: 'used' });
  expect(inBase(run.messages[0].payload.price)).toBe(100);
  expect(formatRun(run)).toContain('Different at the start\n  Desk.price is 50, was 80\n  Desk.note is "used", was not given');
  // `self.` is what it was, as in a story, also through several variations.
  const half = play(`${base}\n  scenario V extends Base { start { change Desk { price: self.price / 2; } } }\n  scenario W extends V { start { change Desk { price: self.price + 1; } } }`, 'W');
  expect([half.errors, half.at('Desk').price, half.at('Desk').twice]).toEqual([[], 41, 82]);
  expect(half.run.model.startsWith).toEqual([{ name: 'Desk', field: 'price', value: 'self.price + 1', was: 'self.price / 2' }]);
  // The base is as it was.
  expect(play(`${base}\n  scenario V extends Base { start { change Desk { price: 50; } } }`, 'Base').at('Desk').price).toBe(80);
});

test('things with a key, in a loop, and a variation of a variation in another file', () => {
  const { errors, at, run } = play(`scenario V extends Base { start { for n in [1, 2] { change Slot[n] { free: n; } } change Desk { price: 50; } } }
  scenario W extends V { start { change Slot[2] { free: 0; } } }`, 'W', { 'base.pulse': `scenarios for "x.pulse" { ${base} }` });
  expect(errors).toEqual([]);
  expect([at('Slot[1]').free, at('Slot[2]').free, at('Desk').price]).toEqual([1, 0, 50]);
  expect(run.model.startsWith.find((x) => x.name === 'Slot[2]')).toEqual({ name: 'Slot[2]', field: 'free', value: '0', was: '2' });
});

test('something can start in another place, and the equipment of the layout can be different', () => {
  const run = furniture('cabinet-is-shipped', undefined, (s) => s.replace('run until 600s;', 'run until 1s;\n    start { change WarehouseRobot1 { cycle: 90s; } }'));
  expect(run.model.problems.filter((p) => p.kind === 'error')).toEqual([]);
  expect(inBase(run.views[0].state.get('WarehouseRobot1')!.fields.cycle)).toBe(90);
  const placed = `scenarios for "p.pulse" { scenario A { run until 1s; Spot Here; Spot There; Box Red in Here; } scenario B extends A { start { change Red in There; } } }`;
  const files = { 'p.pulse': 'system P { knowledge All { entity Box located; node Spot; } }', 'p.layout.pulse': 'layout P { map { Spot X at (0, 0); } }', 's.pulse': placed };
  const moved = simulate(compile({ scenarioFile: 's.pulse', files }, 'B'));
  expect(moved.views[0].state.get('Red')!.fields.location).toEqual({ ref: 'There' });
});

test('what is wrong is said', () => {
  const errors = (start: string) => play(`${base}\n  scenario V extends Base { start { ${start} } }`, 'V').errors.join('\n');
  expect(errors('change Desc { price: 1; }')).toContain('changes Desc, but no such thing is there from the start');
  expect(errors('change Desk { cost: 1; }')).toContain('Desk: Lamp has no cost');
  expect(errors('change Desk { twice: 1; }')).toContain('Desk.twice: is calculated');
  const told = (body: string) => refuses(`${base}\n  scenario V extends Base { ${body} }`);
  expect(told('Lamp Desk { price: 50; }')).toContain('scenario V: Desk is already there in Base. Say what is different: start { change Desk { … } }');
  expect(told('change Desk { price: 50; }')).toContain('is written start { change');
  expect(told('start { Lamp New { price: 1; } }')).toContain('at the start something that is there is different');
  expect(told('start { change Desk by A { price: 1; } }')).toContain('nobody does it');
  expect(told('start { } start { }')).toContain('there is one start');
});

test('it is formatted, and coloured only where it begins the block', () => {
  const source = 'scenarios for "x.pulse" {\n  scenario V extends Base {\n    start {\n      change Desk { price: 50; }\n    }\n\n    story S for (a, start) in [(Desk, 5s)] at start {\n    }\n  }\n}\n';
  expect(formatPulse(source).replace(/ at start \{\}/, ' at start {\n    }')).toBe(source);
  expect(coloured(source).filter((c) => c.text === 'start').map((c) => c.colour)).toEqual(['control', 'field', 'field']);
});
