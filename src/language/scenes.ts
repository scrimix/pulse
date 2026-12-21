// A scene as it reads where a story plays it: its own lines, with the names it is given in them. For reading only; what runs is put in place by the parser.

import { lex, type Token } from './lexer.ts';
import { valueAt } from './loops.ts';
import { outlineOf, sceneIn, type OtherFiles, type Outline } from './parser.ts';

export interface OpenScene {
  name: string;
  /** The file it is written in, none for the one that is played. */
  file?: string;
  /** Who says something in it, or is told, in the order they come. */
  who: string[];
  lines: SceneLine[];
}
/** `line`: where it is written. `plays`: the scenes whose `play` ends on this line, each with the line it begins on. */
export interface SceneLine { line: number; text: string; plays: { line: number; scene: OpenScene }[] }

const punct = (token: Token | undefined, text: string) => token?.kind === 'punct' && token.text === text;

/** The lines of a scenario file, with the scenes that are played in them. */
export function readLines(name: string, others: OtherFiles): SceneLine[] {
  const text = others.read(name);
  return opened(text.trimEnd().split('\n'), 1, outlineOf(text, name, others), []);
}

function opened(lines: string[], first: number, outline: Outline, within: string[]): SceneLine[] {
  const out = lines.map((text, k): SceneLine => ({ line: first + k, text, plays: [] }));
  const tokens = lex(lines.join('\n')).filter((token) => token.kind !== 'comment');
  tokens.forEach((token, k) => {
    if (token.kind !== 'name' || token.text !== 'play' || tokens[k + 1]?.kind !== 'name' || !punct(tokens[k + 2], '(')) return;
    const { values, end } = given(tokens, k + 3);
    const scene = sceneIn(outline, tokens[k + 1].text);
    if (!scene || !end) return;
    const id = `${scene.outline.name} ${scene.name}`;
    if (within.includes(id)) return;
    const named = new Map<string, Token[]>();
    values.forEach(({ name, tokens: value }, n) => {
      const param = name === undefined ? scene.params[n] : scene.params.find((p) => p.name === name);
      if (param) named.set(param.name, param.type ? typed(param.type, value) : value);
    });
    const { outline: { name: file, others } } = scene;
    const body = written(others!.read(file).split('\n'), scene.body);
    const inside = opened(filled(body.lines, named), body.first, scene.outline, [...within, id]);
    out[end.line - 1].plays.push({ line: first + token.line - 1, scene: { name: scene.name, ...(file !== others!.played && { file }), who: whoIn(inside), lines: inside } });
  });
  return out;
}

/** The values between the brackets, and the bracket that closes them. */
function given(tokens: Token[], from: number): { values: { name?: string; tokens: Token[] }[]; end?: Token } {
  const values: { name?: string; tokens: Token[] }[] = [];
  let value: Token[] = [];
  const next = () => {
    if (!value.length) return;
    const named = value[0].kind === 'name' && punct(value[1], ':');
    values.push(named ? { name: value[0].text, tokens: value.slice(2) } : { tokens: value });
    value = [];
  };
  for (let k = from, depth = 0; k < tokens.length; k++) {
    const token = tokens[k];
    if (depth === 0 && punct(token, ')')) { next(); return { values, end: token }; }
    if (['(', '[', '{'].some((open) => punct(token, open))) depth++;
    if ([')', ']', '}'].some((close) => punct(token, close))) depth--;
    if (depth === 0 && punct(token, ',')) next();
    else value.push(token);
  }
  return { values };
}

const typed = (type: string, value: Token[]): Token[] => {
  const put = (kind: Token['kind'], text: string): Token => ({ ...value[0], kind, text, hidden: true });
  return [put('name', type), put('punct', '('), ...value, put('punct', ')')];
};

/** What stands between the brackets of a scene, as far to the left as it goes. */
function written(source: string[], body: Token[]): { lines: string[]; first: number } {
  const open = body[0], close = body.at(-1)!;
  const lines = source.slice(open.line - 1, close.line);
  lines[lines.length - 1] = lines.at(-1)!.slice(0, close.column - 1);
  lines[0] = ' '.repeat(open.column) + lines[0].slice(open.column);
  let first = open.line;
  while (lines.length && !lines[0].trim()) { lines.shift(); first++; }
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => line.search(/\S/)));
  return { lines: lines.map((line) => line.slice(indent).trimEnd()), first };
}

/** The lines with a value in the place of each name, which leaves the rest of a line as it is. */
function filled(lines: string[], values: Map<string, Token[]>): string[] {
  const out = [...lines];
  const tokens = lex(lines.join('\n')).filter((token) => token.kind !== 'comment');
  for (let k = tokens.length - 1; k >= 0; k--) {
    const value = valueAt(tokens, k, values);
    if (!value) continue;
    const { line, column, text } = tokens[k];
    const before = out[line - 1];
    out[line - 1] = before.slice(0, column - 1) + asWritten(value.filter((token) => !token.hidden)) + before.slice(column - 1 + text.length);
  }
  return out;
}

/** Tokens as text, with the spaces they had, on one line. */
const asWritten = (tokens: Token[]): string => tokens.map((token, k) => {
  const before = tokens[k - 1] as Token | undefined;
  return before && (before.line !== token.line || before.column + before.text.length !== token.column) && !punct(before, '(') && !punct(token, ')') ? ` ${token.text}` : token.text;
}).join('');

/** Who takes part: `Checkout -> HoldItems(…) -> Warehouse`, also in the scenes it plays. */
function whoIn(lines: SceneLine[]): string[] {
  const own = lines.map(({ text }) => text.replace(/\/\/.*|"(?:[^"\\]|\\.)*"/g, '')).join('\n');
  const said = [...own.matchAll(/(\w+)\s*->\s*\w+\s*\(|->\s*(\w+(?:\s*,\s*\w+)*)[ \t;]*$/gm)].flatMap((m) => (m[1] ?? m[2]).split(/\s*,\s*/));
  return [...new Set([...said, ...lines.flatMap(({ plays }) => plays.flatMap(({ scene }) => scene.who))])];
}
