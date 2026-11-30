import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parsePulse, parseScenarios } from '../src/language/parser.ts';
import { runFurnitureScenario } from '../src/models/furnitureScenario.ts';

const [filename, name, ...extra] = process.argv.slice(2);
if (!filename || !name || extra.length) {
  console.error('Usage: pnpm scenario <file.scenario.pulse> <name>');
  process.exitCode = 1;
} else {
  try {
    const document = parseScenarios(readFileSync(filename, 'utf8'), filename);
    const scenario = document.scenarios.find((decl) => decl.name === name);
    if (!scenario) throw new Error(`unknown scenario ${name}`);
    const systemPath = resolve(dirname(filename), document.system);
    const system = parsePulse(readFileSync(systemPath, 'utf8'), systemPath);
    const seedPath = resolve(dirname(filename), document.data);
    const fixture = JSON.parse(readFileSync(seedPath, 'utf8'));
    const run = runFurnitureScenario(system, scenario, fixture);
    const byEvent = new Map();
    for (const violation of run.violations) {
      const violations = byEvent.get(violation.startEvent) ?? [];
      violations.push(violation);
      byEvent.set(violation.startEvent, violations);
    }
    for (const event of run.trace) {
      if (event.message) {
        const { from, type, payload, to } = event.message;
        console.log(`${event.time}s  ${from} -> ${type}(${Object.entries(payload).map(([key, val]) => `${key}: ${JSON.stringify(val)}`).join(', ')}) -> ${to}`);
      }
      for (const violation of byEvent.get(event.id) ?? []) {
        const body = { constraint: violation.constraint, entities: violation.entities, causedBy: event.id, detail: violation.detail };
        const fields = Object.entries(body).map(([key, val]) => `${key}: ${JSON.stringify(val)}`).join(', ');
        console.log(`${violation.start}s  PulseRuntime -> SystemError(${fields}) -> Trace`);
      }
    }
    const count = run.violations.length;
    console.log(`${name} completed (${run.until}s virtual time, ${count} system error${count === 1 ? '' : 's'})`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
