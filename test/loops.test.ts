// `for x in [a, b]`: a story, or lines of one, for each item of a list. It must run exactly as if written by hand.
import { describe, expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { base } from './helpers';
import { simulate } from '../src/core/runtime';
import { coloured } from '../src/language/colours';
import { formatPulse } from '../src/language/format';
import { parseScenarios } from '../src/language/parser';

const system = `system X {
  unit EUR;
  knowledge All {
    entity Person;
    entity Bill { person: id Person; price: EUR; }
    message Ask { person: id Person; price: EUR; }
    message Pay { bill: Bill; }
  }
  module Shop { knows: All; writes: Bill; }
  module Bank { knows: All; }
}`;
const file = (body: string) => `scenarios for "x.pulse" {\n  scenario S {\n    run until 1h;\n    Person Ann;\n    Person Ben;\n${body}\n  }\n}\n`;
const play = (body: string) => {
  const run = simulate(compile({ scenarioFile: 's.pulse', files: { 'x.pulse': system, 's.pulse': file(body) } }));
  return { run, told: run.events.map((e) => `${e.time} ${e.kind} ${e.label}`), errors: run.model.problems.map((p) => `${p.subject}: ${p.detail}`) };
};
const refuses = (body: string) => { try { parseScenarios(file(body)); } catch (error) { return (error as Error).message; } return 'nothing'; };

describe('lines of a story for each item of a list', () => {
  const looped = play(`story Billing at 5s {
    for (person, bill, price) in [(Ann, AnnBill, 3), (Ben, BenBill, 4)] {
      Bank -> Ask(person, price) -> Shop
      new Bill bill by Shop from Ask { person; price; }
      Shop -> Pay(bill) -> Bank
    }
    wait 1min;
    Bank -> Ask(Ann, 9) -> Shop
  }`);

  test('run as if written by hand, one pass after the other', () => {
    const byHand = play(`story Billing at 5s {
      Bank -> Ask(Ann, 3) -> Shop
      new Bill AnnBill by Shop from Ask { person; price; }
      Shop -> Pay(AnnBill) -> Bank
      Bank -> Ask(Ben, 4) -> Shop
      new Bill BenBill by Shop from Ask { person; price; }
      Shop -> Pay(BenBill) -> Bank
      wait 1min;
      Bank -> Ask(Ann, 9) -> Shop
    }`);
    expect(looped.errors).toEqual([]);
    expect(looped.told).toEqual(byHand.told);
    expect(looped.run.messages.map((m) => m.time)).toEqual([5, 6, 7, 8, 69]);
  });

  test('a variable is replaced as a value, not where the word is a field', () => {
    // `person;` and `price: price` above and here name fields of Bill; the price is still one number when it is worked out.
    const { run, errors } = play(`story Billing at 5s {
      for (person, price) in [(Ann, 1 + 2)] {
        new Bill AnnBill by Shop { person: person; price: 2 * price; }
        Shop -> Pay(AnnBill) -> Bank
      }
    }`);
    expect(errors).toEqual([]);
    expect(base(run.views.at(-1)!.state.get('AnnBill')!.fields.price)).toBe(6);
  });

  test('loops in a loop, and a list that uses the variable around it', () => {
    const { run } = play('story Billing at 5s { for person in [Ann, Ben] { for price in [1, 2] { Bank -> Ask(person, price) -> Shop } } }');
    expect(run.events.filter((e) => e.kind === 'message').map((e) => e.label)).toEqual(['Ann, 1', 'Ann, 2', 'Ben, 1', 'Ben, 2'].map((x) => expect.stringContaining(`Ask(${x})`)));
  });

  test('a new thing needs a name from the list', () => {
    const { errors } = play('story Billing at 5s { for person in [Ann, Ben] { new Bill OneBill by Shop { person: person; price: 1; } Shop -> Pay(OneBill) -> Bank } }');
    expect(errors).toEqual(['Billing, line 6: OneBill would come into being again in each pass of the loop: its name has to come from the list']);
  });
});

describe('a story for each item of a list', () => {
  const ask = 'Bank -> Ask(person, 1) -> Shop';

  test('each has its own start, and what follows the story waits for all of them', () => {
    const { run, errors } = play(`story Asks for (person, start) in [(Ben, 10min), (Ann, 5s)] at start { ${ask} }
      story Last after Asks { Bank -> Ask(Ann, 2) -> Shop }`);
    expect(errors).toEqual([]);
    expect(run.model.scenario.stories.map((s) => [s.name, s.after])).toEqual([['Asks[Ben]', []], ['Asks[Ann]', []], ['Last', ['Asks[Ben]', 'Asks[Ann]']]]);
    expect(run.messages.map((m) => m.time)).toEqual([5, 600, 601]);
  });

  test('one can follow the pass of the same item', () => {
    const { run, errors } = play(`story Asks for (person, start) in [(Ben, 10min), (Ann, 5s)] at start { ${ask} }
      story Again for person in [Ann, Ben] after Asks[person] { ${ask} }`);
    expect(errors).toEqual([]);
    expect(run.messages.map((m) => m.time)).toEqual([5, 6, 600, 601]);
    expect(play(`story Asks for person in [Ann] at 5s { ${ask} } story Again after Asks[Ben] { Bank -> Ask(Ben, 1) -> Shop }`).errors).toEqual([expect.stringContaining('starts after Asks[Ben], which is not a story')]);
  });

  test('is named by all its values where the first does not tell the passes apart', () => {
    const { run } = play(`story Asks for (person, start) in [(Ann, 5s), (Ann, 1min)] at start { ${ask} }`);
    expect(run.model.scenario.stories.map((s) => s.name)).toEqual(['Asks[Ann, 5s]', 'Asks[Ann, 1min]']);
  });
});

describe('what a loop cannot be', () => {
  const inStory = (loop: string) => refuses(`story S at 5s { ${loop} }`);
  test('it says why', () => {
    expect(inStory('for person in Person { Bank -> Ask(person, 1) -> Shop }')).toContain('the list is written out: for person in [ … ], not "Person"');
    expect(inStory('for person in [] { Bank -> Ask(person, 1) -> Shop }')).toContain('the list is empty');
    expect(inStory('for (person, price) in [(Ann, 1), (Ben)] { Bank -> Ask(person, price) -> Shop }')).toContain('give a value for each of person, price: this has 1');
    expect(inStory('for (person, person) in [(Ann, Ben)] { }')).toContain('person is named twice');
    expect(inStory('for x in [Ann] { for x in [Ben] { Bank -> Ask(x, 1) -> Shop } }')).toContain('x is already a variable of the loop around it');
    expect(refuses('story S for x in [Ann, Ann] at 5s { }')).toContain('story S is told twice for Ann');
  });

  test('a mistake inside is reported at its own line', () => {
    expect(inStory('\nfor x in [Ann] {\nBank => Ask(x, 1)\n}')).toMatch(/^<input>:8:\d+: /);
  });
});

test('formatting a loop changes only whitespace, twice the same', () => {
  const text = file('story Asks for (person, start) in [(Ben, 10min), (Ann, 5s)] at start { for price in [1, 2] { Bank -> Ask(person, price) -> Shop } }');
  const once = formatPulse(text);
  expect(once.replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
  expect(formatPulse(once)).toBe(once);
  expect(once).toContain('    story Asks for (person, start) in [(Ben, 10min), (Ann, 5s)] at start {\n      for price in [1, 2] { Bank -> Ask(person, price) -> Shop }\n    }');
});

describe('colours', () => {
  const colourOf = (code: string, word: string) => coloured(code).find((c) => c.text === word)?.colour;
  test('a name in the list is a thing where the loop makes one of it', () => {
    const code = 'story Store for (part, article) in [\n  (Left01, Door), // (Old01, Door)\n  (Right01, Side)\n] at 5s { new Part part by Shop { article: article; } }';
    expect(['Left01', 'Right01', 'Door', 'Side', 'Part', 'Shop'].map((word) => colourOf(code, word))).toEqual(['thing', 'thing', 'type', 'type', 'type', 'type']);
    expect(colourOf('for name in [Ann, Ben] { Person name; }', 'Ben')).toBe('thing');
  });
  test('a loop that is still being typed is coloured too', () => {
    for (const code of ['for part in [Left01', 'for part in [Left01]', 'for part in [Left01] { new Part part']) expect(colourOf(code, 'Left01')).toBe('type');
  });
});
