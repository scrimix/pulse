// Runtime values shared by the evaluator, the runtime and the player.

import { clockOf, intervalText } from '../language/clock.ts';
import type { Quantity } from './units.ts';

export type Point = [number, number];

/** A reference to an entity, a place instance, a device sub-place (`upperIn.end`) or a transit. */
export interface Ref { ref: string }
/** A copy of a thing: which one, and its values when the copy was made (`at`, a time). It is still that thing (`sameThing`). */
export interface Copy { ref: string; copy: Record<string, Value>; at: number }
/** A field value that moves linearly along `points` between t0 and t1 (a simulated transition).
 * A scalar motion (a number such as a lift height) uses the x coordinate only. */
export interface Motion { motion: { points: Point[]; t0: number; t1: number; scalar?: boolean; /** When it is at each point: it goes from one to the next in time. */ times?: number[]; /** A state that changes at a rate, between the steps of a run. */ rate?: boolean } }
/** A recorded instant: the state after trace event `moment`. */
export interface Moment { moment: number; time: number }
export interface KindValue { kindOf: string }

/** `17:00..19:00`, in seconds; the end is not in it. */
export interface Interval { interval: [number, number] }

/** `1 MWh .. 6 MWh`: from one value to another, both in it. */
export interface Span { span: [Value, Value] }

/**
 * A number with what it measures: 6 MWh is kept as 21600 (base units, so formulas need no factors), with its unit.
 * A plain number (`Number`) is a number. `measure` is what is compared: `MW^1 s^1`, and `at s^1` for a moment.
 */
export class Amount {
  readonly n: number;
  readonly unit: Quantity;
  readonly measure: string;
  constructor(n: number, unit: Quantity, measure: string) {
    this.n = n;
    this.unit = unit;
    this.measure = measure;
  }
}
export const isAmount = (v: unknown): v is Amount => v instanceof Amount;
/** The number inside, in base units: for the clock of the run, never for a formula. */
export const baseOf = (v: unknown): number | undefined => (typeof v === 'number' ? v : v instanceof Amount ? v.n : undefined);

/** How an amount is written; set by the units, which know the units of time. */
let amountText = (a: Amount): string => `${round(a.n / a.unit.size)} ${a.unit.label ?? a.measure}`;
export const showAmountsWith = (text: (a: Amount) => string) => { amountText = text; };

export type Value =
  | number | string | boolean | null
  | Value[]
  | Ref | Copy | Motion | KindValue | Interval | Span | Amount
  | { [key: string]: Value };

export const ref = (id: string): Ref => ({ ref: id });
export const isObject = (v: unknown): v is Record<string, Value> => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Amount);
export const isRef = (v: unknown): v is Ref => isObject(v) && typeof v.ref === 'string' && (Object.keys(v).length === 1 || isCopy(v));
export const isCopy = (v: unknown): v is Copy => isObject(v) && typeof v.ref === 'string' && isObject(v.copy) && typeof v.at === 'number';
/** Is it the same thing? A copy of a product is still that product. */
export const sameThing = (a: Value, b: Value): boolean => {
  if (isRef(a) && isRef(b)) return a.ref === b.ref;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, k) => sameThing(item, b[k]));
  return isDict(a) && isDict(b) ? !unlike(a, b).length : deepEqual(a, b);
};
/** The keys at which two dicts differ. A key that is missing reads as none. */
export const unlike = (a: Record<string, Value>, b: Record<string, Value>): string[] => inOrder([...new Set([...Object.keys(a), ...Object.keys(b)])]).filter((key) => !sameThing(a[key] ?? null, b[key] ?? null));
/** Times in their order; other keys as they came. */
export const inOrder = (keys: string[]): string[] => (keys.every((key) => clockOf(key) !== undefined) ? [...keys].sort((a, b) => clockOf(a)! - clockOf(b)!) : keys);
/** A dict from its entries, in order. */
export const dictOf = (entries: [string, Value][]): Record<string, Value> => {
  const all = new Map(entries);
  return Object.fromEntries(inOrder([...all.keys()]).map((key) => [key, all.get(key)!]));
};
export const isMotion = (v: unknown): v is Motion => isObject(v) && 'motion' in v;
export const isInterval = (v: unknown): v is Interval => isObject(v) && Array.isArray(v.interval);
export const isSpan = (v: unknown): v is Span => isObject(v) && Array.isArray(v.span);
export const isKind = (v: unknown): v is KindValue => isObject(v) && 'kindOf' in v;
/** A value for each key; a record looks the same. */
export const isDict = (v: unknown): v is Record<string, Value> => isObject(v) && !isRef(v) && !isMotion(v) && !isInterval(v) && !isSpan(v) && !isKind(v);
/** What a list or a dict holds, also inside another; a value on its own is itself. */
export const inside = (v: Value): Value[] => (Array.isArray(v) ? v.flatMap(inside) : isDict(v) ? Object.values(v).flatMap(inside) : [v]);
export const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number');

export const tolerance = 0.001;

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined) return b === null;
  if (b === undefined) return a === null;
  // A written 0 is the same in every unit.
  if (a instanceof Amount || b instanceof Amount) {
    if (a instanceof Amount && b instanceof Amount) return a.measure === b.measure && a.n === b.n;
    return (a === 0 && (b as Amount).n === 0) || (b === 0 && (a as Amount).n === 0);
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    return a.length === other.length && a.every((item, k) => deepEqual(item, other[k]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((key) => deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Position along a polyline at fraction `f` of its length. */
export function along(points: Point[], f: number): Point {
  if (points.length === 1 || f <= 0) return points[0];
  if (f >= 1) return points[points.length - 1];
  const lengths = points.slice(1).map((p, k) => distance(points[k], p));
  const total = lengths.reduce((sum, l) => sum + l, 0);
  if (total === 0) return points[points.length - 1];
  let rest = f * total;
  for (let k = 0; k < lengths.length; k++) {
    if (rest <= lengths[k]) {
      const t = lengths[k] === 0 ? 1 : rest / lengths[k];
      const [a, b] = [points[k], points[k + 1]];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    rest -= lengths[k];
  }
  return points[points.length - 1];
}

export function motionAt(motion: Motion['motion'], time: number): Point {
  const { times, points } = motion;
  if (times) {
    if (time <= times[0]) return points[0];
    for (let k = 0; k + 1 < times.length; k++) if (time <= times[k + 1]) {
      const f = times[k + 1] === times[k] ? 1 : (time - times[k]) / (times[k + 1] - times[k]);
      return [points[k][0] + (points[k + 1][0] - points[k][0]) * f, points[k][1] + (points[k + 1][1] - points[k][1]) * f];
    }
    return points[points.length - 1];
  }
  const span = motion.t1 - motion.t0;
  return along(motion.points, span <= 0 ? 1 : (time - motion.t0) / span);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** A value as text. A record with one of the `keys` fields (a spec's article) shows as that key. */
export function show(v: unknown, keys?: Set<string>): string {
  if (v === null || v === undefined) return 'none';
  if (typeof v === 'number') return String(round(v));
  if (v instanceof Amount) return amountText(v);
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  if (isPoint(v)) return `(${round(v[0])}, ${round(v[1])})`;
  if (Array.isArray(v)) return `[${v.map((x) => show(x, keys)).join(', ')}]`;
  if (isRef(v)) return v.ref.includes('~') ? `${v.ref.split('~')[0]} (moving)` : v.ref;
  if (isKind(v)) return v.kindOf;
  if (isInterval(v)) return intervalText(v.interval);
  if (isSpan(v)) return `${show(v.span[0])} .. ${show(v.span[1])}`;
  if (isMotion(v)) return v.motion.rate ? `${show(v.motion.points[0][0])}, changing` : `moving to ${show(motionValue(v.motion, v.motion.t1))}`;
  const record = v as Record<string, unknown>;
  const key = keys && Object.keys(record).find((k) => keys.has(k));
  if (key) return show(record[key]);
  return `{ ${Object.entries(record).map(([k, x]) => `${k}: ${show(x, keys)}`).join('; ')} }`;
}

/** A motion's value at a time: a point, or a number for scalar motions. */
export function motionValue(motion: Motion['motion'], time: number): Point | number {
  const p = motionAt(motion, time);
  return motion.scalar ? p[0] : p;
}
