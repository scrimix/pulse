// `for x in [a, b]` and `for (x, y) in [(a, 1), (b, 2)]`: a story, or lines of one, for each item of a list that is
// written out. It is unrolled while parsing: everything after the parser sees the lines as if written by hand. So are the
// lines of a scene (`play PrepareOrder(BenOrder)`), with what it is given in the place of its names.

import type { Token } from './lexer.ts';

const is = (token: Token | undefined, ...texts: string[]) => token !== undefined && token.kind !== 'string' && texts.includes(token.text);
const operators = ['+', '-', '*', '/', '==', '!=', '<', '<=', '>', '>=', '~=', '=>', 'and', 'or', 'not', 'in', 'is', 'if', 'for', 'let', 'forall', 'exists'];

/** Is `1d + 4h` worked out from parts that something beside it could pull apart (`2 * start`)? */
function isLoose(value: Token[]): boolean {
  let depth = 0;
  return value.some((token) => {
    if (is(token, '(', '[', '{')) depth++;
    if (is(token, ')', ']', '}')) depth--;
    return depth === 0 && is(token, ...operators);
  });
}

/** Does the word name something of its own here: a field (`x.price`, `price: 3`, `{ price; }`) or a function? */
function isOther(tokens: Token[], k: number): boolean {
  const before = tokens[k - 1], after = tokens[k + 1];
  return is(before, '.', '$') || is(after, '(')
    || (is(after, ':') && is(before, '{', ';', '(', ','))
    || (is(before, '{', ';') && is(after, ';', '}'));
}

/** Is this where a formula or a loop inside names a variable: `map(x in S: …)`, `forall x in S`, `for (x, y) in …`, `let x = …`? */
function isBound(tokens: Token[], k: number): boolean {
  let first = k, last = k;
  while (is(tokens[first - 1], ',') && tokens[first - 2]?.kind === 'name') first -= 2;
  const typed = () => { if (is(tokens[last + 1], ':') && tokens[last + 2]?.kind === 'name') last += 2; };
  typed(); // `q: Quarter in …`
  while (is(tokens[last + 1], ',') && tokens[last + 2]?.kind === 'name') { last += 2; typed(); }
  const before = tokens[first - 1], after = tokens[last + 1];
  if (is(before, 'let')) return is(after, '=');
  if (is(before, 'forall', 'exists', 'for')) return is(after, 'in');
  if (!is(before, '(')) return false;
  const opener = tokens[first - 2];
  return is(opener, 'for') ? is(after, ')') && is(tokens[last + 2], 'in') : is(opener, 'map', 'sum', 'count', 'dict') && is(after, 'in');
}

/** The tokens with a value in the place of each variable. They keep the place they are written at. `clash`: a variable is named again inside. */
export function withValues(tokens: Token[], values: Map<string, Token[]>, clash: (token: Token) => never): Token[] {
  return tokens.flatMap((token, k) => {
    if (token.kind === 'name' && values.has(token.text) && isBound(tokens, k)) clash(token);
    return valueAt(tokens, k, values)?.map((part, n) => ({ ...part, line: token.line, column: token.column, scene: token.scene, newlines: n ? 0 : token.newlines })) ?? [token];
  });
}

/** What stands in the place of a token, when it is one of the names that have a value. */
export function valueAt(tokens: Token[], k: number, values: Map<string, Token[]>): Token[] | undefined {
  const token = tokens[k];
  const value = token.kind === 'name' ? values.get(token.text) : undefined;
  if (!value || isOther(tokens, k)) return undefined;
  const alone = is(tokens[k - 1], '(', '[', ',', ':', 'at', 'wait', 'every', 'until') && is(tokens[k + 1], ')', ']', ',', ';', '}', '{', 'every', 'until');
  const punct = (text: string): Token => ({ ...token, kind: 'punct', text });
  const put = isLoose(value) && !alone ? [punct('('), ...value, punct(')')] : value;
  // `Quarter(12:15).end`: here it has to be said which end is meant.
  const inside = is(tokens[k + 1], '.');
  return put.map(({ hidden, ...part }) => (hidden && !inside ? { ...part, hidden } : part));
}
