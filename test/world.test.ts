// The world: what happens outside the design, decided by nobody in it. Its state is read by devices, and it tells a device something.
import { expect, test } from 'vitest';
import { compile } from '../src/core/compile';
import { base } from './helpers';
import { simulate } from '../src/core/runtime';
import { parseSystem } from '../src/language/parser';

const system = (more = '') => `system X {
  unit MW;
  world Weather { state sun: MW = 0; }
  world Wear;
  knowledge Site {
    entity Reading { power: MW; }
    message PartBreaks { left: MW; }
    message SunReading { power: MW; }
  }

  device Panels {
    knows: Site;
    peak: MW;
    // As much as the sun gives, at most the peak.
    power: MW = min(peak, Weather.sun);
  }

  device Battery {
    knows: Site;
    state canGive: MW = 3;
    on PartBreaks(left) => breakPart(left);
    action breakPart(left: MW) { canGive = left; }
  }
  module Controller { knows: Site; writes: Reading; }
  ${more}
}`;

const play = (stories: string, more = '') => simulate(compile({
  scenarioFile: 's.pulse',
  files: {
    'x.pulse': system(more),
    's.pulse': `scenarios for "x.pulse" { scenario A {
      run until 1h;
      Panels Roof { peak: 4; }
      Battery Bess;
      ${stories}
    } }`,
  },
}));

const at = (r: ReturnType<typeof play>, id: string, field: string, minute: number) => base([...r.views].reverse().find((v) => v.time <= minute * 60)!.state.get(id)!.fields[field]);

test('a world is there once, its state changes by itself, and a device reads it', () => {
  const r = play('story Noon at 10min { change Weather { sun: 5; } } story Cloud at 20min { change Weather { sun: 2; } }');
  expect(r.model.problems).toEqual([]);
  expect([at(r, 'Roof', 'power', 5), at(r, 'Roof', 'power', 15), at(r, 'Roof', 'power', 25)]).toEqual([0, 4, 2]);
  const change = r.events.find((e) => e.kind === 'change')!;
  expect([change.device, change.module]).toEqual(['Weather', undefined]);
  expect(r.knowledgeViolations).toEqual([]);
});

test('the world tells a device something, and nobody knows it but the device', () => {
  const r = play('story Breaks at 10min { Wear -> PartBreaks(1) -> Bess }');
  expect([r.model.problems, r.knowledgeViolations]).toEqual([[], []]);
  expect([at(r, 'Bess', 'canGive', 5), at(r, 'Bess', 'canGive', 15)]).toEqual([3, 1]);
  expect(r.usage.used.has('Wear')).toBe(false);
});

test('a module that reads the world is reported; nobody in the design changes it, and it changes only itself', () => {
  const read = play('story Looks at 10min { new Reading Now by Controller { power: Weather.sun; } }');
  expect(read.knowledgeViolations.flatMap((v) => v.problems)).toEqual(['reads Weather.sun = 0 MW, which is the world: a device tells it']);
  const details = (stories: string) => play(stories).model.problems.map((p) => p.detail);
  expect(details('story S at 10min { change Weather by Controller { sun: 5; } }')).toContain('Weather is the world: nobody in the design changes it (change Weather { … })');
  expect(details('story S at 10min { change Roof { peak: 5; } }')).toEqual(['say who changes it: change Roof by …']);
  expect(() => parseSystem(system().replace('world Wear;', 'world Wear { every 1min { } }'))).toThrow(/a world has only its state/);
});
