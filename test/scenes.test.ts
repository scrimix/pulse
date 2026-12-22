// `scene Name(…) { … }` and `play Name(…)`: lines written once and played by name. They must run exactly as if written in the story.
import { describe, expect, test } from 'vitest';
import { compile, scenarioNames } from '../src/core/compile';
import { formatRun } from '../src/core/report';
import { simulate } from '../src/core/runtime';
import { coloured } from '../src/language/colours';
import { formatPulse } from '../src/language/format';
import { readLines } from '../src/language/scenes';
import { codeFiles, codeLines } from '../src/player/code';
import { modelEntries } from '../src/player/models';
import { base, allFiles } from './helpers';

const system = `system X {
  unit EUR;
  knowledge All {
    type Quarter = Interval every 15min;
    entity Person;
    entity Bill { person: id Person; price: EUR; }
    message Ask { person: id Person; price: EUR; }
    message Pay { bill: Bill; }
    message Tell { at: Time; }
  }
  module Shop { knows: All; writes: Bill; }
  module Bank { knows: All; }
}`;
const billing = `  scene MakeBill(person, bill, price) {
    Bank -> Ask(person, price) -> Shop
    new Bill bill by Shop from Ask { person; price; }
  }`;
const block = (body: string) => `scenarios for "x.pulse" {\n${body}\n}\n`;
const scenario = (story: string) => `  scenario S {\n    run until 1h;\n    Person Ann;\n    Person Ben;\n    story T at 5s {\n${story}\n    }\n  }`;
const play = (text: string, more: Record<string, string> = {}, name?: string) => {
  const sources = { scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': text, ...more } };
  const run = simulate(compile(sources, name));
  return { run, sources, told: run.events.map((e) => `${e.time} ${e.kind} ${e.label}`), errors: run.model.problems.map((p) => `${p.subject}: ${p.detail}`) };
};
const refuses = (text: string, more?: Record<string, string>) => { try { play(text, more); } catch (error) { return (error as Error).message; } return 'nothing'; };

describe('a scene', () => {
  const twice = '      play MakeBill(Ann, AnnBill, 3)\n      Shop -> Pay(AnnBill) -> Bank\n      play MakeBill(bill: BenBill, person: Ben, price: 1 + 3)';
  const byHand = play(block(scenario(`Bank -> Ask(Ann, 3) -> Shop
    new Bill AnnBill by Shop from Ask { person; price; }
    Shop -> Pay(AnnBill) -> Bank
    Bank -> Ask(Ben, 1 + 3) -> Shop
    new Bill BenBill by Shop from Ask { person; price; }`)));

  test('runs as if written in the story, with values in their order or by name', () => {
    const played = play(block(`${billing}\n${scenario(twice)}`));
    expect(played.errors).toEqual([]);
    expect(played.told).toEqual(byHand.told);
  });

  test('is imported from another file, and an event says where its line is and what played it', () => {
    const { run, told, errors, sources } = play(`import MakeBill from "more/scenes.pulse";\n${block(scenario(twice))}`, { 'more/scenes.pulse': block(billing).replace('x.pulse', '../x.pulse') });
    expect([errors, told]).toEqual([[], byHand.told]);
    expect(run.events.filter((e) => e.line).map((e) => [e.file, e.line, e.played?.map((p) => [p.scene, p.file, p.line])]).slice(0, 3)).toEqual([
      ['more/scenes.pulse', 3, [['MakeBill', undefined, 8]]],
      ['more/scenes.pulse', 4, [['MakeBill', undefined, 8]]],
      [undefined, 9, undefined],
    ]);
    expect(codeFiles(sources).map((f) => f.path)).toEqual(['x.pulse', 's.pulse', 'more/scenes.pulse']);
  });

  test('plays other scenes, in a loop too, but never itself', () => {
    const nested = `${billing}
  scene BillAndPay(who, note) {
    play MakeBill(who, note, 3)
    Shop -> Pay(note) -> Bank
  }`;
    const { run, errors } = play(block(`${nested}\n${scenario('for (who, note) in [(Ann, AnnBill), (Ben, BenBill)] { play BillAndPay(who, note) }')}`));
    expect(errors).toEqual([]);
    expect(run.messages.map((m) => m.type)).toEqual(['Ask', 'Pay', 'Ask', 'Pay']);
    expect(run.events.find((e) => e.kind === 'message')!.played!.map((p) => p.scene)).toEqual(['BillAndPay', 'MakeBill']);
    expect(refuses(block(`  scene A() { play B() }\n  scene B() { play A() }\n${scenario('play A()')}`))).toContain('scene A plays itself');
  });

  test('of a file that is extended, also the one that is played', () => {
    const base = block(`${billing}\n${scenario('play MakeBill(Ann, AnnBill, 3)')}`);
    const { run, errors } = play(`import S from "base.pulse";\n${block('  scenario More extends S { story Pays after T { Shop -> Pay(AnnBill) -> Bank } }')}`, { 'base.pulse': base });
    expect(errors).toEqual([]);
    expect(run.events.filter((e) => e.kind === 'message').map((e) => [e.file, e.played?.[0].file])).toEqual([['base.pulse', 'base.pulse'], [undefined, undefined]]);
    const circle = play(`import S from "base.pulse";\n${block(`${billing}\n  scenario More extends S { }`)}`, { 'base.pulse': `import MakeBill from "s.pulse";\n${block(scenario('play MakeBill(Ann, AnnBill, 3)'))}` });
    expect(circle.run.events.find((e) => e.kind === 'message')).toMatchObject({ line: 4, file: undefined, played: [{ scene: 'MakeBill', file: 'base.pulse' }] });
  });

  test('can be given a quarter', () => {
    const scene = '  scene Close(q: Quarter) { Bank -> Tell(q.end) -> Shop }';
    for (const line of ['play Close(0:15)', 'for q: Quarter in 0:15..0:30 { play Close(q) }']) {
      const { run, errors } = play(block(`${scene}\n${scenario(line)}`));
      expect(errors).toEqual([]);
      expect(run.messages.map((m) => base(m.payload.at))).toEqual([1800]);
    }
  });

  test('uses a message only if it, or the story before it, has sent it', () => {
    const scene = '  scene Bills(bill) { new Bill bill by Shop from Ask { person; price; } }';
    expect(play(block(`${scene}\n${scenario('Bank -> Ask(Ann, 3) -> Shop\nplay Bills(AnnBill)')}`)).errors).toEqual([]);
    const { errors, run } = play(block(`${scene}\n${scenario('play Bills(AnnBill)')}`));
    expect(errors).toContain('T, line 8, in Bills, line 2: Shop makes AnnBill from Ask, which it has not heard');
    expect(formatRun(run)).toContain('in Bills, line 2');
  });

  test('that makes the same thing twice is reported', () => {
    const { errors } = play(block(`${billing}\n${scenario('play MakeBill(Ann, AnnBill, 3)\nplay MakeBill(Ann, AnnBill, 3)')}`));
    expect(errors.join('\n')).toContain('AnnBill would come into being again each time MakeBill is played');
  });

  test('what is wrong is said', () => {
    const told = (line: string) => refuses(block(`${billing}\n${scenario(line)}`));
    expect(told('play Nope()')).toContain('there is no scene Nope');
    expect(told('play MakeBill(Ann)')).toContain('scene MakeBill(person, bill, price) is not given bill, price');
    expect(told('play MakeBill(Ann, AnnBill, 3, 4)')).toContain('is given 4 values');
    expect(told('play MakeBill(Ann, AnnBill, cost: 3)')).toContain('has no cost');
    expect(told('play MakeBill(Ann, AnnBill, bill: AnnBill)')).toContain('bill is given twice');
    expect(told('play MakeBill(person: Ann, AnnBill, 3)')).toContain('after a named value, every value is named');
    expect(refuses(block(`  scene A(x, x) { }\n${scenario('')}`))).toContain('x is named twice');
    // Also in a scene that nobody plays.
    expect(refuses(block(`  scene A(x) { Bank -> }\n${scenario('')}`))).toContain('s.pulse:2:24');
    expect(refuses(block(`  scene A(list) { for x in list { Bank -> Ask(x, 1) -> Shop } }\n${scenario('play A([Ann, Ben])')}`))).toBe('nothing');
    expect(refuses(`import MakeBill from "o.pulse";\n${block(scenario(''))}`, { 'o.pulse': 'scenarios for "y.pulse" { }' })).toContain('o.pulse plays y.pulse, another system than s.pulse');
    expect(refuses(block('  scenario B extends S from "o.pulse" { }'))).toContain('import S from');
  });
});

test('a file with only scenes is not offered to play', () => {
  const files = Object.fromEntries(Object.entries(allFiles).map(([path, text]) => [path.replace('../src/models/', ''), text]));
  expect(scenarioNames({ files, scenarioFile: 'shop/scenarios/scenes.pulse' })).toEqual([]);
  expect(modelEntries(files).map((m) => m.label).filter((label) => label.startsWith('shop/'))).not.toContain('shop/scenes');
  expect(refuses(block(billing))).toContain('there is no scenario in this file');
});

test('a play line is a line of its own, and scenes and the things they are given have their colours', () => {
  const source = `import MakeBill from "scenes.pulse";\n\n${block(`${billing}\n${scenario('      play MakeBill(Ann, AnnBill, 3)\n      Shop -> Pay(AnnBill) -> Bank')}`)}`;
  expect(formatPulse(source)).toBe(source);
  const colours = Object.fromEntries(coloured(source).map(({ text, colour }) => [text, colour]));
  expect(colours).toMatchObject({ import: 'declare', scene: 'declare', play: 'control', MakeBill: 'name', AnnBill: 'thing' });
});

describe('a scene opened where it is played', () => {
  const inner = `  scene Pays(bill) {
    // The bill is paid.
    Shop -> Pay(bill) -> Bank
  }`;
  const files: Record<string, string> = {
    'x.pulse': system,
    'scenes.pulse': `import Pays from "pays.pulse";\n${block(`  scene BillAndPay(person, bill, price) {
    Bank -> Ask(person, 2 * price) -> Shop
    new Bill bill by Shop from Ask { person; price; }
    play Pays(bill)
  }`)}`,
    'pays.pulse': block(inner),
    's.pulse': `import BillAndPay from "scenes.pulse";\n${block(scenario('      play BillAndPay(Ann, price: 1 + 3, bill: AnnBill)'))}`,
  };
  const lines = readLines('s.pulse', { read: (name) => files[name], played: 's.pulse' });

  test('reads as it runs: with the names it is given, and what it plays inside it', () => {
    const [{ line, scene }] = lines.flatMap((l) => l.plays);
    expect([line, scene.name, scene.file, scene.who]).toEqual([8, 'BillAndPay', 'scenes.pulse', ['Bank', 'Shop']]);
    expect(scene.lines.map((l) => [l.line, l.text])).toEqual([
      [4, 'Bank -> Ask(Ann, 2 * (1 + 3)) -> Shop'],
      [5, 'new Bill AnnBill by Shop from Ask { person; price; }'],
      [6, 'play Pays(AnnBill)'],
    ]);
    expect(scene.lines[2].plays[0].scene.lines.map((l) => [l.line, l.text])).toEqual([[3, '// The bill is paid.'], [4, 'Shop -> Pay(AnnBill) -> Bank']]);
    // What a message line reads there is what the run says.
    const { run } = play(files['s.pulse'], files);
    expect(run.events.filter((e) => e.kind === 'message').map((e) => [...e.played!.map((p) => p.line), e.line].join('/'))).toEqual(['8/4', '8/6/4']);
    for (const key of ['8/4', '8/6/4']) expect(codeLines('', undefined, lines)).toContain(`data-key="${key}"`);
  });

  test('every scene in the models can be opened, and every message in one has its row', () => {
    for (const { sources } of modelEntries(Object.fromEntries(Object.entries(allFiles).map(([path, text]) => [path.replace('../src/models/', ''), text])))) {
      const html = codeLines('', undefined, readLines(sources.scenarioFile, { read: (name) => sources.files[name], played: sources.scenarioFile }));
      for (const name of scenarioNames(sources)) for (const e of simulate(compile(sources, name)).events) {
        if (e.played && !e.played[0].file) expect(html).toContain(`data-key="${[...e.played.map((p) => p.line), e.line].join('/')}"`);
      }
    }
  });
});
