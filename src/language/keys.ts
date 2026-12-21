// `entity StoredPart[part: id Part] { … }`: a thing that is known by its key, `StoredPart[Right01]`, and not by a name of its own.

import type { Expr } from './ast.ts';

/** `Command[BigBattery, 3]`. */
export const keyed = (kind: string, keys: string[]): string => `${kind}[${keys.join(', ')}]`;

/** What is in the brackets, one or several. */
export const keysIn = (index: Expr): Expr[] => (index.k === 'tuple' ? index.items : [index]);

/** A key that is written out: a thing, a choice, a number or a text. Undefined when it has to be worked out (`PartIn.part`). */
export function keyText(e: Expr): string | undefined {
  if (e.k === 'name') return e.name;
  if (e.k === 'str') return e.value;
  if (e.k === 'num' && !e.time && !e.unit) return String(e.value);
  if (e.k === 'unary' && e.op === '-') {
    const text = keyText(e.e);
    return e.e.k === 'num' && text !== undefined ? `-${text}` : undefined;
  }
  if (e.k !== 'index' || e.target.k !== 'name') return undefined;
  const keys = keysIn(e.index).map(keyText);
  return keys.every((key) => key !== undefined) ? keyed(e.target.name, keys as string[]) : undefined;
}
