// Times of day (`12:45`), and types whose intervals sit on a split (`type Quarter = Interval every 15min;`).

import type { Expr } from './ast.ts';

/** Every how long one starts, counted from when. In seconds. */
export interface Split { every: number; from: number }

const day = 86400;
const round = (t: number) => Math.round(t * 1000) / 1000;

/** A moment as it is written: `12:45`, `1d + 17:00`. */
export function clockText(time: number): string {
  const t = round(time);
  if (t < 0) return `-${t === -0 ? 0 : -t}s`;
  const days = Math.floor(t / day);
  const minutes = Math.floor((t - days * day) / 60);
  const seconds = round(t - days * day - minutes * 60);
  return [...(days ? [`${days}d`] : []), `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`, ...(seconds ? [`${seconds}s`] : [])].join(' + ');
}

/** The moment that `clockText` wrote, or undefined for any other text. */
export function clockOf(text: string): number | undefined {
  const found = /^(?:(\d+)d \+ )?(\d+):(\d\d)(?: \+ ([\d.]+)s)?$/.exec(text);
  return found ? Number(found[1] ?? 0) * day + Number(found[2]) * 3600 + Number(found[3]) * 60 + Number(found[4] ?? 0) : undefined;
}

/** `17:00..19:00`, and `1d + 17:00..19:00` within one day. */
export function intervalText([start, end]: [number, number]): string {
  const days = Math.floor(round(start) / day);
  return `${clockText(start)}..${clockText(start >= 0 && days === Math.floor(round(end) / day) ? end - days * day : end)}`;
}

/** The one a moment falls in. */
export function around(split: Split, time: number): [number, number] {
  const start = split.from + Math.floor(round((time - split.from) / split.every * 1000) / 1000) * split.every;
  return [start, start + split.every];
}
export const isOn = (split: Split, time: number): boolean => Math.abs(around(split, time)[0] - time) < 1e-6;

/** A time that is written out, in seconds: `12:45`, `1d + 17:00`, `2 * 15min`. Undefined for anything else. */
export function writtenTime(e: Expr): number | undefined {
  const count = (x: Expr): number | undefined => (x.k === 'num' && !x.unit ? x.value : undefined);
  if (e.k === 'num') return e.time ? e.value : undefined;
  if (e.k !== 'binary') return undefined;
  const [a, b] = [writtenTime(e.left), writtenTime(e.right)];
  if (e.op === '*') return a !== undefined && b === undefined ? times(a, count(e.right)) : b !== undefined && a === undefined ? times(b, count(e.left)) : undefined;
  if (a === undefined || b === undefined) return undefined;
  return e.op === '+' ? a + b : e.op === '-' ? a - b : undefined;
}
const times = (a: number, b: number | undefined) => (b === undefined ? undefined : a * b);

/**
 * A time that follows from what is written: `Quarter(12:00).next` starts at 12:15, which is what a loop's `q.next` reads as.
 * `loose`: a quarter by itself counts as its start (`q..q + 30min`), as it is written. Undefined where it depends on the run.
 */
export function knownTime(e: Expr, splitOf: (type: string) => Split | undefined, loose = false): number | undefined {
  const part = (x: Expr): number | [number, number] | undefined => {
    const time = writtenTime(x);
    if (time !== undefined) return time;
    if (x.k === 'call' && x.args.length === 1) {
      const split = splitOf(x.fn);
      // `Quarter(q)` of a quarter is that quarter.
      const given = split && part(x.args[0]);
      const at = Array.isArray(given) ? given[0] : given;
      return split && at !== undefined ? around(split, at) : undefined;
    }
    if (x.k === 'member') {
      const of = part(x.target);
      if (!Array.isArray(of)) return undefined;
      const [start, end] = of;
      const parts: Record<string, number | [number, number]> = { start, end, length: end - start, previous: [start - (end - start), start], next: [end, end + (end - start)] };
      return Object.hasOwn(parts, x.field) ? parts[x.field] : undefined;
    }
    if (x.k !== 'binary' || (x.op !== '+' && x.op !== '-')) return undefined;
    const [a, b] = [whole(x.left), whole(x.right)];
    return a === undefined || b === undefined ? undefined : x.op === '+' ? a + b : a - b;
  };
  const whole = (x: Expr): number | undefined => {
    const value = part(x);
    return Array.isArray(value) ? (loose ? value[0] : undefined) : value;
  };
  const value = part(e);
  return Array.isArray(value) ? value[0] : value;
}
