// Code view: the model as it is written, beside what it does.

import { layoutBeside, importedBy, type Sources } from '../core/compile.ts';
import { parseScenarios } from '../language/parser.ts';
import { readLines, type SceneLine } from '../language/scenes.ts';
import { thingsIn } from '../language/things.ts';
import { highlight } from './highlight.ts';

/** `start`: a file the scenarios import from; the second one is `start2`. */
export type CodeFile = 'system' | 'scenarios' | 'layout' | `start${number | ''}`;

/** The files a run is made of: the system first, then who plays it and what that imports, then where things are drawn. `path`: as the run names it. */
export function codeFiles({ files, scenarioFile }: Sources): { what: CodeFile; name: string; path: string; text: string }[] {
  const { system } = parseScenarios(files[scenarioFile], scenarioFile);
  const starts = importedBy(scenarioFile, (name) => files[name]).map((name, k): [CodeFile, string] => [`start${k ? k + 1 : ''}`, name]);
  const all: [CodeFile, string][] = [['system', system], ['scenarios', scenarioFile], ...starts, ['layout', layoutBeside(system)]];
  return all.filter(([, name]) => files[name] !== undefined).map(([what, name]) => ({ what, name: name.replace(/^.*\//, ''), path: name, text: files[name] }));
}

/** The scene lines of a scenario file, for `codeLines`; none for the system and the layout, which play nothing. */
export const sceneLines = ({ files, scenarioFile }: Sources, file: { what: CodeFile; path: string }): SceneLine[] | undefined => (file.what === 'system' || file.what === 'layout' ? undefined
  : readLines(file.path, { read: (name) => files[name], played: scenarioFile }));

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A numbered line each. Coloured line by line: nothing in Pulse goes over the end of one. A long line goes on below, further in than it began.
 * Below a line that plays a scene are the lines of the scene, closed at first. `data-key`: the lines that lead there, `41/5` for line 5 of the scene that line 41 plays.
 */
export const codeLines = (text: string, things = thingsIn(text), lines: SceneLine[] = text.trimEnd().split('\n').map((line, k) => ({ line: k + 1, text: line, plays: [] }))): string => rows(lines, things, '', 0);

function rows(lines: SceneLine[], things: Set<string>, under: string, further: number): string {
  const starts = new Map(lines.flatMap(({ plays }) => plays).map((play) => [play.line, play.scene]));
  return lines.map(({ line, text, plays }) => {
    // The text in a span of its own, so a problem's squiggle is under the text and not the indent.
    const indent = text.search(/\S|$/);
    const key = `${under}${line}`;
    const scene = starts.get(line);
    const row = `<div class="line${scene ? ' plays' : ''}" data-line="${line}" data-key="${key}" style="--in: ${further + indent + 4}ch"${scene ? ` title="Show or hide the lines of ${scene.name}"` : ''}>${' '.repeat(further + indent)}<span class="text">${highlight(text.slice(indent), things)}</span>`
      + `${scene ? `<span class="who">${escape(scene.who.join(', '))}</span>` : ''}\n</div>`;
    return row + plays.map((play) => {
      const from = lines.find((other) => other.line === play.line)!.text.search(/\S|$/);
      return `<div class="scene" data-scene="${under}${play.line}" hidden><div class="from" style="--in: ${further + from + 2}ch">${escape(play.scene.name)}${play.scene.file ? `, ${escape(play.scene.file.replace(/^.*\//, ''))}` : ''}</div>${rows(play.scene.lines, things, `${under}${play.line}/`, further + from + 2)}</div>`;
    }).join('');
  }).join('');
}
