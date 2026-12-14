import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { layoutBeside } from '../src/core/compile.ts';
import { parseScenarios } from '../src/language/parser.ts';

/** Reads a scenario file and the system (and layout, if any) files it names. */
export function readSources(scenarioPath) {
  const text = readFileSync(scenarioPath, 'utf8');
  const { system, layout: named } = parseScenarios(text, scenarioPath);
  const dir = dirname(scenarioPath);
  const scenarioFile = basename(scenarioPath);
  const beside = layoutBeside(system);
  const layout = named ?? (existsSync(join(dir, beside)) ? beside : undefined);
  return {
    scenarioFile,
    files: {
      [scenarioFile]: text,
      [system]: readFileSync(join(dir, system), 'utf8'),
      ...(layout ? { [layout]: readFileSync(join(dir, layout), 'utf8') } : {}),
    },
  };
}
