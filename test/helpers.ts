import { compile } from '../src/core/compile';
import type { Problem } from '../src/core/model';
import { simulate, type Run } from '../src/core/runtime';
import { isAmount, type Value } from '../src/core/values';
import { besides } from '../src/player/models';

/** The same value with each amount as its number in base units (6 MWh is 21600): for tests that do arithmetic on it. */
export function base<T>(v: T): T {
  if (isAmount(v)) return v.n as T;
  if (Array.isArray(v)) return v.map(base) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, Value>).map(([k, x]) => [k, base(x)])) as T;
  return v;
}
/** The old shop in test/models is from before knowledge blocks said what they know of others; that is not what its tests are about. */
export const settled = (staticProblems: Problem[]) => staticProblems.filter((f) => f.kind !== 'indirect');

/** `Constraint/key` for every violation, in order of appearance. */
export const violated = (r: Run) => r.violations.map((v) => `${v.constraint}/${v.key}`);

/** Every `.pulse` file under src/models, by path (`../src/models/energy/battery-trading.pulse`). */
export const modelFiles = import.meta.glob<string>('../src/models/**/*.pulse', { query: '?raw', import: 'default', eager: true });

/** The shop as it was with many small scenarios, kept for the tests of the language: the shop itself can then change freely. */
const caseFiles = import.meta.glob<string>('./models/**/*.pulse', { query: '?raw', import: 'default', eager: true });
export const allFiles: Record<string, string> = { ...modelFiles, ...Object.fromEntries(Object.entries(caseFiles).map(([path, text]) => [path.replace('./models/', '../src/models/'), text])) };

/**
 * Run one scenario of a model under src/models (`energy/scenarios/summer-day-goes-wrong.pulse`). A patch
 * that takes lines out of a story leaves listed messages unplayed; that is not what such a test is about.
 */
export function runModel(scenarioPath: string, scenario?: string, patch?: (source: string) => string): Run {
  const path = `../src/models/${scenarioPath}`;
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  const scenarioFile = path.slice(folder.length);
  const files = Object.fromEntries(Object.entries(besides(allFiles, folder)).map(([name, source]) => [name, patch ? patch(source) : source]));
  const model = compile({ scenarioFile, files }, scenario);
  if (scenarioPath.startsWith('shop-cases/')) model.problems = settled(model.problems);
  if (patch) model.problems = model.problems.filter((f) => !f.detail.endsWith('which no scenario plays'));
  return simulate(model);
}

/** Runs a scenario of the furniture line (`part-is-on-the-other-side`), after changing any of its three files. */
export const furniture = (file: string, scenario?: string, patch?: (source: string) => string): Run => runModel(`furniture/scenarios/${file}.pulse`, scenario, patch);

/** Leaves out every line that matches. */
export const without = (...lines: RegExp[]) => (text: string): string => lines.reduce((rest, line) => rest.split('\n').filter((l) => !line.test(l)).join('\n'), text);

/** Leaves out the messages, and the lines that make or change something from them (`change X by M from AddWage { … }`). */
export const unsent = (...messages: string[]) => (text: string): string => {
  const sent = new RegExp(`-> (${messages.join('|')})\\(`);
  const from = new RegExp(`^\\s*(new|change) .* from (\\w+, )*(${messages.join('|')})\\b`);
  const out: string[] = [];
  let open = 0;
  for (const line of text.split('\n')) {
    if (open) { open += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length; continue; }
    if (from.test(line)) { open = (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length; continue; }
    if (!sent.test(line)) out.push(line);
  }
  return out.join('\n');
};

/** Olaf takes a part away and the shelf does not notice: the warehouse sends a robot for it. */
export const unnoticed = (): Run => furniture('parts-go-wrong', 'PartIsGone', (s) => without(/Olaf -> PartLifted/)(s).replace(
  /(Hole: what the warehouse answers\.\n.*\n)/,
  `$1      Warehouse -> Transfer(StoredPart[Left01].believedAt, upperFeed.entry) -> WarehouseRobot1
      WarehouseRobot1 -> TransferDone(StoredPart[Left01].slot, upperFeed.entry) -> Warehouse
      WarehouseRobot1 -> Ready() -> Warehouse
      upperCnc -> TakenIn(upperFeed.end) -> Machining
`,
));
