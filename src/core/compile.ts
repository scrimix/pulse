// Builds a model from the text of a scenario file and the system and layout files it names.

import { parseLayout, parseScenarios, parseSystem } from '../language/parser.ts';
import { buildModel, type Model } from './model.ts';

export interface Sources {
  /** File name → contents; must contain the scenario file and the two files it names. */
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
  return buildModel(
    parseSystem(read(scenarios.system), scenarios.system),
    parseLayout(read(scenarios.layout), scenarios.layout),
    scenarios,
    scenarioName,
  );
}

export function scenarioNames({ files, scenarioFile }: Sources): string[] {
  return parseScenarios(files[scenarioFile], scenarioFile).scenarios.map((scenario) => scenario.name);
}
