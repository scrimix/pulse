import { compile, scenarioNames } from '../src/core/compile.ts';
import { readSources } from './load.mjs';
import { formatRun } from '../src/core/report.ts';
import { simulate } from '../src/core/runtime.ts';

// Usage: pnpm scenario <file.scenario.pulse> [Scenario | --all] [--brief]
const args = process.argv.slice(2);
const brief = args.includes('--brief');
const [file, name] = args.filter((arg) => !arg.startsWith('--'));
if (!file) {
  console.error('Usage: pnpm scenario <file.scenario.pulse> [Scenario | --all] [--brief]');
  process.exitCode = 1;
} else {
  try {
    const sources = readSources(file);
    const names = args.includes('--all') ? scenarioNames(sources) : [name];
    for (const scenario of names) {
      console.log(formatRun(simulate(compile(sources, scenario)), { brief }));
      console.log();
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
