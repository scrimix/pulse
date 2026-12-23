// The run moves in steps: story lines, messages, and a device that is done with an `until`. Between steps the `until` says how its values change (dt).
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { base } from './helpers';
import { simulate, viewAt, type Run } from '../src/core/runtime';
import { motionValue, isMotion } from '../src/core/values';
import { formatPulse } from '../src/language/format';

const system = (battery: string, more = '') => `system X {
  unit MW;
  unit MWh = MW * h;
  knowledge Site {
    entity Plan { power: MW; }
    message Setpoint { power: MW; }
  }

  device Battery {
    knows: Site;
    state power: MW = 0;
    state setpoint: MW = 0;
    ${battery}
    on Setpoint(asked) => hold(asked);
  }
  module Controller { knows: Site; writes: Plan; }
  ${more}
}`;

const play = (battery: string, stories: string, more = '', given = 'charge: 0.1;') => simulate(compile({
  scenarioFile: 's.pulse',
  files: {
    'x.pulse': system(battery, more),
    's.pulse': `scenarios for "x.pulse" { scenario A {
      run until 10min;
      Battery Bess { ${given} }
      ${stories}
    } }`,
  },
}));

/** A value at a moment between steps or at one, in MWh (or MW: `per`). */
const at = (r: Run, seconds: number, field = 'charge', id = 'Bess', per = 3600) => {
  const v = base(viewAt(r, seconds).state.get(id)!.fields[field]!);
  const n = isMotion(v) ? (motionValue(v.motion, seconds) as number) : (v as number);
  return Math.round((n / per) * 1e6) / 1e6;
};
const transitions = (r: Run) => r.events.filter((e) => e.kind === 'transition').map((e) => [e.time, e.label.replace(/^.* · /, '')]);

const empties = `state charge: MWh;
      action hold(p: MW) { power = p; }
      in Running {
        until charge <= 0 MWh { charge -= power * dt; }
        power = 0 MW;
        Empty;
      }
      in Empty {}`;

test('an until changes the charge between steps, and the battery is empty at that moment', () => {
  const r = play(empties, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }');
  expect(r.model.problems).toEqual([]);
  // 3 MW empties 0.1 MWh in 2 minutes: the moment it holds is a step of its own, at 4min.
  expect(at(r, 180)).toBe(0.05);
  expect(transitions(r)).toEqual([[240, 'Bess is Empty']]);
  expect(at(r, 240)).toBe(0);
  expect(at(r, 600)).toBe(0);
  expect(base(r.views.at(-1)!.state.get('Bess')!.fields)).toMatchObject({ power: 0, mode: 'Empty' });
  // The start, the message, the moment it is empty and the horizon: nothing in between.
  expect(r.events.map((e) => e.kind)).toEqual(['start', 'message', 'transition', 'end']);
  expect(r.violations).toEqual([]);
});

test('a new setpoint bends the line', () => {
  const r = play(empties, `story Call at 2min { Controller -> Setpoint(1) -> Bess }
      story More at 5min { Controller -> Setpoint(2) -> Bess }`);
  // 1 MW for 3 minutes is 0.05 MWh, then 2 MW: empty 1.5 minutes later.
  expect(at(r, 300)).toBe(0.05);
  expect(transitions(r).map(([time]) => time)).toEqual([390]);
});

test('power goes toward the setpoint as fast as the battery can, and no further than it can give', () => {
  const r = play(`state charge: MWh;
      rated: MW;
      ramp: MW / s;
      action hold(p: MW) { setpoint = p; }
      in Running {
        loop {
          power += clamp(clamp(setpoint, -rated, rated) - power, -ramp * dt, ramp * dt);
          charge -= power * dt;
        }
      }`, 'story Call at 2min { Controller -> Setpoint(5) -> Bess }', '', 'charge: 1; rated: 2; ramp: 0.1;');
  expect(r.model.problems).toEqual([]);
  // 0.1 MW a second: 1 MW after 10 seconds, the rated 2 MW after 20, and it stays there.
  expect(at(r, 130, 'power', 'Bess', 1)).toBeCloseTo(1, 4);
  expect(at(r, 140, 'power', 'Bess', 1)).toBeCloseTo(2, 4);
  expect(at(r, 300, 'power', 'Bess', 1)).toBeCloseTo(2, 4);
  // The ramp gives 20 MW·s; then 2 MW for 160 seconds.
  expect(at(r, 300)).toBeCloseTo(1 - (20 + 2 * 160) / 3600, 5);
  expect(r.events.map((e) => e.kind)).toEqual(['start', 'message', 'end']);
});

const limited = `state charge: MWh;
      limit: Range<MWh>;
      action hold(p: MW) { setpoint = p; power = p; }
      in Running {
        until (charge <= limit.min and power > 0 MW) or (charge >= limit.max and power < 0 MW) { charge -= power * dt; }
        power = 0 MW;
        LimitReached;
      }
      in LimitReached {
        on Setpoint(p) => {
          setpoint = p;
          if (charge <= limit.min and p < 0 MW) or (charge >= limit.max and p > 0 MW) then { power = p; Running; }
        }
      }`;

test('at its limit the battery stops; a setpoint that still pushes past it changes nothing, one that goes back does', () => {
  const r = play(limited, `story Call at 1min { Controller -> Setpoint(3) -> Bess }
      story Still at 6min { Controller -> Setpoint(1) -> Bess }
      story Back at 7min { Controller -> Setpoint(-3) -> Bess }`, '', 'charge: 0.2; limit: 0.1 MWh .. 0.5 MWh;');
  expect(r.model.problems).toEqual([]);
  // 3 MW takes 0.1 MWh in 2 minutes: at the limit at 3min.
  expect(transitions(r)).toEqual([[180, 'Bess is LimitReached']]);
  expect(r.actions.map((a) => [a.action, a.start.time])).toEqual([['LimitReached', 180], ['Running', 420]]);
  // Told 1 MW at 6min it stays where it is, and nothing changes the charge.
  expect(at(r, 400)).toBe(0.1);
  expect(at(r, 480)).toBe(0.15);
});

test('a constraint that breaks between steps is judged at that moment', () => {
  const r = play(`state charge: MWh;
      action hold(p: MW) { power = p; }
      in Running {
        loop { charge -= power * dt; }
      }`, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }',
    'constraint NotBelowEmpty { kind: physical; formula { forall b in Battery: b.charge >= 0 MWh } }');
  // At 4min it is exactly empty, which holds; a microsecond later it does not.
  expect(r.violations.map((v) => [v.constraint, r.events[v.start.moment].time])).toEqual([['NotBelowEmpty', 240.000001]]);
});

test('what reads time is worked out in small steps the trace does not show', () => {
  const r = simulate(compile({
    scenarioFile: 's.pulse',
    files: {
      'x.pulse': `system X {
        unit MW;
        unit MWh = MW * h;
        // The sun comes up: 4 MW more each hour.
        world Sky { sun: MW = 4 MW * (now() - 0:00) / 1h; }
        device Panels {
          peak: MW;
          power: MW = min(peak, Sky.sun);
          state produced: MWh = 0;
          in Producing {
            loop { produced += power * dt; }
          }
        }
      }`,
      's.pulse': `scenarios for "x.pulse" { scenario A { run until 2h; Panels Roof { peak: 6; } } }`,
    },
  }));
  expect(r.model.problems).toEqual([]);
  expect(r.events.map((e) => e.kind)).toEqual(['start', 'end']);
  // 2 MWh in the first hour; the peak is reached at 1.5h, with 4.5 MWh, then 6 MW for half an hour.
  expect(at(r, 3600, 'produced', 'Roof')).toBeCloseTo(2, 4);
  expect(at(r, 7200, 'produced', 'Roof')).toBeCloseTo(7.5, 3);
});

test('the old forms of a device are errors that say what to write instead', () => {
  const fails = (body: string) => () => play(`state charge: MWh;\n${body}`, '');
  expect(fails('mode Running every dt { charge -= power * dt; }')).toThrow(/a device's modes are its states, each with what it does there: in Running \{ until/);
  expect(fails('transition Running -> Empty when charge <= 0 MWh;')).toThrow(/the step that names a state goes into it/);
  expect(fails('action a() { emit Empty(); }')).toThrow(/going into one says it/);
  expect(fails('action a() { abort; }')).toThrow(/by going into another state/);
  expect(fails('when charge <= 0 MWh do power = 0 MW;')).toThrow(/wait until exists p in Part/);
  expect(fails('every 1min { charge = 0 MWh; }')).toThrow(/nothing runs on a cycle of its own/);
});

test('wait until waits for its condition, which a step can make true; an until with no steps is an error', () => {
  const r = play(`state charge: MWh;
      action hold(p: MW) { power = p; }
      in Waiting {
        wait until power > 0 MW;
        Giving;
      }
      in Giving {}`, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }');
  expect(r.actions.map((a) => [a.action, a.start.time])).toEqual([['Giving', 120]]);
  expect(() => play('state charge: MWh;\nin Waiting { until power > 0 MW {} Giving; }\nin Giving {}', '')).toThrow(/only waits: wait until …;/);
});

const bounded = `lowest: MWh;
      capacity: MWh;
      state charge: MWh in lowest..capacity;
      action hold(p: MW) { power = p; }
      in Running {
        loop { charge -= power * dt; }
      }`;

test('a field\'s bounds are a constraint: broken at the moment the value leaves them', () => {
  const r = play(bounded, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }', '', 'charge: 0.15; lowest: 0.05; capacity: 1;');
  expect(r.model.problems).toEqual([]);
  // 3 MW takes 0.1 MWh in 2 minutes: below the lowest charge just after 4min.
  expect(r.violations.map((v) => [v.constraint, v.kind, v.key, Math.round(r.events[v.start.moment].time)])).toEqual([['Battery.charge', 'physical', 'Bess', 240]]);
  expect(r.violations[0].detail).toContain('charge in lowest..capacity');
});

test('a device that stops at its bound keeps it, and nothing is broken', () => {
  const r = play(`lowest: MWh;
      capacity: MWh;
      state charge: MWh in lowest..capacity;
      action hold(p: MW) { power = p; }
      in Running {
        until charge <= lowest and power > 0 MW { charge -= power * dt; }
        power = 0 MW;
        Empty;
      }
      in Empty {}`, 'story Call at 2min { Controller -> Setpoint(3) -> Bess }', '', 'charge: 0.15; lowest: 0.05; capacity: 1;');
  expect(transitions(r)).toEqual([[240, 'Bess is Empty']]);
  expect(at(r, 300)).toBe(0.05);
  expect(r.violations).toEqual([]);
});

test('bounds are written from one value to another, and the formatter keeps them', () => {
  expect(() => play('state charge: MWh in 5;', '')).toThrow(/from one value to another/);
  const text = system(bounded);
  expect(formatPulse(text)).toContain('state charge: MWh in lowest..capacity;');
});

test('a loop goes on for as long as the device is in the state; until false is written as a loop, and nothing comes after one', () => {
  expect(() => play('state charge: MWh;\nin Running { until false { charge -= power * dt; } }', '')).toThrow(/are a loop: loop \{/);
  const after = play('state charge: MWh;\naction hold(p: MW) { power = p; }\nin Running { loop { charge -= power * dt; } power = 0 MW; }', '');
  expect(after.model.problems.filter((p) => p.kind === 'error').map((p) => p.detail)).toEqual(['power = 0 MW: comes after a loop, which ends only when the device goes into another state']);
  const looped = 'device B {\n  in Running {\n    loop { charge -= power * dt; }\n  }\n}\n';
  expect(formatPulse(looped)).toBe(looped);
});
