import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseScenarios } from '../src/language/parser.ts';

/** Reads a scenario file and the system (and layout, if any) files it names. */
export function readSources(scenarioPath) {
  const text = readFileSync(scenarioPath, 'utf8');
  const { system, layout } = parseScenarios(text, scenarioPath);
  const dir = dirname(scenarioPath);
  const scenarioFile = basename(scenarioPath);
  return {
    scenarioFile,
    files: {
      [scenarioFile]: text,
      [system]: readFileSync(join(dir, system), 'utf8'),
      ...(layout ? { [layout]: readFileSync(join(dir, layout), 'utf8') } : {}),
    },
  };
}
