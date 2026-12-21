// Builds a model from the text of a scenario file, the system it names and the layout beside it.

import { parseLayout, parseScenarios, parseSystem } from '../language/parser.ts';
import type { LayoutFile, ScenarioFile, SystemFile } from '../language/ast.ts';
import type { Split } from '../language/clock.ts';
import { buildModel, workedOn, type Problem, type Model } from './model.ts';

/** A system with no floor: no equipment and no map. */
const emptyLayout: LayoutFile = { name: '', instances: [], edges: [], groups: [], places: [] };

/** The types of a system whose intervals follow each other: `type Quarter = Interval every 15min;`. */
export const splitsOf = (system: SystemFile): Map<string, Split> => new Map(system.decls.flatMap((d) => (d.d === 'domain' ? d.body : [d]))
  .flatMap((decl) => (decl.d === 'type' && decl.split ? [[decl.name, decl.split] as const] : [])));

/** `shop.pulse` → `shop.layout.pulse` */
export const layoutBeside = (system: string) => system.replace(/\.pulse$/, '.layout.pulse');

/** A file that another one names (`"../shop.pulse"`), as seen from where that one is seen from. */
export function seenFrom(by: string, name: string): string {
  const out: string[] = [];
  for (const part of [...by.split('/').slice(0, -1), ...name.split('/')]) {
    if (part === '..' && out.length && out.at(-1) !== '..') out.pop();
    else if (part !== '.') out.push(part);
  }
  return out.join('/');
}

/** The other scenario files that the scenarios of a file start from (`extends SetUp from "set-up.pulse"`), and those these start from. */
export function startedFrom(scenarioFile: string, read: (name: string) => string | undefined): string[] {
  const found: string[] = [];
  const visit = (name: string) => {
    const text = read(name);
    if (text !== undefined) for (const { from } of parseScenarios(text, name).scenarios) {
      const other = from === undefined ? name : seenFrom(name, from);
      if (other === scenarioFile || other === name || found.includes(other)) continue;
      found.push(other);
      visit(other);
    }
  };
  visit(scenarioFile);
  return found;
}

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
  // A loop over quarters needs the system: it says how long one is.
  let system: SystemFile | undefined;
  const splits = (name: string) => splitsOf(system ??= parseSystem(read(name), name));
  const scenarios = parseScenarios(read(scenarioFile), scenarioFile, splits);
  const beside = layoutBeside(scenarios.system);
  const layout = files[beside] === undefined ? undefined : beside;
  system ??= parseSystem(read(scenarios.system), scenarios.system);
  const model = buildModel(system, layout ? parseLayout(read(layout), layout) : emptyLayout, scenarios, scenarioName, (from, by = scenarioFile) => {
    const path = seenFrom(by, from);
    if (path === scenarioFile) return { file: scenarios, path: undefined };
    const file = parseScenarios(read(path), path, () => splitsOf(system!));
    if (seenFrom(path, file.system) !== seenFrom(scenarioFile, scenarios.system)) throw new Error(`${path} plays ${file.system}, another system than ${scenarioFile}`);
    return { file, path };
  });
  const { all, broken } = scenarioFiles(files, scenarios, scenarioFile, splitsOf(system));
  // Whether a cart is worked on is the same in every scenario, also in one where nobody happens to change a cart.
  const created = kindsIn(all);
  model.worked = new Set([
    ...workedOn(model).keys(),
    ...all.flatMap((file) => {
      const here = kindsIn([file]);
      return file.scenarios.flatMap((scenario) => [...workedOn(model, scenario.stories, (name) => here.get(name) ?? created.get(name)).keys()]);
    }),
  ]);
  model.problems.push(...neverPlayed(system, model, all, broken));
  return model;
}

/** The things that scenarios name, by name → kind. */
const kindsIn = (files: ScenarioFile[]) => new Map(files.flatMap((file) => file.scenarios).flatMap(({ instances, stories }) => [
  ...instances, ...stories.flatMap((story) => story.lines).flatMap((line) => (line.l === 'new' ? [line.instance] : [])),
]).map(({ name, kind }) => [name, kind]));

/** All the scenario files of the system that are there, and the first one that does not parse. */
function scenarioFiles(files: Sources['files'], scenarios: ScenarioFile, scenarioFile: string, splits: Map<string, Split>): { all: ScenarioFile[]; broken?: string } {
  const all = [scenarios];
  let broken: string | undefined;
  for (const [name, text] of Object.entries(files)) if (name !== scenarioFile && /^\s*scenarios\s+for\b/m.test(text)) {
    try {
      const file = parseScenarios(text, name, () => splits);
      if (seenFrom(name, file.system) === seenFrom(scenarioFile, scenarios.system)) all.push(file);
    } catch { broken ??= name; }
  }
  return { all, broken };
}

/** Messages a module lists that no scenario of the system plays: when does this happen? */
function neverPlayed(system: SystemFile, model: Model, all: ScenarioFile[], broken?: string): Problem[] {
  const listing = system.decls.flatMap((decl) => (decl.d === 'module' && decl.receives.length + decl.sends.length ? [decl] : []));
  if (!listing.length) return [];
  if (broken !== undefined) return [{ kind: 'error', subject: broken, detail: 'does not parse, so messages that no scenario plays are not looked for' }];
  const played = { sends: new Set<string>(), receives: new Set<string>() };
  for (const file of all) for (const scenario of file.scenarios) for (const story of scenario.stories) for (const line of story.lines) if (line.l === 'message') {
    played.sends.add(`${line.from} ${line.message}`);
    for (const to of line.to) played.receives.add(`${to} ${line.message}`);
  }
  return listing.flatMap((module) => (['receives', 'sends'] as const).flatMap((verb) => module[verb]
    .filter((message) => model.messages.has(message) && !played[verb].has(`${module.name} ${message}`))
    .map((message): Problem => ({ kind: 'error', subject: module.name, detail: `${verb} ${message}, which no scenario plays` }))));
}

export function scenarioNames({ files, scenarioFile }: Sources): string[] {
  return parseScenarios(files[scenarioFile], scenarioFile).scenarios.map((scenario) => scenario.name);
}
