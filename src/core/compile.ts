// Builds a model from the text of a scenario file and the system and layout files it names.

import { parseLayout, parseScenarios, parseSystem } from '../language/parser.ts';
import type { LayoutFile } from '../language/ast.ts';
import { buildModel, type Model } from './model.ts';

/** A system with no floor: no equipment, no map, no areas. */
const emptyLayout: LayoutFile = { name: '', instances: [], areas: [], edges: [], groups: [], places: [] };

/** `shop.pulse` → `shop.layout.pulse` */
export const layoutBeside = (system: string) => system.replace(/\.pulse$/, '.layout.pulse');

export interface Sources {
  /** File name → contents; must contain the scenario file and the files it names (system, and layout if any). */
  files: Record<string, string>;
  scenarioFile: string;
}

export function compile({ files, scenarioFile }: Sources, scenarioName?: string): Model {
  const read = (name: string) => {
    const text = files[name];
    if (text === undefined) throw new Error(`missing file ${name}`);
    return text;
  };
  const scenarios = parseScenarios(read(scenarioFile), scenarioFile);
  // Named by the scenarios, or beside the system under its name.
  const beside = layoutBeside(scenarios.system);
  const layout = scenarios.layout ?? (files[beside] === undefined ? undefined : beside);
  return buildModel(
    parseSystem(read(scenarios.system), scenarios.system),
    layout ? parseLayout(read(layout), layout) : emptyLayout,
    scenarios,
    scenarioName,
  );
}

export function scenarioNames({ files, scenarioFile }: Sources): string[] {
  return parseScenarios(files[scenarioFile], scenarioFile).scenarios.map((scenario) => scenario.name);
}
