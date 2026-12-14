import { compile } from '../src/core/compile';
import type { Model } from '../src/core/model';
import { simulate, type Run } from '../src/core/runtime';
import { besides } from '../src/player/models';
import layout from '../src/models/furniture/furniture-line.layout.pulse?raw';
import system from '../src/models/furniture/furniture-line.pulse?raw';
import scenarios from '../src/models/furniture/furniture-line.scenario.pulse?raw';

export const sources = { system, layout, scenarios };

/** Compile the furniture line, optionally with text patches to any of its three files. */
export function furniture(
  scenario?: string,
  patch: { system?: (s: string) => string; layout?: (s: string) => string; scenarios?: (s: string) => string } = {},
): Model {
  return compile({
    scenarioFile: 'furniture-line.scenario.pulse',
    files: {
      'furniture-line.scenario.pulse': (patch.scenarios ?? String)(scenarios),
      'furniture-line.pulse': (patch.system ?? String)(system),
      'furniture-line.layout.pulse': (patch.layout ?? String)(layout),
    },
  }, scenario);
}

export function run(scenario?: string, patch?: Parameters<typeof furniture>[1]): Run {
  return simulate(furniture(scenario, patch));
}

/** `Constraint/key` for every violation, in order of appearance. */
export const violated = (r: Run) => r.violations.map((v) => `${v.constraint}/${v.key}`);

/** Every `.pulse` file under src/models, by path (`../src/models/energy/battery-fleet.pulse`). */
export const modelFiles = import.meta.glob<string>('../src/models/**/*.pulse', { query: '?raw', import: 'default', eager: true });

/** Run one scenario of a model under src/models (`energy/battery-fleet.scenario.pulse`). */
export function runModel(scenarioPath: string, scenario?: string, patch: (source: string) => string = String): Run {
  const path = `../src/models/${scenarioPath}`;
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  const scenarioFile = path.slice(folder.length);
  const files = Object.fromEntries(Object.entries(besides(modelFiles, folder)).map(([name, source]) => [name, patch(source)]));
  return simulate(compile({ scenarioFile, files }, scenario));
}
