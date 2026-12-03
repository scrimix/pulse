import { compile } from '../src/core/compile.ts';
import { readSources } from './load.mjs';

// Usage: pnpm parse <file.scenario.pulse> — parses the scenario, system and layout and prints static findings.
const [file, scenario] = process.argv.slice(2);
if (!file) {
  console.error('Usage: pnpm parse <file.scenario.pulse> [Scenario]');
  process.exitCode = 1;
} else {
  try {
    const model = compile(readSources(file), scenario);
    console.log(`${model.name}: ${model.kinds.size} kinds, ${model.instances.length} instances, ${model.modules.size} modules, `
      + `${model.knowledge.size} knowledge items, ${model.messages.size} messages, ${model.constraints.length} constraints`);
    for (const f of model.findings) console.log(`${f.kind} ${f.subject}: ${f.detail}`);
    if (!model.findings.length) console.log('no static findings');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
