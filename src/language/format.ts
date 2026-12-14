// Pretty-printer for .pulse model, layout and scenario files.
//
// Self-contained apart from the shared lexer, so the VS Code extension can bundle it. It only changes
// whitespace: the token sequence, comments included, is preserved.
//
// Layout rules:
// - Blocks written on one line (`device Rack { … }`) stay on one line while they fit; blocks written
//   across lines stay expanded. Blank lines between items are kept (at most one).
// - `key: a, b, c;` lists wrap like prose, continuation lines indented.
// - Expressions break at `=>` / `or` / `and` (leading operator), after `forall … :`, after `let … in`,
//   and inside brackets.
// - Rules (`Module: trigger => decision`) keep a line break before `=>` when the source has one;
//   otherwise they break there only when too long. A long `on Message(…) when condition` breaks
//   before `when`.

import { lex, type Token as Tok } from './lexer.ts';

export const formatWidth = 100;

export class PulseFormatError extends Error {
  line: number;
  column: number;

  constructor(message: string, line: number, column: number) {
    super(`${line}:${column}: ${message}`);
    this.name = 'PulseFormatError';
    this.line = line;
    this.column = column;
  }
}

export function formatPulse(source: string, width = formatWidth): string {
  let tokens: Tok[];
  try {
    tokens = lex(source);
  } catch (error) {
    const at = (error as { at?: { line: number; column: number } }).at ?? { line: 1, column: 1 };
    throw new PulseFormatError((error as Error).message.replace(/^.*?:\d+:\d+: /, ''), at.line, at.column);
  }
  const items = new Structure(tokens).file();
  return render(itemsDoc(items, hardline), width).trimEnd() + '\n';
}

/** Non-whitespace token texts, for checking that formatting preserved the program. */
export function pulseTokens(source: string): string[] {
  return lex(source).map((token) => token.text);
}

const isPunct = (token: Tok | Part | undefined, text: string): boolean =>
  token !== undefined && 'text' in token && token.kind === 'punct' && token.text === text;
const isName = (token: Tok | Part | undefined, text?: string): boolean =>
  token !== undefined && 'text' in token && token.kind === 'name' && (text === undefined || token.text === text);

const opens: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const keywords = new Set([
  'and', 'or', 'not', 'in', 'is', 'of', 'where', 'at', 'to', 'over', 'along', 'when', 'on', 'after', 'send',
  'move', 'wait', 'forall', 'exists', 'let', 'if', 'then', 'else', 'within', 'holds', 'from', 'every', 'seed', 'time', 'prefix', 'by', 'guard', 'located', 'carries', 'outline', 'mirrors', 'emit', 'signal',
]);

// ---------------------------------------------------------------- structure

type Item =
  | { kind: 'comment'; token: Tok; blank: boolean }
  | { kind: 'statement'; parts: Part[]; blank: boolean; trailing?: Tok };

type Part = Tok | Block;

interface Block {
  kind: 'block';
  /** The source had a line break right after `{`. */
  multiline: boolean;
  items?: Item[];
  /** A formula block: one expression. */
  expr?: Tok[];
}

class Structure {
  private i = 0;
  private readonly tokens: Tok[];

  constructor(tokens: Tok[]) {
    this.tokens = tokens;
  }

  file(): Item[] {
    const items = this.items();
    if (this.i < this.tokens.length) this.fail('unmatched "}"', this.tokens[this.i]);
    return items;
  }

  private fail(message: string, token: Tok | undefined): never {
    const at = token ?? this.tokens[this.tokens.length - 1];
    throw new PulseFormatError(message, at?.line ?? 1, at?.column ?? 1);
  }

  private items(): Item[] {
    const items: Item[] = [];
    while (this.i < this.tokens.length && !isPunct(this.tokens[this.i], '}')) {
      const token = this.tokens[this.i];
      if (token.kind === 'comment') {
        const previous = items[items.length - 1];
        if (token.newlines === 0 && previous?.kind === 'statement' && !previous.trailing) previous.trailing = token;
        else items.push({ kind: 'comment', token, blank: token.newlines >= 2 });
        this.i++;
        continue;
      }
      items.push({ kind: 'statement', blank: token.newlines >= 2, parts: this.statement() });
    }
    return items;
  }

  /** Tokens up to a top-level `;`, or up to a top-level `{…}` block (and a `;` right after it). */
  private statement(): Part[] {
    if (this.atFlow()) return this.flow();
    const parts: Part[] = [];
    const stack: string[] = [];
    while (this.i < this.tokens.length) {
      const token = this.tokens[this.i];
      if (token.kind === 'comment') this.fail('comments inside a statement are not supported by the formatter', token);
      if (!stack.length && isPunct(token, '}')) break;
      if (!stack.length && isPunct(token, '{')) {
        parts.push(this.block(isName(parts[parts.length - 1], 'formula')));
        if (isPunct(this.tokens[this.i], ';')) parts.push(this.tokens[this.i++]);
        break;
      }
      parts.push(token);
      this.i++;
      if (token.kind === 'punct' && token.text in opens) stack.push(opens[token.text]);
      else if (token.kind === 'punct' && token.text === stack[stack.length - 1]) stack.pop();
      else if (!stack.length && isPunct(token, ';')) break;
    }
    return parts;
  }

  /** `A -> Message(…) -> B, C`: not a lifecycle transition (`A -> B by …`) or a map edge. */
  private atFlow(): boolean {
    const [a, arrow, b, next] = this.tokens.slice(this.i, this.i + 4);
    return isName(a) && isPunct(arrow, '->') && isName(b) && ['(', '->'].some((text) => isPunct(next, text));
  }

  /** A flow has no `;`: it ends with its list of receivers. */
  private flow(): Part[] {
    const parts: Part[] = [];
    const take = () => {
      const token = this.tokens[this.i++];
      if (!token || token.kind === 'comment') this.fail('expected "-> receiver"', token);
      parts.push(token);
      return token;
    };
    take();
    take();
    while (!isPunct(take(), '->'));
    take();
    while (isPunct(this.tokens[this.i], ',')) { take(); take(); }
    if (isPunct(this.tokens[this.i], ';')) take();
    return parts;
  }

  private block(expression: boolean): Block {
    const open = this.tokens[this.i++];
    const first = this.tokens[this.i];
    const multiline = first !== undefined && first.newlines > 0 && !isPunct(first, '}');
    let result: Block;
    if (expression) {
      const start = this.i;
      let depth = 0;
      while (this.i < this.tokens.length && !(depth === 0 && isPunct(this.tokens[this.i], '}'))) {
        const token = this.tokens[this.i];
        if (token.kind === 'comment') this.fail('comments inside a formula are not supported by the formatter', token);
        if (token.kind === 'punct' && token.text in opens) depth++;
        if (token.kind === 'punct' && Object.values(opens).includes(token.text)) depth--;
        this.i++;
      }
      result = { kind: 'block', multiline, expr: this.tokens.slice(start, this.i) };
    } else {
      result = { kind: 'block', multiline, items: this.items() };
    }
    if (!isPunct(this.tokens[this.i], '}')) this.fail('unclosed "{"', open);
    this.i++;
    return result;
  }
}

// ---------------------------------------------------------------- layout

type Doc =
  | string
  | Doc[]
  | { t: 'line'; soft: boolean; hard: boolean }
  | { t: 'indent'; doc: Doc }
  | { t: 'group'; doc: Doc; broken: boolean }
  | { t: 'fill'; parts: Doc[] };

const line: Doc = { t: 'line', soft: false, hard: false };
const softline: Doc = { t: 'line', soft: true, hard: false };
const hardline: Doc = { t: 'line', soft: false, hard: true };
const indent = (doc: Doc): Doc => ({ t: 'indent', doc });
const group = (doc: Doc): Doc => ({ t: 'group', doc, broken: false });
const join = (separator: Doc, docs: Doc[]): Doc[] => docs.flatMap((doc, k) => (k ? [separator, doc] : [doc]));

function itemsDoc(items: Item[], separator: Doc): Doc {
  return items.map((item, k) => {
    const doc: Doc = item.kind === 'comment'
      ? item.token.text
      : [statementDoc(item.parts), item.trailing ? ` ${item.trailing.text}` : ''];
    if (k === 0) return doc;
    return item.blank && separator === hardline ? [hardline, hardline, doc] : [separator, doc];
  });
}

function blockDoc(block: Block): Doc {
  if (block.expr) {
    const body = expression(block.expr);
    return block.multiline
      ? ['{', indent([hardline, body]), hardline, '}']
      : group(['{', indent([line, body]), line, '}']);
  }
  const items = block.items ?? [];
  if (!items.length) return '{}';
  const expanded = block.multiline || items.some((item) => item.kind === 'comment' || item.trailing);
  return expanded
    ? ['{', indent([hardline, itemsDoc(items, hardline)]), hardline, '}']
    : group(['{', indent([line, itemsDoc(items, line)]), line, '}']);
}

function statementDoc(parts: Part[]): Doc {
  const blockIndex = parts.findIndex((part) => part.kind === 'block');
  if (blockIndex >= 0) {
    const head = parts.slice(0, blockIndex) as Tok[];
    const tail = parts.slice(blockIndex + 1) as Tok[];
    return [rule(head, true), head.length ? ' ' : '', blockDoc(parts[blockIndex] as Block), inline(tail)];
  }
  const tokens = parts as Tok[];
  if (isName(tokens[0], 'node') && isPunct(tokens[2], ':')) return nodeDoc(tokens);
  const colon = isPunct(tokens[1], ':') ? 1 : isName(tokens[1]) && isPunct(tokens[2], ':') ? 2 : -1;
  if (colon > 0 && topLevel(tokens, (t) => isPunct(t, '=>')) < 0 && !keywords.has(tokens[0].text)) return entryDoc(tokens, colon);
  return rule(tokens, false);
}

/** `head => body`: a rule arrow at top level breaks before `=>` (kept when the source broke there). */
function rule(tokens: Tok[], beforeBlock: boolean): Doc {
  const arrow = topLevel(tokens, (t) => isPunct(t, '=>'));
  if (arrow < 0) return transition(tokens);
  const head = triggerHead(tokens.slice(0, arrow));
  if (beforeBlock && arrow === tokens.length - 1) return [head, ' =>'];
  const brk = tokens[arrow].newlines > 0 ? hardline : line;
  return group([head, indent([brk, '=> ', expression(tokens.slice(arrow + 1))])]);
}

/** `on Message(…) when condition`: too long, it breaks before `when` (and then in the condition). */
function triggerHead(tokens: Tok[]): Doc {
  const on = topLevel(tokens, (t) => isName(t, 'on'));
  const when = on < 0 ? -1 : topLevel(tokens.slice(on + 1), (t) => isName(t, 'when'));
  if (when < 0) return expression(tokens);
  const split = on + 1 + when;
  return group([inline(tokens.slice(0, split)), indent([line, 'when ', expression(tokens.slice(split + 1))])]);
}

/** A map node: `node name: members` and, when too long, its outline on the next line. */
function nodeDoc(tokens: Tok[]): Doc {
  const outline = tokens.findIndex((t) => isName(t, 'outline'));
  if (outline < 0) return inline(tokens);
  return group([inline(tokens.slice(0, outline)), indent([line, inline(tokens.slice(outline))])]);
}

/** A lifecycle transition breaks before its `when` condition and before its `guard`. */
function transition(tokens: Tok[]): Doc {
  if (!isPunct(tokens[1], '->')) return expression(tokens);
  const splits = tokens.map((t, k) => (k > 0 && (isName(t, 'when') || isName(t, 'guard')) ? k : -1)).filter((k) => k > 0);
  if (!splits.length) return expression(tokens);
  const pieces = [tokens.slice(0, splits[0]), ...splits.map((k, n) => tokens.slice(k, splits[n + 1]))];
  return group([inline(pieces[0]), ...pieces.slice(1).map((piece) => indent([line, inline([piece[0]]), ' ', expression(piece.slice(1))]))]);
}

function entryDoc(tokens: Tok[], colon: number): Doc {
  const semicolon = isPunct(tokens[tokens.length - 1], ';');
  const values = splitTop(tokens.slice(colon + 1, semicolon ? -1 : undefined), ',');
  const end = semicolon ? ';' : '';
  if (!values.length) return [inline(tokens.slice(0, colon)), ':', end];
  const contents = values.map((value, k): Doc => [inline(value), k < values.length - 1 ? ',' : end]);
  return [inline(tokens.slice(0, colon)), ': ', indent({ t: 'fill', parts: join(line, contents) })];
}

function topLevel(tokens: Tok[], predicate: (token: Tok) => boolean): number {
  let depth = 0;
  for (let k = 0; k < tokens.length; k++) {
    if (depth === 0 && predicate(tokens[k])) return k;
    if (tokens[k].kind === 'punct' && tokens[k].text in opens) depth++;
    if (tokens[k].kind === 'punct' && Object.values(opens).includes(tokens[k].text)) depth--;
  }
  return -1;
}

/** Split at top-level (outside brackets) occurrences of a token. */
function splitTop(tokens: Tok[], separator: string): Tok[][] {
  const pieces: Tok[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'punct' && token.text in opens) depth++;
    if (token.kind === 'punct' && Object.values(opens).includes(token.text)) depth--;
    if (depth === 0 && token.text === separator && (token.kind === 'punct' || token.kind === 'name')) pieces.push([]);
    else pieces[pieces.length - 1].push(token);
  }
  return pieces[0].length || pieces.length > 1 ? pieces : [];
}

/**
 * Expression layout without a grammar: quantifier headers, `let … in`, then the loosest of
 * `=>` / `or` / `and` at top level, then bracket groups.
 */
function expression(tokens: Tok[]): Doc {
  if (!tokens.length) return '';
  const semicolon = isPunct(tokens[tokens.length - 1], ';');
  if (semicolon) return [expression(tokens.slice(0, -1)), ';'];
  // `forall x in S: …`, and the `x in S: …` of a `map(…)`.
  if (isName(tokens[0], 'forall') || isName(tokens[0], 'exists') || (isName(tokens[0]) && isName(tokens[1], 'in'))) {
    const colon = topLevel(tokens, (t) => isPunct(t, ':'));
    if (colon > 0 && colon < tokens.length - 1) {
      return group([inline(tokens.slice(0, colon + 1)), indent([line, expression(tokens.slice(colon + 1))])]);
    }
  }
  if (isName(tokens[0], 'let')) {
    const body = topLevel(tokens, (t) => isName(t, 'in'));
    if (body > 0) return group([expression(tokens.slice(0, body)), ' in', line, expression(tokens.slice(body + 1))]);
  }
  for (const op of ['=>', 'or', 'and']) {
    const pieces = operands(tokens, op);
    if (pieces.length > 1 && pieces.every((piece) => piece.length)) {
      const item = (piece: Tok[]) => indent(expression(piece));
      return group(pieces.map((piece, k) => (k ? [line, `${op} `, item(piece)] : expression(piece))));
    }
  }
  return inline(tokens);
}

/**
 * Operands of a top-level operator. A quantifier or `let` operand reaches to the end of the
 * expression (`forall x in S: a and b` is one operand), so later separators stay inside it.
 */
function operands(tokens: Tok[], op: string): Tok[][] {
  const pieces: Tok[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    const current = pieces[pieces.length - 1];
    const binder = isName(current[0], 'forall') || isName(current[0], 'exists') || isName(current[0], 'let');
    if (token.kind === 'punct' && token.text in opens) depth++;
    if (token.kind === 'punct' && Object.values(opens).includes(token.text)) depth--;
    if (depth === 0 && !binder && token.text === op && (token.kind === 'punct' || token.kind === 'name')) pieces.push([]);
    else current.push(token);
  }
  return pieces;
}

function needsSpace(previous: Tok, next: Tok): boolean {
  const p = previous.kind === 'punct' ? previous.text : '';
  const n = next.kind === 'punct' ? next.text : '';
  if ([',', ';', ':', ')', ']', '.', '?'].includes(n)) return false;
  if (['(', '[', '.', '$'].includes(p)) return false;
  if ((n === '(' || n === '[') && !keywords.has(previous.text)
    && (previous.kind === 'name' || p === ')' || p === ']')) return false;
  if (previous.kind === 'number' && ['ms', 's', 'min', 'h', 'd'].some((unit) => isName(next, unit))) return false;
  return true;
}

/** Tokens on one logical line; bracketed lists may break. */
function inline(tokens: Tok[]): Doc {
  const docs: Doc[] = [];
  let previous: Tok | undefined;
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k];
    if (previous && needsSpace(previous, token)) docs.push(' ');
    if (token.kind === 'punct' && token.text in opens) {
      const closeText = opens[token.text];
      let depth = 0;
      let close = k;
      for (; close < tokens.length; close++) {
        const t = tokens[close];
        if (t.kind === 'punct' && t.text in opens) depth++;
        if (t.kind === 'punct' && Object.values(opens).includes(t.text) && --depth === 0) break;
      }
      const inner = tokens.slice(k + 1, close);
      const separator = token.text === '{' ? ';' : ',';
      const pieces = splitTop(inner, separator).filter((piece) => piece.length);
      const trailing = token.text === '{' && isPunct(inner[inner.length - 1], ';');
      if (!pieces.length) docs.push(token.text + closeText);
      else if (token.text === '{') {
        docs.push(group(['{', indent([line, join([';', line], pieces.map(expression)), trailing ? ';' : '']), line, '}']));
      } else if (token.text === '[' && pieces.every((piece) => piece.length === 1)) {
        // A list of plain words fills its lines.
        const words = pieces.map((piece, n): Doc => [inline(piece), n < pieces.length - 1 ? separator : '']);
        docs.push(group(['[', indent([softline, { t: 'fill', parts: join(line, words) }]), softline, ']']));
      } else {
        docs.push(group([token.text, indent([softline, join([separator, line], pieces.map(expression))]), softline, closeText]));
      }
      previous = tokens[close] ?? token;
      k = close;
      continue;
    }
    docs.push(token.text);
    previous = token;
  }
  return docs;
}

type Mode = 'flat' | 'break';
type Command = [indentation: number, mode: Mode, doc: Doc];

function propagateBreaks(doc: Doc): boolean {
  if (typeof doc === 'string') return false;
  if (Array.isArray(doc)) return doc.map(propagateBreaks).some(Boolean);
  switch (doc.t) {
    case 'line': return doc.hard;
    case 'indent': return propagateBreaks(doc.doc);
    case 'fill': return doc.parts.map(propagateBreaks).some(Boolean);
    case 'group': {
      const hard = propagateBreaks(doc.doc);
      if (hard) doc.broken = true;
      return hard;
    }
  }
}

function fits(next: Command, rest: Command[], width: number): boolean {
  const stack: Command[] = [next];
  let restIndex = rest.length;
  while (width >= 0) {
    if (!stack.length) {
      if (restIndex === 0) return true;
      stack.push(rest[--restIndex]);
      continue;
    }
    const [ind, mode, doc] = stack.pop()!;
    if (typeof doc === 'string') width -= doc.length;
    else if (Array.isArray(doc)) for (let k = doc.length - 1; k >= 0; k--) stack.push([ind, mode, doc[k]]);
    else if (doc.t === 'indent') stack.push([ind + 2, mode, doc.doc]);
    else if (doc.t === 'group') stack.push([ind, doc.broken ? 'break' : mode, doc.doc]);
    else if (doc.t === 'fill') for (let k = doc.parts.length - 1; k >= 0; k--) stack.push([ind, mode, doc.parts[k]]);
    else if (mode === 'break' || doc.hard) return true;
    else if (!doc.soft) width -= 1;
  }
  return false;
}

function render(doc: Doc, width: number): string {
  propagateBreaks(doc);
  const out: string[] = [];
  let pos = 0;
  const commands: Command[] = [[0, 'break', doc]];
  while (commands.length) {
    const [ind, mode, d] = commands.pop()!;
    if (typeof d === 'string') {
      out.push(d);
      pos += d.length;
      continue;
    }
    if (Array.isArray(d)) {
      for (let k = d.length - 1; k >= 0; k--) commands.push([ind, mode, d[k]]);
      continue;
    }
    switch (d.t) {
      case 'indent':
        commands.push([ind + 2, mode, d.doc]);
        break;
      case 'group': {
        const flat: Command = [ind, 'flat', d.doc];
        if (mode === 'flat' && !d.broken) commands.push(flat);
        else commands.push(!d.broken && fits(flat, commands, width - pos) ? flat : [ind, 'break', d.doc]);
        break;
      }
      case 'line':
        if (mode === 'flat' && !d.hard) {
          if (!d.soft) { out.push(' '); pos += 1; }
          break;
        }
        while (out.length && / +$/.test(out[out.length - 1])) {
          out[out.length - 1] = out[out.length - 1].replace(/ +$/, '');
          if (out[out.length - 1]) break;
          out.pop();
        }
        out.push('\n' + ' '.repeat(ind));
        pos = ind;
        break;
      case 'fill': {
        const [content, separator] = d.parts;
        if (content === undefined) break;
        const contentFlat: Command = [ind, 'flat', content];
        const contentBreak: Command = [ind, 'break', content];
        const contentFits = fits(contentFlat, [], width - pos);
        if (separator === undefined) {
          commands.push(contentFits ? contentFlat : contentBreak);
          break;
        }
        const rest: Command = [ind, mode, { t: 'fill', parts: d.parts.slice(2) }];
        const pairFits = d.parts.length > 2 && fits([ind, 'flat', [content, separator, d.parts[2]]], [], width - pos);
        if (pairFits) commands.push(rest, [ind, 'flat', separator], contentFlat);
        else if (contentFits) commands.push(rest, [ind, 'break', separator], contentFlat);
        else commands.push(rest, [ind, 'break', separator], contentBreak);
        break;
      }
    }
  }
  return out.join('');
}
