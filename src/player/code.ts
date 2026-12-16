// Code view: the model as it is written, beside what it does.

import { layoutBeside, type Sources } from '../core/compile.ts';
import { parseScenarios } from '../language/parser.ts';
import { highlight } from './highlight.ts';

export type CodeFile = 'system' | 'scenarios' | 'layout';

/** The files a run is made of: the system first, then who plays it, then where things are drawn. */
export function codeFiles({ files, scenarioFile }: Sources): { what: CodeFile; name: string; text: string }[] {
  const { system } = parseScenarios(files[scenarioFile], scenarioFile);
  const all = [['system', system], ['scenarios', scenarioFile], ['layout', layoutBeside(system)]] as const;
  return all.filter(([, name]) => files[name] !== undefined).map(([what, name]) => ({ what, name: name.replace(/^.*\//, ''), text: files[name] }));
}

/** A numbered line each. Coloured line by line: nothing in Pulse goes over the end of one. A long line goes on below, further in than it began. */
export const codeLines = (text: string): string => text.trimEnd().split('\n')
  .map((line, k) => `<div class="line" data-line="${k + 1}" style="--in: ${line.search(/\S|$/) + 4}ch">${highlight(line)}\n</div>`).join('');
