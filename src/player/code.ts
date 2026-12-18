// Code view: the model as it is written, beside what it does.

import { layoutBeside, startedFrom, type Sources } from '../core/compile.ts';
import { parseScenarios } from '../language/parser.ts';
import { thingsIn } from '../language/things.ts';
import { highlight } from './highlight.ts';

/** `start`: a file the scenarios start from; the second one is `start2`. */
export type CodeFile = 'system' | 'scenarios' | 'layout' | `start${number | ''}`;

/** The files a run is made of: the system first, then who plays it and what that starts from, then where things are drawn. `path`: as the run names it. */
export function codeFiles({ files, scenarioFile }: Sources): { what: CodeFile; name: string; path: string; text: string }[] {
  const { system } = parseScenarios(files[scenarioFile], scenarioFile);
  const starts = startedFrom(scenarioFile, (name) => files[name]).map((name, k): [CodeFile, string] => [`start${k ? k + 1 : ''}`, name]);
  const all: [CodeFile, string][] = [['system', system], ['scenarios', scenarioFile], ...starts, ['layout', layoutBeside(system)]];
  return all.filter(([, name]) => files[name] !== undefined).map(([what, name]) => ({ what, name: name.replace(/^.*\//, ''), path: name, text: files[name] }));
}

/** A numbered line each. Coloured line by line: nothing in Pulse goes over the end of one. A long line goes on below, further in than it began. */
export const codeLines = (text: string, things = thingsIn(text)): string => text.trimEnd().split('\n')
  .map((line, k) => {
    // The text in a span of its own, so a problem's squiggle is under the text and not the indent.
    const indent = line.search(/\S|$/);
    return `<div class="line" data-line="${k + 1}" style="--in: ${indent + 4}ch">${line.slice(0, indent)}<span class="text">${highlight(line.slice(indent), things)}</span>\n</div>`;
  }).join('');
