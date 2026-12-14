// Every model under src/models: each scenario file (`x.scenario.pulse`, or any file in a `scenarios` folder)
// with the system and layout files beside it or, for a `scenarios` folder, in the folder above.

import type { Sources } from '../core/compile';

const files = import.meta.glob<string>('../models/**/*.pulse', { query: '?raw', import: 'default', eager: true });

/** The files a scenario file can name: those in its folder, and those above a `scenarios` folder as `../name`. */
export function besides(all: Record<string, string>, folder: string): Record<string, string> {
  const within = (dir: string, prefix: string) => Object.entries(all)
    .filter(([p]) => p.startsWith(dir) && !p.slice(dir.length).includes('/')).map(([p, text]) => [prefix + p.slice(dir.length), text]);
  return Object.fromEntries([...within(folder, ''), ...(folder.endsWith('/scenarios/') ? within(folder.slice(0, -'scenarios/'.length), '../') : [])]);
}

export interface ModelEntry { id: string; label: string; sources: Sources }

export const models: ModelEntry[] = Object.keys(files)
  .filter((path) => path.endsWith('.scenario.pulse') || path.includes('/scenarios/'))
  .sort((a, b) => (a.includes('/furniture/') ? -1 : b.includes('/furniture/') ? 1 : a.localeCompare(b)))
  .map((path) => {
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    const local = besides(files, folder);
    const scenarioFile = path.slice(folder.length);
    const id = path.replace('../models/', '');
    return { id, label: id.replace('/scenarios/', '/').replace(/(\.scenario)?\.pulse$/, ''), sources: { files: local, scenarioFile } };
  });
