// Where a name in a Pulse file is defined, in this file or another, and where else it is used: for ctrl+click in VS Code. It reads the words only, so it
// also works while a file is being typed.

import { seenFrom } from './files.ts';
import { lex, type Token } from './lexer.ts';

/** `line` and `column` from 1, as in the lexer. */
export interface Definition { file: string; line: number; column: number; length: number }

const DECLARES = new Set('scene scenario story system layout knowledge module device node entity type enum unit message constraint issue action'.split(' '));

/** `read`: the text of a file, by its path as seen from where `file` is seen from; nothing when it is not there. */
export function definitionAt(file: string, line: number, column: number, read: (file: string) => string | undefined): Definition | undefined {
  const tokens = wordsOf(file, read);
  const k = tokens.findIndex((t) => t.line === line && t.column <= column && column <= t.column + t.text.length && (t.kind === 'name' || t.kind === 'string'));
  if (k < 0) return undefined;
  const token = tokens[k];
  if (token.kind === 'string') {
    const other = isWord(tokens[k - 1], 'from', 'for') ? seenFrom(file, token.text.slice(1, -1)) : undefined;
    return other !== undefined && read(other) !== undefined ? { file: other, line: 1, column: 1, length: 0 } : undefined;
  }
  // A field, or a value given by name.
  if (isMark(tokens[k - 1], '.') || (isMark(tokens[k + 1], ':') && isMark(tokens[k - 1], '(', ',', '{', ';'))) return undefined;
  const param = paramOf(tokens, k);
  return param ? at(file, param) : find(token.text, file, k, read, new Set());
}

/** Every place that names the same thing as the one at this place, its definition too. `files`: where to look. */
export function referencesTo(file: string, line: number, column: number, files: string[], read: (file: string) => string | undefined): Definition[] {
  const target = definitionAt(file, line, column, read);
  const name = target && wordsOf(target.file, read).find((t) => t.line === target.line && t.column === target.column)?.text;
  if (!target || !target.length || !name) return [];
  return [...new Set([file, target.file, ...files])].flatMap((other) => wordsOf(other, read).filter((t) => t.kind === 'name' && t.text === name).flatMap((t) => {
    const found = definitionAt(other, t.line, t.column, read);
    return found && found.file === target.file && found.line === target.line && found.column === target.column ? [at(other, t)] : [];
  }));
}

/** Looks in the file itself, then in what it imports, then in the system and its layout. */
function find(name: string, file: string, from: number | undefined, read: (file: string) => string | undefined, seen: Set<string>): Definition | undefined {
  if (seen.has(file)) return undefined;
  seen.add(file);
  const tokens = wordsOf(file, read);
  const here = declaredAt(tokens, name);
  // Two scenarios of a file can each have their own Ann: it is the one of this scenario, or of the one it extends.
  let scenario = from === undefined ? -1 : scenarioOf(tokens, from);
  let imported = false;
  for (const passed = new Set<number>(); scenario >= 0 && !passed.has(scenario);) {
    const near = here.find((k) => scenarioOf(tokens, k) === scenario);
    if (near !== undefined) return at(file, tokens[near]);
    passed.add(scenario);
    if (!isWord(tokens[scenario + 2], 'extends')) break;
    const base = tokens[scenario + 3]?.text;
    scenario = tokens.findIndex((t, k) => isWord(t, 'scenario') && tokens[k + 1]?.text === base);
    imported = scenario < 0;
  }
  if (here.length && !imported) return at(file, tokens[here[0]]);
  for (const other of othersOf(file, tokens)) {
    const found = find(name, other, undefined, read, seen);
    if (found) return found;
  }
  return here.length ? at(file, tokens[here[0]]) : undefined;
}

/** What the file imports or is played for, and the system with its layout. */
function othersOf(file: string, tokens: Token[]): string[] {
  const others = tokens.flatMap((t, k) => (t.kind === 'string' && isWord(tokens[k - 1], 'from', 'for') ? [seenFrom(file, t.text.slice(1, -1))] : []));
  if (/\.layout\.pulse$/.test(file)) others.push(file.replace(/\.layout\.pulse$/, '.pulse'));
  else if (isWord(tokens[0], 'system')) others.push(file.replace(/\.pulse$/, '.layout.pulse'));
  return others;
}

/** The file and the files it is read with (what it imports or is played for, the system, its layout): for the values of enums, which are declared in the system. */
export function filesSeenWith(file: string, read: (file: string) => string | undefined, seen = new Set<string>()): string[] {
  if (seen.has(file) || read(file) === undefined) return [];
  seen.add(file);
  return [file, ...othersOf(file, wordsOf(file, read)).flatMap((other) => filesSeenWith(other, read, seen))];
}

/** Where the file declares the name: `message PlaceOrder`, `Customer Ann;`, `new Cart AnnCart by …`, or a thing given to the scene that makes it. */
function declaredAt(tokens: Token[], name: string): number[] {
  const named = tokens.flatMap((t, k) => (t.kind === 'name' && t.text === name ? [k] : []));
  const said = named.filter((k) => {
    const before = tokens[k - 1];
    if (isEnumValue(tokens, k)) return true;
    if (before?.kind !== 'name') return false;
    if (DECLARES.has(before.text)) return true;
    return /^[A-Z]/.test(before.text) && (tokens[k - 2] === undefined || isWord(tokens[k - 2], 'new') || (isWord(tokens[k - 2], 'change') && isWord(tokens[k - 3], 'or') && isWord(tokens[k - 4], 'new')) || isMark(tokens[k - 2], '{', '}', ';', ')'))
      && (isMark(tokens[k + 1], '{', ';') || isWord(tokens[k + 1], 'at', 'in', 'by'));
  });
  return said.length ? said : named.filter((k) => /^[A-Z]/.test(name) && givenToScene(tokens, k));
}

/** Is the token between the brackets of `play Name(…)`? */
function givenToScene(tokens: Token[], k: number): boolean {
  let depth = 0;
  for (let n = k - 1; n >= 2; n--) {
    if (isMark(tokens[n], ')')) depth++;
    else if (isMark(tokens[n], '(') && depth-- === 0) return isWord(tokens[n - 2], 'play');
    else if (isMark(tokens[n], ';', '{', '}')) return false;
  }
  return false;
}

/** The name in the head of the scene around the token, `order` in `scene PrepareOrder(order, …)`. */
function paramOf(tokens: Token[], k: number): Token | undefined {
  let scene = k;
  while (scene >= 0 && !(isWord(tokens[scene], 'scene', 'scenario') && tokens[scene + 1]?.kind === 'name')) scene--;
  if (!isWord(tokens[scene], 'scene')) return undefined;
  for (let n = scene + 3; n < tokens.length && !isMark(tokens[n], ')'); n++) {
    if (tokens[n].text === tokens[k].text && !isMark(tokens[n - 1], ':')) return tokens[n];
  }
  return undefined;
}

function scenarioOf(tokens: Token[], k: number): number {
  while (k >= 0 && !(isWord(tokens[k], 'scenario', 'scene') && tokens[k + 1]?.kind === 'name')) k--;
  return k;
}

/** The words of each file as it was read last. */
const readBefore = new Map<string, { text: string; words: Token[] }>();
function wordsOf(file: string, read: (file: string) => string | undefined): Token[] {
  const text = read(file) ?? '';
  const before = readBefore.get(file);
  if (before?.text === text) return before.words;
  let words: Token[] = [];
  try { words = lex(text).filter((token) => token.kind !== 'comment'); } catch { /* It is being typed. */ }
  readBefore.set(file, { text, words });
  return words;
}
const at = (file: string, { line, column, text }: Token): Definition => ({ file, line, column, length: text.length });
const isWord = (token: Token | undefined, ...words: string[]) => token?.kind === 'name' && words.includes(token.text);
const isMark = (token: Token | undefined, ...marks: string[]) => token?.kind === 'punct' && marks.includes(token.text);

/** A value of `enum PlantSide { upper, lower }`. */
function isEnumValue(tokens: Token[], k: number): boolean {
  let j = k - 1;
  while (isMark(tokens[j], ',') && tokens[j - 1]?.kind === 'name') j -= 2;
  return isMark(tokens[j], '{') && isWord(tokens[j - 2], 'enum');
}
