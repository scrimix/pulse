// The models to choose from: each file in a `scenarios` folder, with the system and layout files in the folder above.
// The player does not know where they are; whoever serves it hands them over (`scripts/play.mjs`).

import type { Sources } from '../core/compile.ts';

/** The files a scenario file can name: those in its folder, and those above a `scenarios` folder as `../name`. */
export function besides(all: Record<string, string>, folder: string): Record<string, string> {
  const within = (dir: string, prefix: string) => Object.entries(all)
    .filter(([p]) => p.startsWith(dir) && !p.slice(dir.length).includes('/')).map(([p, text]) => [prefix + p.slice(dir.length), text]);
  return Object.fromEntries([...within(folder, ''), ...(folder.endsWith('/scenarios/') ? within(folder.slice(0, -'scenarios/'.length), '../') : [])]);
}

export interface ModelEntry { id: string; label: string; sources: Sources }

/** Files by path (`shop/scenarios/ann-buys.pulse`) → one entry per scenario file. */
export const modelEntries = (files: Record<string, string>): ModelEntry[] => Object.keys(files)
  .filter((path) => path.includes('/scenarios/'))
  .sort((a, b) => a.localeCompare(b))
  .map((id) => {
    const folder = id.slice(0, id.lastIndexOf('/') + 1);
    return { id, label: id.replace('/scenarios/', '/').replace(/\.pulse$/, ''), sources: { files: besides(files, folder), scenarioFile: id.slice(folder.length) } };
  });
