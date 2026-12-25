// Pretty-printer for .pulse model, layout and scenario files.
//
// Self-contained apart from the shared lexer, so the VS Code extension can bundle it. It only changes
// whitespace: the token sequence, comments included, is preserved.
//
// Layout rules:
// - Blocks written on one line (`device Rack { … }`) stay on one line while they fit; blocks written
//   across lines stay expanded. Blank lines between items are kept (at most one).
// - `key: a, b, c;` lists wrap like prose, continuation lines indented.
// - Expressions break at the loosest operator first (`=>`, `or`, `and`, comparisons, `+ -`, `* /`; the
//   operator leads the line), after `forall … :`, after `let … in` and before `else`. They break inside
//   brackets only when a piece does not fit on a line of its own.
// - `name: Type = value`, `target = value` and `let name = value` break after `=` when too long, and keep
//   a line break there when the source has one. A `[…]` or `{…}` literal stays on the line of the `=`, and
//   so does a single call `sum(…)` that would not fit on the next line either.
// - A Dict of Dicts longer than 60 characters has a line for each key.
// - Comments inside a `formula { … }` stay with the token they precede, or follow on its line.
// - Rules (`Module: trigger => decision`) keep a line break before `=>` when the source has one;
//   otherwise they break there only when too long. A long `on Message(…) when condition` breaks
//   before `when`.

import { isSign, lex, type Token } from './lexer.ts';

interface Tok extends Token {
  /** Comments inside a formula: on the lines before this token, and after it on its line. */
  lead?: string[];
  trail?: string;
}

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
  const items = new Structure(containers(tokens)).file();
  return render(itemsDoc(items, hardline), width).trimEnd() + '\n';
}

/** `List<EUR / MWh?>`, `Dict<Part, Location>`: one piece, so that its brackets are not read as `<` and `>`. */
function containers(tokens: Tok[]): Tok[] {
  const out: Tok[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k];
    if (!(token.kind === 'name' && ['List', 'Dict', 'Range'].includes(token.text) && isPunct(tokens[k + 1], '<'))) { out.push(token); continue; }
    let text = token.text;
    let depth = 0;
    for (k++; k < tokens.length; k++) {
      const t = tokens[k];
      if (t.kind === 'comment') break;
      const tight = ['<', '>', ',', '?'].includes(t.text) || /[< ]$/.test(text);
      text += `${tight ? '' : ' '}${t.text}${t.text === ',' ? ' ' : ''}`;
      if (isPunct(t, '<')) depth++;
      if (isPunct(t, '>') && --depth === 0) break;
    }
    out.push({ ...token, text });
  }
  return out;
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
  'and', 'or', 'not', 'in', 'is', 'of', 'where', 'at', 'to', 'over', 'along', 'on', 'after',
  'move', 'wait', 'forall', 'exists', 'let', 'if', 'then', 'else', 'holds', 'from', 'every', 'for', 'by', 'located', 'carries', 'outline', 'size', 'element', 'fault', 'attach', 'detach', 'into', 'replica', 'until', 'loop',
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
  /** A formula block: one expression, and the comments on the lines after it. */
  expr?: Tok[];
  tail?: string[];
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
    if (this.atFlow() || this.atPlay()) return this.flow();
    const parts: Part[] = [];
    const stack: string[] = [];
    while (this.i < this.tokens.length) {
      const token = this.tokens[this.i];
      if (token.kind === 'comment') this.fail('comments inside a statement are not supported by the formatter', token);
      if (!stack.length && isPunct(token, '}')) break;
      // `power: {14:00: 1} + self.power;`: a value that goes on after it.
      if (!stack.length && isPunct(token, '{') && !this.goesOn() && !this.isDict(parts.at(-1))) {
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

  /** `power: {14:00: -1, 14:15: 2};`: a dict is a value, written in one piece. `{ a: 1; b: 2; }` is a record. */
  private isDict(before: Part | undefined): boolean {
    if (!before || before.kind === 'block' || !(isPunct(before, ':') || isPunct(before, '='))) return false;
    const inner = this.tokens.slice(this.i + 1, closing(this.tokens, this.i));
    if (!inner.length || inner.some((token) => token.kind === 'comment')) return false;
    return inner[0].kind !== 'name' || !isPunct(inner[1], ':') || (topLevel(inner, (t) => isPunct(t, ',')) > 0 && topLevel(inner, (t) => isPunct(t, ';')) < 0);
  }

  /** Does the formula go on after the `{ … }` that starts here? */
  private goesOn(): boolean {
    const next = this.tokens[closing(this.tokens, this.i) + 1];
    return next?.kind === 'punct' && ['+', '-', '==', '!='].includes(next.text);
  }

  /** `A -> Message(…) -> B, C`: not a status transition (`A -> B on …`) or a map edge. */
  private atFlow(): boolean {
    const [a, arrow, b, next] = this.tokens.slice(this.i, this.i + 4);
    if (isName(a) && isName(arrow, 'does') && isName(b)) return true; // `Olaf does takeAway(R2S1)`, `Arm1 does Picking`
    const after = this.partyEnd(this.i);
    if (after === undefined || !isPunct(this.tokens[after], '->')) return false;
    const end = this.partyEnd(after + 1);
    return end !== undefined && ['(', '->'].some((text) => isPunct(this.tokens[end], text));
  }

  /** Where a sender or receiver that starts at `k` ends: a name, a path (`s.battery`), one of a module for each (`Monitor[s]`). */
  private partyEnd(k: number): number | undefined {
    if (!isName(this.tokens[k])) return undefined;
    k++;
    for (;;) {
      if (isPunct(this.tokens[k], '.') && isName(this.tokens[k + 1])) k += 2;
      else if (isPunct(this.tokens[k], '[')) {
        for (let depth = 0; k < this.tokens.length; k++) {
          if (this.tokens[k].kind === 'comment') return undefined;
          if (isPunct(this.tokens[k], '[')) depth++;
          if (isPunct(this.tokens[k], ']') && --depth === 0) break;
        }
        if (k >= this.tokens.length) return undefined;
        k++;
      } else return k;
    }
  }

  /** `play PrepareOrder(…)`: a line of its own, like a message. */
  private atPlay(): boolean {
    const [play, name, next] = this.tokens.slice(this.i, this.i + 3);
    return isName(play, 'play') && isName(name) && isPunct(next, '(');
  }

  /** A flow has no `;`: it ends with its list of receivers, or, done unasked, with its values. So does a scene that is played. */
  private flow(): Part[] {
    const played = this.atPlay();
    const parts: Part[] = [];
    const take = () => {
      const token = this.tokens[this.i++];
      if (!token || token.kind === 'comment') this.fail('expected "-> receiver"', token);
      parts.push(token);
      return token;
    };
    const party = () => {
      const end = this.partyEnd(this.i);
      if (end === undefined) take();
      else while (this.i < end) take();
    };
    if (played || isName(this.tokens[this.i + 1], 'does')) {
      take();
      take();
      if (!played) take();
    } else {
      party();
      take();
      party();
    }
    if (isPunct(this.tokens[this.i], '(')) for (let depth = 0; ;) {
      const token = take();
      if (isPunct(token, '(')) depth++;
      if (isPunct(token, ')') && --depth === 0) break;
    }
    if (isPunct(this.tokens[this.i], '->')) { take(); party(); }
    while (isPunct(this.tokens[this.i], ',')) { take(); party(); }
    if (isPunct(this.tokens[this.i], ';')) take();
    return parts;
  }

  private block(expression: boolean): Block {
    const open = this.tokens[this.i++];
    const first = this.tokens[this.i];
    const multiline = first !== undefined && first.newlines > 0 && !isPunct(first, '}');
    let result: Block;
    if (expression) {
      const expr: Tok[] = [];
      let comments: string[] = [];
      let depth = 0;
      while (this.i < this.tokens.length && !(depth === 0 && isPunct(this.tokens[this.i], '}'))) {
        const token = this.tokens[this.i++];
        if (token.kind === 'comment') {
          if (token.newlines === 0 && expr.length && !comments.length) expr[expr.length - 1].trail = token.text;
          else comments.push(token.text);
          continue;
        }
        if (token.kind === 'punct' && token.text in opens) depth++;
        if (token.kind === 'punct' && Object.values(opens).includes(token.text)) depth--;
        expr.push(comments.length ? { ...token, lead: comments } : { ...token });
        comments = [];
      }
      result = { kind: 'block', multiline, expr, tail: comments };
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
  | { t: 'fill'; parts: Doc[] }
  /** After `=`: on the next line when it fits there whole, otherwise it starts on this line and breaks inside. */
  | { t: 'hug'; doc: Doc; broken: boolean }
  /** A comment on a line of its own (`lead`), or at the end of the line (`trail`). */
  | { t: 'lead'; text: string }
  | { t: 'trail'; text: string };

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
    // `} else {`: the steps of an `if` go on after the block they follow.
    const before = items[k - 1];
    if (item.kind === 'statement' && isName(item.parts[0] as Tok, 'else') && before.kind === 'statement' && before.parts.at(-1)?.kind === 'block' && !before.trailing) return [' ', doc];
    return item.blank && separator === hardline ? [hardline, hardline, doc] : [separator, doc];
  });
}

function blockDoc(block: Block): Doc {
  if (block.expr) {
    const tail = block.tail ?? [];
    const body = [expression(block.expr), ...tail.map((text, k): Doc => (k || block.expr!.length ? [hardline, text] : text))];
    return block.multiline || tail.length || block.expr.some(hasComment)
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
  if (colon > 0 && topLevel(tokens, (t) => isName(t, 'do')) < 0 && !keywords.has(tokens[0].text)) return entryDoc(tokens, colon);
  return rule(tokens, false);
}

/** `when head do body`: breaks before `do` (kept when the source broke there). */
function rule(tokens: Tok[], beforeBlock: boolean): Doc {
  const arrow = isName(tokens[0], 'when') ? topLevel(tokens, (t) => isName(t, 'do')) : -1;
  if (arrow < 0) return expression(tokens);
  const head = expression(tokens.slice(0, arrow));
  if (beforeBlock && arrow === tokens.length - 1) return [head, ' do'];
  const brk = tokens[arrow].newlines > 0 ? hardline : line;
  return group([head, indent([brk, 'do ', expression(tokens.slice(arrow + 1))])]);
}

/** A map node: `node name: members` and, when too long, its outline on the next line. */
function nodeDoc(tokens: Tok[]): Doc {
  const outline = tokens.findIndex((t) => isName(t, 'outline'));
  if (outline < 0) return inline(tokens);
  return group([inline(tokens.slice(0, outline)), indent([line, inline(tokens.slice(outline))])]);
}

function entryDoc(tokens: Tok[], colon: number): Doc {
  const semicolon = isPunct(tokens[tokens.length - 1], ';');
  if (topLevel(tokens, (t) => isPunct(t, '=')) > colon) return expression(tokens);
  const values = splitTop(tokens.slice(colon + 1, semicolon ? -1 : undefined), ',').pieces;
  const end = semicolon ? ';' : '';
  if (!values.length) return [inline(tokens.slice(0, colon)), ':', end];
  if (values.length === 1 && isBraced(values[0])) return [inline(tokens.slice(0, colon)), ': ', inline(values[0]), end];
  // A choice or a call breaks from where the entry starts.
  if (values.length === 1 && (isName(values[0][0], 'if') || isCall(values[0]))) {
    const value = expression(values[0]);
    return [inline(tokens.slice(0, colon)), ': ', isCall(values[0]) ? value : indent(value), end];
  }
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

/** Split at top-level (outside brackets) occurrences of a separator. A separator at the end adds no piece. */
function splitTop(tokens: Tok[], separator: string): { pieces: Tok[][]; separators: Tok[] } {
  const pieces: Tok[][] = [[]];
  const separators: Tok[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'punct' && token.text in opens) depth++;
    if (token.kind === 'punct' && Object.values(opens).includes(token.text)) depth--;
    if (depth === 0 && isPunct(token, separator)) {
      separators.push(token);
      pieces.push([]);
    } else pieces[pieces.length - 1].push(token);
  }
  if (!pieces[pieces.length - 1].length) pieces.pop();
  return { pieces, separators };
}

const hasComment = (token: Tok): boolean => Boolean(token.lead || token.trail);

/** A token with its comments. */
function printed(token: Tok): Doc {
  if (!hasComment(token)) return token.text;
  return [...(token.lead ?? []).map((text): Doc => ({ t: 'lead', text })), token.text, token.trail ? { t: 'trail', text: token.trail } : ''];
}

/** Lays out tokens with the comments around them left outside, so that these do not break the groups inside. */
function around(tokens: Tok[], layout: (tokens: Tok[]) => Doc): Doc {
  const lead = tokens[0]?.lead;
  const trail = tokens[tokens.length - 1]?.trail;
  if (!lead && !trail) return layout(tokens);
  const bare = [...tokens];
  bare[0] = { ...bare[0], lead: undefined };
  bare[bare.length - 1] = { ...bare[bare.length - 1], trail: undefined };
  return [(lead ?? []).map((text): Doc => ({ t: 'lead', text })), layout(bare), trail ? { t: 'trail', text: trail } : ''];
}

/** Binary operators, loosest first. */
const logic = [['or'], ['and']];
const arithmetic = [['==', '!=', '<', '<=', '>', '>=', '~='], ['..'], ['+', '-'], ['*', '/']];
/** `12:00..13:00`, but `a + 8min .. b`: the dots stand apart when something is worked out beside them. */
const apart = (tokens: Tok[]) => tokens.some((t, k) => t.kind === 'punct' && (['+', '*', '/'].includes(t.text) || (t.text === '-' && !isSign(t, tokens[k - 1]))));
/** Words that reach to the end of the expression: `forall x in S: a and b` is one operand. */
const binders = new Set(['forall', 'exists', 'let', 'if']);
/** Words that bind looser than comparisons and arithmetic, in steps (`move a to b over c + d`) and in `x in S`. */
const looser = new Set(['when', 'on', 'after', 'move', 'wait', 'emit', 'to', 'over', 'along', 'by', 'at', 'from', 'replica', 'every', 'where', 'in', 'is']);

/**
 * Expression layout without a full grammar: quantifier headers, `let … in`, `if … else`, `… = value`,
 * then the loosest operator at top level, then bracket groups.
 */
function expression(tokens: Tok[]): Doc {
  return tokens.length ? around(tokens, bareExpression) : '';
}

/** `q: Quarter in …`, also after `forall`. */
function isTyped(tokens: Tok[]): boolean {
  const at = isName(tokens[0], 'forall') || isName(tokens[0], 'exists') ? 1 : 0;
  return isName(tokens[at]) && isPunct(tokens[at + 1], ':') && isName(tokens[at + 2]) && (isName(tokens[at + 3], 'in') || (isPunct(tokens[at + 3], ',') && isName(tokens[at + 5], 'in')));
}

function bareExpression(tokens: Tok[]): Doc {
  if (isPunct(tokens[tokens.length - 1], ';')) return [expression(tokens.slice(0, -1)), ';'];
  // `forall x in S: …`, and the `x in S: …` of a `map(…)`.
  if (isName(tokens[0], 'forall') || isName(tokens[0], 'exists') || (isName(tokens[0]) && isName(tokens[1], 'in')) || isTyped(tokens)) {
    const typed = isTyped(tokens);
    let passed = !typed;
    // In `q: Quarter in evening: …` the first colon belongs to the name.
    const colon = topLevel(tokens, (t) => { if (isName(t, 'in')) passed = true; return passed && isPunct(t, ':'); });
    if (colon > 0 && colon < tokens.length - 1) {
      return group([inline(tokens.slice(0, colon + 1)), indent([line, expression(tokens.slice(colon + 1))])]);
    }
    // `exists x in S where c`, and the `x in S where c` of a `count(…)`.
    const where = topLevel(tokens, (t) => isName(t, 'where'));
    if (colon < 0 && where > 0) {
      return group([inline(tokens.slice(0, where)), indent([line, printed(tokens[where]), ' ', expression(tokens.slice(where + 1))])]);
    }
  }
  if (isName(tokens[0], 'let') && letBody(tokens) > 0) return letDoc(tokens);
  if (isName(tokens[0], 'if')) return ifDoc(tokens);
  const equals = topLevel(tokens, (t) => isPunct(t, '='));
  if (equals > 0) return assignment(tokens, equals);
  // `name: value`, in the brackets of a message or a record.
  if (isName(tokens[0]) && isPunct(tokens[1], ':') && tokens.length > 2) {
    const value = tokens.slice(2);
    return [inline(tokens.slice(0, 2)), ' ', isBraced(value) ? inline(value) : indent(expression(value))];
  }
  const binder = topLevel(tokens, (t) => t.kind === 'name' && binders.has(t.text));
  const unbound = binder < 0 ? tokens : tokens.slice(0, binder);
  const isStep = topLevel(unbound, (t) => isPunct(t, '->') || (t.kind === 'name' && looser.has(t.text))) >= 0;
  for (const ops of isStep ? logic : [...logic, ...arithmetic]) {
    const { pieces, operators } = operands(tokens, ops);
    if (ops[0] === '..' && pieces.length === 2) {
      // An open end (`[..i + 1]`, `[-60..]`) keeps the dots on the side that is there.
      const space = apart(tokens) && pieces.every((piece) => piece.length) ? ' ' : '';
      return [expression(pieces[0]), space, printed(operators[0]), space, expression(pieces[1])];
    }
    if (pieces.length > 1 && pieces.every((piece) => piece.length)) {
      return group(pieces.map((piece, k) => (k
        ? [line, printed(operators[k - 1]), ' ', indent(expression(piece))]
        : expression(piece))));
    }
  }
  return inline(tokens);
}

/** `head = value`, with the `from …`, `until …` or `replica of …` that can follow the value of a field. */
function assignment(tokens: Tok[], equals: number): Doc {
  const head = [inline(tokens.slice(0, equals)), ' ', printed(tokens[equals])];
  const rest = tokens.slice(equals + 1);
  if (!rest.length) return head;
  const suffix = topLevel(rest, (t) => isName(t, 'from') || isName(t, 'until') || isName(t, 'replica'));
  const value = suffix > 0 ? rest.slice(0, suffix) : rest;
  const body = suffix > 0 ? group([expression(value), line, inline(rest.slice(suffix))]) : expression(value);
  if (rest[0].newlines > 0) return group([head, indent([hardline, body])]);
  const isLiteral = (isPunct(value[0], '[') || isPunct(value[0], '{')) && closing(value, 0) === value.length - 1;
  if (isLiteral) return [head, ' ', body];
  return isCall(value) && suffix <= 0 ? [head, { t: 'hug', doc: body, broken: false }] : group([head, indent([line, body])]);
}

/** The `in` that ends the value of the `let` at the start; a quantifier or `let` in the value has its own. */
function letBody(tokens: Tok[]): number {
  let own = 0;
  return topLevel(tokens, (token) => {
    if (token !== tokens[0] && ['forall', 'exists', 'let'].some((word) => isName(token, word))) own++;
    return isName(token, 'in') && own-- === 0;
  });
}

/** `let a = … in let b = … in …`: each `let` on its own line when they do not all fit on one. */
function letDoc(tokens: Tok[]): Doc {
  const docs: Doc[] = [];
  let rest = tokens;
  while (isName(rest[0], 'let')) {
    const body = letBody(rest);
    if (body < 0) break;
    docs.push(around(rest.slice(0, body), bareLet), ' ', printed(rest[body]), line);
    rest = rest.slice(body + 1);
  }
  return group([docs, expression(rest)]);
}

function bareLet(tokens: Tok[]): Doc {
  const equals = topLevel(tokens, (t) => isPunct(t, '='));
  return equals > 0 ? assignment(tokens, equals) : inline(tokens);
}

/** `if a then b else if c then d else e`: a line for each `else` when they do not all fit on one. */
function ifDoc(tokens: Tok[]): Doc {
  const branches: Doc[] = [];
  let rest = tokens;
  while (rest.length) {
    const start = isName(rest[0], 'else') ? 1 : 0;
    // An `if` inside the condition or the value has its own `then` and `else`.
    const end = isName(rest[start], 'if') ? ownWord(rest, start + 1, 'else') : rest.length;
    branches.push(around(rest.slice(0, end), branchDoc));
    rest = rest.slice(end);
  }
  return group(join(line, branches));
}

/** `if a then b`, `else if a then b` or `else b`. */
function branchDoc(tokens: Tok[]): Doc {
  const start = isName(tokens[0], 'else') ? 1 : 0;
  const prefix: Doc[] = start ? [printed(tokens[0])] : [];
  if (!isName(tokens[start], 'if')) {
    const value = tokens.slice(start);
    // `else dict(…)`: a call too long for a line of its own starts here and breaks inside.
    return isCall(value) ? [prefix, { t: 'hug', doc: expression(value), broken: false }] : group([prefix, indent([line, expression(value)])]);
  }
  const then = ownWord(tokens, start + 1, 'then');
  const condition = [prefix, start ? ' ' : '', printed(tokens[start]), ' ', indent(expression(tokens.slice(start + 1, then)))];
  if (then === tokens.length) return condition;
  // A step: its steps are in the block that follows.
  if (then === tokens.length - 1) return [condition, ' ', printed(tokens[then])];
  return group([condition, ' ', printed(tokens[then]), indent([line, expression(tokens.slice(then + 1))])]);
}

/** Where the `then` or `else` of an `if` is, from just after the `if`; the end when there is none. */
function ownWord(tokens: Tok[], from: number, word: 'then' | 'else'): number {
  let nested = 0;
  const found = topLevel(tokens.slice(from), (token) => {
    if (isName(token, 'if')) nested++;
    if (nested === 0) return isName(token, word);
    if (isName(token, 'else')) nested--;
    return false;
  });
  return found < 0 ? tokens.length : from + found;
}

/** Operands of the top-level operators of one level. */
function operands(tokens: Tok[], ops: string[]): { pieces: Tok[][]; operators: Tok[] } {
  const pieces: Tok[][] = [[]];
  const operators: Tok[] = [];
  let depth = 0;
  let bound = false;
  tokens.forEach((token, k) => {
    if (token.kind === 'punct' && token.text in opens) depth++;
    if (token.kind === 'punct' && Object.values(opens).includes(token.text)) depth--;
    if (depth === 0 && token.kind === 'name' && binders.has(token.text)) bound = true;
    const splits = depth === 0 && !bound && ops.includes(token.text) && (token.kind === 'punct' || token.kind === 'name')
      && !isSign(token, tokens[k - 1]);
    if (splits) {
      operators.push(token);
      pieces.push([]);
    } else pieces[pieces.length - 1].push(token);
  });
  return { pieces, operators };
}

/** Index of the bracket that closes the one at `open`. */
function closing(tokens: Tok[], open: number): number {
  let depth = 0;
  for (let k = open; k < tokens.length; k++) {
    if (tokens[k].kind !== 'punct') continue;
    if (tokens[k].text in opens) depth++;
    if (Object.values(opens).includes(tokens[k].text) && --depth === 0) return k;
  }
  return tokens.length;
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

/** `{ … }` and nothing else. */
const isBraced = (tokens: Tok[]) => isPunct(tokens[0], '{') && closing(tokens, 0) === tokens.length - 1;

/** `sum(…)` and nothing else. */
const isCall = (tokens: Tok[]) => isName(tokens[0]) && isPunct(tokens[1], '(') && closing(tokens, 1) === tokens.length - 1;

/** A Dict of Dicts longer than this has a line for each key. */
const nestedWidth = 60;

/** Tokens on one logical line; bracketed lists may break. */
function inline(tokens: Tok[], inDict = false): Doc {
  const docs: Doc[] = [];
  const joined = (a: Tok, b: Tok) => (isPunct(a, '..') || isPunct(b, '..')) && !apart(tokens);
  let previous: Tok | undefined;
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k];
    if (previous && !joined(previous, token) && needsSpace(previous, token) && !isSign(previous, tokens[k - 2])) docs.push(' ');
    if (token.kind === 'punct' && token.text in opens) {
      const close = closing(tokens, k);
      const [open, end] = [printed(token), tokens[close] ? printed(tokens[close]) : opens[token.text]];
      const within = tokens.slice(k + 1, close);
      // `{14:00: -1, 14:15: 2}` is a dict, `{ a: 1; b: 2; }` a record.
      const isDict = token.text === '{' && within.length > 0 && topLevel(within, (t) => isPunct(t, ';')) < 0 && (inDict || within[0].kind !== 'name' || topLevel(within, (t) => isPunct(t, ',')) > 0);
      const { pieces, separators } = splitTop(within, token.text === '{' && !isDict ? ';' : ',');
      const separated = (layout: (piece: Tok[]) => Doc) => pieces.map((piece, n): Doc => [layout(piece), separators[n] ? printed(separators[n]) : '']);
      if (!pieces.length) docs.push(open, end);
      else if (token.text === '[' && pieces.every((piece) => piece.length === 1) && !tokens.slice(k, close).some(hasComment)) {
        // A list of plain words fills its lines.
        docs.push(group([open, indent([softline, { t: 'fill', parts: join(line, separated(inline)) }]), softline, end]));
      } else if (isDict && !within.some((t) => t.kind === 'punct' && t.text in opens) && !tokens.slice(k, close).some(hasComment)) {
        // So does a dict of plain values.
        docs.push(group([open, indent([softline, { t: 'fill', parts: join(line, separated(inline)) }]), softline, end]));
      } else if (token.text === '(' && isBraced(within)) {
        // `OrderBooks({ … })`: the only value breaks inside its own braces.
        docs.push(open, inline(within), end);
      } else if (isDict) {
        const entries = separated((piece) => dictEntry(piece));
        const whole = group([open, indent([softline, join(line, entries)]), softline, end]);
        const nested = pieces.length > 1 && pieces.some((piece) => isPunct(piece.at(-1), '}'));
        if (nested && render(whole, Infinity).length > nestedWidth) docs.push([open, indent([hardline, join(hardline, entries)]), hardline, end]);
        else docs.push(whole);
      } else {
        const edge = token.text === '{' ? line : softline;
        docs.push(group([open, indent([edge, join(line, separated(expression))]), edge, end]));
      }
      previous = tokens[close] ?? token;
      k = close;
      continue;
    }
    docs.push(printed(token));
    previous = token;
  }
  return docs;
}

/** `14:00: {buy: 1}`: braces in a Dict are a Dict too, also with one name in them. */
function dictEntry(tokens: Tok[]): Doc {
  const colon = topLevel(tokens, (t) => isPunct(t, ':'));
  const value = tokens.slice(colon + 1);
  return colon > 0 && isBraced(value) ? [inline(tokens.slice(0, colon + 1)), ' ', inline(value, true)] : expression(tokens);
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
    case 'lead': case 'trail': return true;
    case 'group': case 'hug': {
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
    else if (doc.t === 'hug') {
      width -= 1;
      stack.push([ind, mode, doc.doc]);
    } else if (doc.t === 'fill') for (let k = doc.parts.length - 1; k >= 0; k--) stack.push([ind, mode, doc.parts[k]]);
    else if (doc.t === 'lead' || doc.t === 'trail') return true;
    else if (mode === 'break' || doc.hard) return true;
    else if (!doc.soft) width -= 1;
  }
  return false;
}

function render(doc: Doc, width: number): string {
  propagateBreaks(doc);
  const out: string[] = [];
  let pos = 0;
  /** Nothing is on this line yet. */
  let empty = true;
  /** The line ends with a comment, so nothing more can come on it. */
  let closed = false;
  const write = (text: string) => {
    out.push(text);
    pos += text.length;
    if (text) empty = false;
  };
  const newline = (ind: number) => {
    while (out.length && / +$/.test(out[out.length - 1])) {
      out[out.length - 1] = out[out.length - 1].replace(/ +$/, '');
      if (out[out.length - 1]) break;
      out.pop();
    }
    out.push('\n' + ' '.repeat(ind));
    pos = ind;
    empty = true;
    closed = false;
  };
  const commands: Command[] = [[0, 'break', doc]];
  while (commands.length) {
    const [ind, mode, d] = commands.pop()!;
    if (typeof d === 'string') {
      if (closed && d.trim()) newline(ind);
      if (!closed) write(empty ? d.trimStart() : d);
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
        if (mode === 'flat' && !d.hard && !closed) {
          if (!d.soft) write(' ');
          break;
        }
        newline(ind);
        break;
      case 'hug': {
        const here = mode === 'flat' || (!d.broken && fits([ind, 'flat', d.doc], commands, width - pos - 1));
        if (!here && !d.broken && fits([ind + 2, 'flat', d.doc], commands, width - ind - 2)) {
          newline(ind + 2);
          commands.push([ind + 2, 'flat', d.doc]);
        } else commands.push([ind, here ? 'flat' : 'break', [' ', d.doc]]);
        break;
      }
      case 'lead':
        if (!empty) newline(ind);
        write(d.text);
        newline(ind);
        break;
      case 'trail':
        write(` ${d.text}`);
        closed = true;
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
