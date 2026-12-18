// Runtime values shared by the evaluator, the runtime and the player.

export type Point = [number, number];

/** A reference to an entity, a place instance, a device sub-place (`upperIn.end`) or a transit. */
export interface Ref { ref: string }
/** A copy of a thing: which one, and its values when the copy was made (`at`, a time). It is still that thing (`sameThing`). */
export interface Copy { ref: string; copy: Record<string, Value>; at: number }
/** A field value that moves linearly along `points` between t0 and t1 (a simulated transition).
 * A scalar motion (a number such as a lift height) uses the x coordinate only. */
export interface Motion { motion: { points: Point[]; t0: number; t1: number; scalar?: boolean } }
/** A recorded instant: the state after trace event `moment`. */
export interface Moment { moment: number; time: number }
export interface KindValue { kindOf: string }
export interface KindAction { kindAction: [string, string] }
export interface ActionRef { actionId: number }

export type Value =
  | number | string | boolean | null
  | Value[]
  | Ref | Copy | Motion | Moment | KindValue | KindAction | ActionRef
  | { [key: string]: Value };

export const ref = (id: string): Ref => ({ ref: id });
export const isObject = (v: unknown): v is Record<string, Value> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isRef = (v: unknown): v is Ref => isObject(v) && typeof v.ref === 'string' && (Object.keys(v).length === 1 || isCopy(v));
export const isCopy = (v: unknown): v is Copy => isObject(v) && typeof v.ref === 'string' && isObject(v.copy) && typeof v.at === 'number';
/** Is it the same thing? A copy of a product is still that product. */
export const sameThing = (a: Value, b: Value): boolean => (isRef(a) && isRef(b) ? a.ref === b.ref : deepEqual(a, b));
export const isMotion = (v: unknown): v is Motion => isObject(v) && 'motion' in v;
export const isMoment = (v: unknown): v is Moment => isObject(v) && 'moment' in v;
export const isKind = (v: unknown): v is KindValue => isObject(v) && 'kindOf' in v;
export const isKindAction = (v: unknown): v is KindAction => isObject(v) && 'kindAction' in v;
export const isActionRef = (v: unknown): v is ActionRef => isObject(v) && 'actionId' in v;
export const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number');

export const tolerance = 0.001;

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined) return b === null;
  if (b === undefined) return a === null;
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
  const span = motion.t1 - motion.t0;
  return along(motion.points, span <= 0 ? 1 : (time - motion.t0) / span);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** A value as text. A record with one of the `keys` fields (a spec's article) shows as that key. */
export function show(v: unknown, keys?: Set<string>): string {
  if (v === null || v === undefined) return 'none';
  if (typeof v === 'number') return String(round(v));
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  if (isPoint(v)) return `(${round(v[0])}, ${round(v[1])})`;
  if (Array.isArray(v)) return `[${v.map((x) => show(x, keys)).join(', ')}]`;
  if (isRef(v)) return v.ref.includes('~') ? `${v.ref.split('~')[0]} (moving)` : v.ref;
  if (isMoment(v)) return `${round(v.time)}s`;
  if (isKind(v)) return v.kindOf;
  if (isKindAction(v)) return v.kindAction.join('.');
  if (isActionRef(v)) return `action#${v.actionId}`;
  if (isMotion(v)) return `moving to ${show(motionValue(v.motion, v.motion.t1))}`;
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

/** Shortest distance from a point to a polyline. */
export function distanceToPath(p: Point, path: Point[]): number {
  if (path.length === 1) return distance(p, path[0]);
  let best = Infinity;
  for (let k = 1; k < path.length; k++) {
    const [a, b] = [path[k - 1], path[k]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
    best = Math.min(best, distance(p, [a[0] + t * dx, a[1] + t * dy]));
  }
  return best;
}
