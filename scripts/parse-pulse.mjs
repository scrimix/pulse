import { compile } from '../src/core/compile.ts';
import { readSources } from './load.mjs';

// Usage: pnpm parse <scenario file> — parses the scenario, system and layout and prints errors and the problems seen before the run.
const [file, scenario] = process.argv.slice(2);
if (!file) {
  console.error('Usage: pnpm parse <scenario file> [Scenario]');
  process.exitCode = 1;
} else {
  try {
    const model = compile(readSources(file), scenario);
    console.log(`${model.name}: ${model.kinds.size} kinds, ${model.instances.length} instances, ${model.modules.size} modules, `
      + `${model.data.size} items of data, ${model.messages.size} messages, ${model.constraints.length} constraints`);
    for (const f of model.problems) console.log(`${f.kind} ${f.subject}: ${f.detail}`);
    if (!model.problems.length) console.log('no errors or problems');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
