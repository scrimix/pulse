import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { layoutBeside, importedBy, playsSystem } from '../src/core/compile.ts';
import { parseScenarios } from '../src/language/parser.ts';

/** Every `.pulse` file in a folder and the folders in it. */
const pulseFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory()
  ? (entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : pulseFiles(join(dir, entry.name)))
  : entry.name.endsWith('.pulse') ? [join(dir, entry.name)] : []));

/** Reads a scenario file, the system it names, the layout beside that, if any, all scenario files of the system (below its folder), and those that they import from. */
export function readSources(scenarioPath) {
  const text = readFileSync(scenarioPath, 'utf8');
  const { system } = parseScenarios(text, scenarioPath);
  const dir = dirname(scenarioPath);
  const scenarioFile = basename(scenarioPath);
  const beside = layoutBeside(system);
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : undefined);
  const all = [...new Set([scenarioFile, ...[...pulseFiles(dir), ...pulseFiles(dirname(join(dir, system)))].map((file) => relative(dir, file).replaceAll(sep, '/'))])]
    .filter((name) => name === scenarioFile || playsSystem(read(name), name, system));
  // One that does not parse is reported when the model is made.
  const imports = (name) => { try { return importedBy(name, read); } catch (error) { if (name === scenarioFile) throw error; return []; } };
  const starts = [...new Set([...all, ...all.flatMap(imports)])].filter((name) => read(name) !== undefined);
  const layout = existsSync(join(dir, beside)) ? beside : undefined;
  return {
    scenarioFile,
    files: {
      ...Object.fromEntries(starts.map((name) => [name, read(name)])),
      [scenarioFile]: text,
      [system]: readFileSync(join(dir, system), 'utf8'),
      ...(layout ? { [layout]: readFileSync(join(dir, layout), 'utf8') } : {}),
    },
  };
}
