// Every model under src/models: each scenario file with the system and layout files beside it.

import type { Sources } from '../core/compile';

const files = import.meta.glob<string>('../models/**/*.pulse', { query: '?raw', import: 'default', eager: true });

export interface ModelEntry { id: string; label: string; sources: Sources }

export const models: ModelEntry[] = Object.keys(files)
  .filter((path) => path.endsWith('.scenario.pulse'))
  .sort((a, b) => (a.includes('/furniture/') ? -1 : b.includes('/furniture/') ? 1 : a.localeCompare(b)))
  .map((path) => {
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    const local = Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith(folder) && !p.slice(folder.length).includes('/'))
      .map(([p, text]) => [p.slice(folder.length), text]));
    const scenarioFile = path.slice(folder.length);
    const id = path.replace('../models/', '');
    return { id, label: id.replace('.scenario.pulse', ''), sources: { files: local, scenarioFile } };
  });
