// A module for each: `module Monitor[site: id Site]` is one monitor for each site, `Monitor[North]`. Senders and
// receivers can be paths (`North.battery`, `Monitor[Call.site]`), worked out before the run.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { simulate } from '../src/core/runtime';
import { formatPulse } from '../src/language/format';

const system = `system X {
  unit MW;
  unit MWh = MW * h;
  type Minute = Interval every 1min;
  knowledge Sites {
    entity Site { battery: Battery; }
    entity Telemetry[site: id Site, minute: Minute] { charge: MWh; }
    entity Activation { site: id Site; power: MW; }
    message Reading { charge: MWh; }
    message Activate { activation: Activation; }
    message Setpoint { power: MW; }
    message Charge { charge: MWh; }
  }

  device Battery {
    knows: Sites;
    state charge: MWh;
    state power: MW = 0;
    on Setpoint(asked) => hold(asked);
    action hold(p: MW) { power = p; }
  }
  module Monitor[site: id Site] { knows: Sites; writes: Telemetry; }
  module Dispatch { knows: Sites; writes: Activation; }
}`;

const sites = `run until 5min;
    Battery NorthBattery { charge: 1; }
    Battery SouthBattery { charge: 2; }
    Site North { battery: NorthBattery; }
    Site South { battery: SouthBattery; }
    story Readings for s in [North, South] at 0:00 {
      s.battery -> Reading(s.battery.charge) -> Monitor[s]
      new Telemetry[s, 0:00] by Monitor[s] from Reading { charge; }
    }`;

const play = (stories: string) => simulate(compile({
  scenarioFile: 's.pulse',
  files: { 'x.pulse': system, 's.pulse': `scenarios for "x.pulse" { scenario A { ${sites} ${stories} } }` },
}));

const problems = (r: ReturnType<typeof play>) => r.knowledgeViolations.flatMap((v) => v.problems.map((p) => `${v.module}: ${p}`));

test('each monitor is told of its own site, and a path names who the story means', () => {
  const r = play(`story Call at 1min {
      new Activation Evening by Dispatch { site: North; power: 1; }
      Dispatch -> Activate(Evening) -> Monitor[Evening.site]
      Monitor[North] -> Setpoint(Activate.activation.power) -> Evening.site.battery
    }`);
  expect(r.model.problems).toEqual([]);
  expect(r.messages.map((m) => [m.from, m.type, m.to])).toEqual([
    ['NorthBattery', 'Reading', 'Monitor[North]'],
    ['SouthBattery', 'Reading', 'Monitor[South]'],
    ['Dispatch', 'Activate', 'Monitor[North]'],
    ['Monitor[North]', 'Setpoint', 'NorthBattery'],
  ]);
  // Each monitor makes its own site's telemetry; the trace says which one.
  expect(r.events.filter((e) => e.kind === 'new' && e.label.startsWith('Telemetry')).map((e) => [e.module, e.label.split(' {')[0]])).toEqual([
    ['Monitor[North]', 'Telemetry[North, 0:00]'],
    ['Monitor[South]', 'Telemetry[South, 0:00]'],
  ]);
  expect(problems(r)).toEqual([]);
  // What they know and use is counted for the module.
  expect(r.model.flows.map((f) => [f.from, f.message, f.to])).toContainEqual(['Dispatch', 'Activate', ['Monitor']]);
  expect([...r.usage.used.keys()]).toContain('Monitor');
});

test('one monitor reading another site\'s telemetry, or told another site\'s call, is reported', () => {
  const r = play(`story Call at 1min {
      new Activation Evening by Dispatch { site: North; power: 1; }
      Dispatch -> Activate(Evening) -> Monitor[South]
      Monitor[South] -> Charge(Telemetry[North, 0:00].charge) -> Dispatch
    }`);
  expect(r.model.problems).toEqual([]);
  expect(problems(r)).toEqual([
    'Dispatch: tells Monitor[South] Activate with Evening, which is North\'s',
    'Monitor[South]: reads Telemetry[North, 0:00].charge = 1 MWh, which is Monitor[North]\'s: it is sent a copy, or asks',
  ]);
});

test('a monitor that makes another site\'s thing is reported before the run', () => {
  const r = play(`story Wrong at 1min {
      NorthBattery -> Reading(NorthBattery.charge) -> Monitor[North]
      new Telemetry[South, 0:01] by Monitor[North] from Reading { charge; }
    }`);
  expect(r.model.problems.map((p) => p.detail)).toContainEqual('Monitor[North] makes Telemetry[South, 0:01], which is South\'s: it is Monitor[South]\'s to make');
});

test('a module for each is named with its key, of the right kind; a path is known before the run', () => {
  const details = (stories: string) => play(stories).model.problems.map((p) => p.detail);
  expect(details('story S at 1min { Dispatch -> Charge(1) -> Monitor }')).toContainEqual('Monitor is one for each Site: say which, Monitor[…]');
  expect(details('story S at 1min { Dispatch -> Charge(1) -> Monitor[NorthBattery] }')).toContainEqual('Monitor is one for each Site; NorthBattery is a Battery');
  expect(details('story S at 1min { Dispatch -> Charge(1) -> Dispatch[North] }')).toContainEqual('Dispatch is one module, not one for each of something: write Dispatch');
  expect(details(`story S at 1min {
      new Activation Evening by Dispatch { site: North; power: 1; }
      change Evening by Dispatch { site: South; }
      Dispatch -> Activate(Evening) -> Monitor[Evening.site]
    }`)).toContainEqual('Evening.site changes in story S: who it is has to be known before the run, so name them');
});

test('the formatter keeps a module\'s key and paths as parties', () => {
  const text = formatPulse(system);
  expect(text).toContain('module Monitor[site: id Site] {');
  const scenario = formatPulse(`scenarios for "x.pulse" { scenario A { story S at 1min { Monitor[North] -> Setpoint(1) -> North.battery } } }`);
  expect(scenario).toContain('Monitor[North] -> Setpoint(1) -> North.battery');
});

test('a module for each plays the messages it lists when one of them does; one that none plays is still reported', () => {
  const listed = system.replace('module Monitor[site: id Site] { knows: Sites; writes: Telemetry; }', 'module Monitor[site: id Site] { knows: Sites; writes: Telemetry; receives: Reading, Activate, Charge; sends: Setpoint; }');
  const story = `story Call at 1min {
      new Activation Evening by Dispatch { site: North; power: 1; }
      Dispatch -> Activate(Evening) -> Monitor[Evening.site]
      Monitor[North] -> Setpoint(1) -> NorthBattery
    }`;
  // The story is in another file, where who `Monitor[Evening.site]` is has not been worked out.
  const files = { 'x.pulse': listed, 's.pulse': `scenarios for "x.pulse" { scenario A { ${sites} } }`, 'other.pulse': `scenarios for "x.pulse" { scenario B { ${sites} ${story} } }` };
  for (const scenarioFile of ['s.pulse', 'other.pulse']) {
    expect(compile({ scenarioFile, files }).problems.map((p) => `${p.subject}: ${p.detail}`)).toEqual(['Monitor: receives Charge, which no scenario plays']);
  }
});
