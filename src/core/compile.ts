// Builds a model from the text of a scenario file, the system it names and the layout beside it.

import { seenFrom } from '../language/files.ts';
import { parseLayout, parseScenarios, parseSystem, type OtherFiles } from '../language/parser.ts';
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

/** The other scenario files that a file imports from (`import SetUp from "set-up.pulse";`), and those these import from. */
export function importedBy(scenarioFile: string, read: (name: string) => string | undefined): string[] {
  const found: string[] = [];
  const visit = (name: string) => {
    const text = read(name);
    if (text !== undefined) for (const from of parseScenarios(text, name).imports) {
      const other = seenFrom(name, from);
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
    // The same file can be named in other ways: `./shop.pulse`.
    const text = files[name] ?? files[Object.keys(files).find((other) => seenFrom('', other) === seenFrom('', name)) ?? ''];
    if (text === undefined) throw new Error(`missing file ${name}`);
    return text;
  };
  // A loop over quarters needs the system: it says how long one is.
  let system: SystemFile | undefined;
  const splits = (name: string) => splitsOf(system ??= parseSystem(read(name), name));
  const others = { read, played: scenarioFile };
  const scenarios = parseScenarios(read(scenarioFile), scenarioFile, splits, others);
  const beside = layoutBeside(scenarios.system);
  const layout = files[beside] === undefined ? undefined : beside;
  system ??= parseSystem(read(scenarios.system), scenarios.system);
  const model = buildModel(system, layout ? parseLayout(read(layout), layout) : emptyLayout, scenarios, scenarioName, (from, by = scenarioFile) => {
    const path = seenFrom(by, from);
    if (path === scenarioFile) return { file: scenarios, path: undefined };
    const file = parseScenarios(read(path), path, () => splitsOf(system!), others);
    if (seenFrom(path, file.system) !== seenFrom(scenarioFile, scenarios.system)) throw new Error(`${path} plays ${file.system}, another system than ${scenarioFile}`);
    return { file, path };
  });
  const { all, broken } = scenarioFiles(files, scenarios, scenarioFile, splitsOf(system), others);
  // Whether a cart is worked on is the same in every scenario, also in one where nobody happens to change a cart.
  const created = kindsIn(all);
  model.worked = new Set([
    ...workedOn(model).keys(),
    ...all.flatMap((file) => {
      const here = kindsIn([file]);
      return file.scenarios.flatMap((scenario) => [...workedOn(model, scenario.stories, (name) => here.get(name) ?? created.get(name) ?? keyedKind(model, name)).keys()]);
    }),
  ]);
  model.problems.push(...neverPlayed(system, model, all, broken));
  return model;
}

/** `Energy[14:30, CheckSetpoint.direction]`, whose key is worked out from its story: an Energy. */
const keyedKind = (model: Model, name: string) => { const kind = name.split('[')[0]; return kind !== name && model.kinds.get(kind)?.per ? kind : undefined; };

/** The things that scenarios name, by name → kind. */
const kindsIn = (files: ScenarioFile[]) => new Map(files.flatMap((file) => file.scenarios).flatMap(({ instances, stories }) => [
  ...instances, ...stories.flatMap((story) => story.lines).flatMap((line) => (line.l === 'new' ? [line.instance] : [])),
]).map(({ name, kind }) => [name, kind]));

/** Is it a scenario file of this system, even one that does not parse? `name` and `system` as seen from the same place. */
export function playsSystem(text: string, name: string, system: string): boolean {
  const named = /(?:^|;)\s*scenarios\s+for\s+"([^"]+)"/m.exec(text)?.[1];
  return named !== undefined && seenFrom(name, named) === seenFrom('', system);
}

/** All the scenario files of the system that are there, and the first one that does not parse. */
function scenarioFiles(files: Sources['files'], scenarios: ScenarioFile, scenarioFile: string, splits: Map<string, Split>, others: OtherFiles): { all: ScenarioFile[]; broken?: string } {
  const all = [scenarios];
  let broken: string | undefined;
  for (const [name, text] of Object.entries(files)) if (name !== scenarioFile && playsSystem(text, name, seenFrom(scenarioFile, scenarios.system))) {
    try {
      all.push(parseScenarios(text, name, () => splits, others));
    } catch { broken ??= name; }
  }
  return { all, broken };
}

/** `Monitor[North]` is one of the module Monitor. */
const moduleName = (party: string) => party.replace(/^(\w+)\[.+\]$/, '$1');

/** Messages a module lists that no scenario of the system plays: when does this happen? */
function neverPlayed(system: SystemFile, model: Model, all: ScenarioFile[], broken?: string): Problem[] {
  const listing = system.decls.flatMap((decl) => (decl.d === 'module' && decl.receives.length + decl.sends.length ? [decl] : []));
  if (!listing.length) return [];
  // A set-up that others start from plays nothing itself: what it leaves out is not looked for.
  if (!all[0].scenarios.some((scenario) => scenario.stories.some((story) => story.lines.some((line) => line.l === 'message')))) return [];
  if (broken !== undefined) return [{ kind: 'error', subject: broken, detail: 'does not parse, so messages that no scenario plays are not looked for' }];
  const played = { sends: new Set<string>(), receives: new Set<string>() };
  for (const file of all) for (const scenario of file.scenarios) for (const story of scenario.stories) for (const line of story.lines) if (line.l === 'message') {
    played.sends.add(`${moduleName(line.from)} ${line.message}`);
    for (const to of line.to) played.receives.add(`${moduleName(to)} ${line.message}`);
  }
  // One line for each module, so that other errors are not lost among them.
  return listing.flatMap((module) => (['receives', 'sends'] as const).flatMap((verb): Problem[] => {
    const missing = module[verb].filter((message) => model.messages.has(message) && !played[verb].has(`${module.name} ${message}`));
    return missing.length ? [{ kind: 'error', subject: module.name, detail: `${verb} ${missing.join(', ')}, which no scenario plays` }] : [];
  }));
}

export function scenarioNames({ files, scenarioFile }: Sources): string[] {
  return parseScenarios(files[scenarioFile], scenarioFile).scenarios.map((scenario) => scenario.name);
}
