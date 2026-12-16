import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { layoutBeside } from '../src/core/compile.ts';
import { parseScenarios } from '../src/language/parser.ts';

/** Reads a scenario file, the system it names, the layout beside that, if any, and the scenario files next to it. */
export function readSources(scenarioPath) {
  const text = readFileSync(scenarioPath, 'utf8');
  const { system } = parseScenarios(text, scenarioPath);
  const dir = dirname(scenarioPath);
  const scenarioFile = basename(scenarioPath);
  const beside = layoutBeside(system);
  const layout = existsSync(join(dir, beside)) ? beside : undefined;
  return {
    scenarioFile,
    files: {
      ...Object.fromEntries(readdirSync(dir).filter((name) => name.endsWith('.pulse')).map((name) => [name, readFileSync(join(dir, name), 'utf8')])),
      [scenarioFile]: text,
      [system]: readFileSync(join(dir, system), 'utf8'),
      ...(layout ? { [layout]: readFileSync(join(dir, layout), 'utf8') } : {}),
    },
  };
}
