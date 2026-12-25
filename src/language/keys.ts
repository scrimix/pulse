// `entity StoredPart[part: id Part] { … }`: a thing that is known by its key, `StoredPart[Right01]`, and not by a name of its own.

import type { Expr } from './ast.ts';
import { clockText, writtenTime } from './clock.ts';

/** `Command[BigBattery, 3]`. */
export const keyed = (kind: string, keys: string[]): string => `${kind}[${keys.join(', ')}]`;

/** `Energy[14:30, CheckSetpoint.direction]`: a value of a message is in the key, which is worked out from the story (`core/storykeys.ts`). */
export const usesValue = (e: unknown): boolean => (Array.isArray(e) ? e.some(usesValue)
  : typeof e === 'object' && e !== null && (((e as Expr).k === 'member' && (e as Expr & { k: 'member' }).target.k === 'name') || Object.values(e).some(usesValue)));

/** What is in the brackets, one or several. */
export const keysIn = (index: Expr): Expr[] => (index.k === 'tuple' ? index.items : [index]);

/** A key that is written out: a thing, a choice, a number, a text or a time. Undefined when it has to be worked out (`PartIn.part`). */
export function keyText(e: Expr): string | undefined {
  const time = writtenTime(e);
  if (time !== undefined) return clockText(time);
  // `Quarter(12:45)` is written `12:45` too.
  if (e.k === 'call') return e.args.length === 1 && writtenTime(e.args[0]) !== undefined ? keyText(e.args[0]) : undefined;
  if (e.k === 'name') return e.name;
  if (e.k === 'str') return e.value;
  if (e.k === 'num' && !e.unit) return String(e.value);
  if (e.k === 'unary' && e.op === '-') {
    const text = keyText(e.e);
    return e.e.k === 'num' && text !== undefined ? `-${text}` : undefined;
  }
  if (e.k !== 'index' || e.target.k !== 'name') return undefined;
  const keys = keysIn(e.index).map(keyText);
  return keys.every((key) => key !== undefined) ? keyed(e.target.name, keys as string[]) : undefined;
}
