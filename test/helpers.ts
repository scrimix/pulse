import { compile } from '../src/core/compile';
import { simulate, type Run } from '../src/core/runtime';
import { besides } from '../src/player/models';
/** `Constraint/key` for every violation, in order of appearance. */
export const violated = (r: Run) => r.violations.map((v) => `${v.constraint}/${v.key}`);

/** Every `.pulse` file under src/models, by path (`../src/models/energy/battery-trading.pulse`). */
export const modelFiles = import.meta.glob<string>('../src/models/**/*.pulse', { query: '?raw', import: 'default', eager: true });

/** Run one scenario of a model under src/models (`energy/scenarios/summer-day-goes-wrong.pulse`). */
export function runModel(scenarioPath: string, scenario?: string, patch: (source: string) => string = String): Run {
  const path = `../src/models/${scenarioPath}`;
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  const scenarioFile = path.slice(folder.length);
  const files = Object.fromEntries(Object.entries(besides(modelFiles, folder)).map(([name, source]) => [name, patch(source)]));
  return simulate(compile({ scenarioFile, files }, scenario));
}

/** Runs a scenario of the furniture line (`part-is-on-the-other-side`), after changing any of its three files. */
export const furniture = (file: string, scenario?: string, patch?: (source: string) => string): Run => runModel(`furniture/scenarios/${file}.pulse`, scenario, patch);

/** Leaves out every line that matches. */
export const without = (...lines: RegExp[]) => (text: string): string => lines.reduce((rest, line) => rest.split('\n').filter((l) => !line.test(l)).join('\n'), text);

/** Olaf takes a part away and the shelf does not notice: the warehouse sends a robot for it. */
export const unnoticed = (): Run => furniture('parts-go-wrong', 'PartIsGone', (s) => without(/Olaf -> PartLifted/)(s).replace(
  /(Hole: what the warehouse answers\.\n.*\n)/,
  `$1      Warehouse -> transfer(LeftStored.believedAt, upperFeed.entry) -> WarehouseRobot1
      WarehouseRobot1 -> TransferDone(LeftStored.slot, upperFeed.entry) -> Warehouse
      upperCnc -> TakenIn(upperFeed.end) -> Machining
`,
));
