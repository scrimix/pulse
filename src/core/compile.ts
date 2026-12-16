// Builds a model from the text of a scenario file, the system it names and the layout beside it.

import { parseLayout, parseScenarios, parseSystem } from '../language/parser.ts';
import type { LayoutFile, ScenarioFile, SystemFile } from '../language/ast.ts';
import { buildModel, type Finding, type Model } from './model.ts';

/** A system with no floor: no equipment and no map. */
const emptyLayout: LayoutFile = { name: '', instances: [], edges: [], groups: [], places: [] };

/** `shop.pulse` → `shop.layout.pulse` */
export const layoutBeside = (system: string) => system.replace(/\.pulse$/, '.layout.pulse');

export interface Sources {
  /** File name → contents; must contain the scenario file, the system it names, and the layout beside that, if any. The other scenario files of the system say what else is played. */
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
  const beside = layoutBeside(scenarios.system);
  const layout = files[beside] === undefined ? undefined : beside;
  const system = parseSystem(read(scenarios.system), scenarios.system);
  const model = buildModel(system, layout ? parseLayout(read(layout), layout) : emptyLayout, scenarios, scenarioName);
  model.findings.push(...neverPlayed(system, model, files, scenarios, scenarioFile));
  return model;
}

/** Messages a module lists that no scenario of the system plays: when does this happen? */
function neverPlayed(system: SystemFile, model: Model, files: Sources['files'], scenarios: ScenarioFile, scenarioFile: string): Finding[] {
  const listing = system.decls.flatMap((decl) => (decl.d === 'module' && decl.receives.length + decl.sends.length ? [decl] : []));
  if (!listing.length) return [];
  const all = [scenarios];
  for (const [name, text] of Object.entries(files)) if (name !== scenarioFile && /^\s*scenarios\s+for\b/m.test(text)) {
    try { all.push(parseScenarios(text, name)); } catch {
      return [{ kind: 'model', subject: name, detail: 'does not parse, so messages that no scenario plays are not looked for' }];
    }
  }
  const played = { sends: new Set<string>(), receives: new Set<string>() };
  for (const file of all) if (file.system === scenarios.system) for (const scenario of file.scenarios) for (const story of scenario.stories) for (const line of story.lines) if (line.l === 'message') {
    played.sends.add(`${line.from} ${line.message}`);
    for (const to of line.to) played.receives.add(`${to} ${line.message}`);
  }
  return listing.flatMap((module) => (['receives', 'sends'] as const).flatMap((verb) => module[verb]
    .filter((message) => model.messages.has(message) && !played[verb].has(`${module.name} ${message}`))
    .map((message): Finding => ({ kind: 'model', subject: module.name, detail: `${verb} ${message}, which no scenario plays` }))));
}

export function scenarioNames({ files, scenarioFile }: Sources): string[] {
  return parseScenarios(files[scenarioFile], scenarioFile).scenarios.map((scenario) => scenario.name);
}
