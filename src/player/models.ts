// The models to choose from: each file in a `scenarios` folder, with the system and layout files in the folder above.
// The player does not know where they are; whoever serves it hands them over (`scripts/play.mjs`).

import type { Sources } from '../core/compile.ts';

/** The files a scenario file can name, as seen from its folder: those of its model, which is the folder above a `scenarios` folder. */
export function besides(all: Record<string, string>, folder: string): Record<string, string> {
  const model = folder.endsWith('/scenarios/') ? folder.slice(0, -'scenarios/'.length) : folder;
  return Object.fromEntries(Object.entries(all).filter(([path]) => path.startsWith(model))
    .map(([path, text]) => [path.startsWith(folder) ? path.slice(folder.length) : `../${path.slice(model.length)}`, text]));
}

export interface ModelEntry { id: string; label: string; sources: Sources }

const onlyScenes = (text: string): boolean => {
  const code = text.replace(/\/\/.*/g, '');
  return /\bscene\s+\w+\s*\(/.test(code) && !/\bscenario\s+\w/.test(code);
};

/** Files by path (`shop/scenarios/ann-buys.pulse`) → one entry per scenario file. */
export const modelEntries = (files: Record<string, string>): ModelEntry[] => Object.keys(files)
  // A file with only scenes has nothing to play.
  .filter((path) => path.includes('/scenarios/') && !onlyScenes(files[path]))
  .sort((a, b) => a.localeCompare(b))
  .map((id) => {
    const folder = id.slice(0, id.lastIndexOf('/') + 1);
    return { id, label: id.replace('/scenarios/', '/').replace(/\.pulse$/, ''), sources: { files: besides(files, folder), scenarioFile: id.slice(folder.length) } };
  });
