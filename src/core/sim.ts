// Pulse runtime: deterministic virtual-time simulation of entities, modules and constraints.
//
// Semantics (see docs/design.md):
// - Entities hold state. Every entity has exactly one owning module.
// - Modules hold logic. A module reads state with ctx.see() and writes with ctx.set().
//   All reads and writes are recorded per module; ownership is checked by analysis, never enforced.
// - Modules talk via ctx.send(); messages are delivered as events after a delay.
// - Constraints are evaluated after every event. Violations are recorded with their causal
//   event; the runtime never repairs state.
// - Ordering: events run by (time, seq). seq is the order in which events were scheduled,
//   so simultaneous events run first-scheduled-first.

export type State = Record<string, unknown>;

export interface EntityDef {
  id: string;
  kind: string;
  owner: string; // module id
  state: State;
}

export interface Ctx {
  readonly module: string;
  now(): number;
  random(): number;
  see(entity: string): Readonly<State>;
  set(entity: string, patch: State): void;
  after(delay: number, label: string, fn: () => void): void;
  every(period: number, label: string, fn: () => void): void;
  send(to: string, type: string, payload?: unknown, delay?: number): void;
  on(type: string, handler: (msg: Message) => void): void;
}

export interface Message {
  from: string;
  to: string;
  type: string;
  payload: unknown;
}

export interface ModuleDef {
  id: string;
  label: string;
  /** World modules model the environment (physics, market, other actors). The rest is the system being designed. */
  world?: boolean;
  /** Sketch-level responsibilities, shown in the architecture view. */
  notes?: string[];
  setup(ctx: Ctx): void;
}

export type ConstraintKind = 'physical' | 'resource' | 'obligation' | 'quality';

export interface ConstraintBreach {
  key: string; // identifies one ongoing breach; same key across checks = same breach
  detail: string;
  entities?: string[];
}

export interface ConstraintDef {
  id: string;
  label: string;
  kind: ConstraintKind;
  entities: string[];
  check(get: (entity: string) => Readonly<State>, time: number, event: Readonly<TraceEntry>): ConstraintBreach[];
}

export interface Assumption {
  text: string;
  kind: 'physics' | 'world' | 'information' | 'policy' | 'runtime';
  /** 'hole' = deliberately undecided; the simulation does something minimal and says so. */
  status: 'assumed' | 'hole';
}

export interface Model {
  id: string;
  title: string;
  summary: string;
  entities: EntityDef[];
  modules: ModuleDef[];
  constraints: ConstraintDef[];
  assumptions: Assumption[];
  /** Free-form data for model-specific views (e.g. spatial layout). Never read by the runtime. */
  view?: unknown;
}

export interface Read {
  field: string; // "entity.field"
  writtenBy: number | null; // event that last wrote this field before the read (null = initial state)
}

export interface Write {
  entity: string;
  field: string;
  before: unknown;
  after: unknown;
}

export interface TraceEntry {
  id: number;
  time: number;
  module: string;
  kind: 'start' | 'timer' | 'message';
  label: string;
  cause: number | null;
  message?: Message;
  reads: Read[];
  writes: Write[];
}

export interface Violation {
  constraint: string;
  key: string;
  detail: string;
  entities: string[];
  start: number;
  startEvent: number;
  end: number | null;
  endEvent: number | null;
}

export interface Snapshot {
  time: number;
  event: number; // last event applied (-1 = initial)
  state: Record<string, State>;
}

export interface Access {
  reads: number;
  writes: number;
}

export interface Run {
  model: Model;
  seed: number;
  until: number;
  trace: TraceEntry[];
  snapshots: Snapshot[];
  violations: Violation[];
  /** module -> "entity.field" -> counts */
  access: Record<string, Record<string, Access>>;
}

interface Pending {
  time: number;
  seq: number;
  module: string;
  kind: TraceEntry['kind'];
  label: string;
  cause: number | null;
  message?: Message;
  run: () => void;
}

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const roundTime = (t: number) => Math.round(t * 1e6) / 1e6;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate(model: Model, opts: { until: number; seed?: number; maxEvents?: number }): Run {
  const seed = opts.seed ?? 1;
  const random = mulberry32(seed);
  const entities = new Map<string, EntityDef>();
  for (const e of model.entities) {
    if (entities.has(e.id)) throw new Error(`duplicate entity ${e.id}`);
    if (!model.modules.some((m) => m.id === e.owner)) throw new Error(`entity ${e.id}: unknown owner ${e.owner}`);
    entities.set(e.id, { ...e, state: clone(e.state) });
  }

  const queue: Pending[] = [];
  let seq = 0;
  let nextEventId = 0;
  let time = 0;
  let current: TraceEntry | null = null;
  const lastWriter = new Map<string, number>();
  const handlers = new Map<string, Map<string, (msg: Message) => void>>();
  const trace: TraceEntry[] = [];
  const snapshots: Snapshot[] = [];
  const violations: Violation[] = [];
  const active = new Map<string, Violation>(); // constraint/key -> open violation
  const access: Run['access'] = {};
  for (const m of model.modules) access[m.id] = {};

  const count = (module: string, field: string, kind: keyof Access) => {
    const a = (access[module][field] ??= { reads: 0, writes: 0 });
    a[kind]++;
  };

  const push = (p: Omit<Pending, 'seq'>) => {
    const item = { ...p, time: roundTime(p.time), seq: seq++ };
    let lo = 0;
    let hi = queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const q = queue[mid];
      if (q.time < item.time || (q.time === item.time && q.seq < item.seq)) lo = mid + 1;
      else hi = mid;
    }
    queue.splice(lo, 0, item);
  };

  const entity = (id: string) => {
    const e = entities.get(id);
    if (!e) throw new Error(`unknown entity ${id}`);
    return e;
  };

  const makeCtx = (module: string): Ctx => ({
    module,
    now: () => time,
    random,
    see(id) {
      const e = entity(id);
      const snapshot = clone(e.state);
      return new Proxy(snapshot, {
        get(target, prop) {
          if (typeof prop === 'string' && prop in target && current) {
            const field = `${id}.${prop}`;
            if (!current.reads.some((r) => r.field === field)) {
              current.reads.push({ field, writtenBy: lastWriter.get(field) ?? null });
              count(module, field, 'reads');
            }
          }
          return Reflect.get(target, prop);
        },
        set() {
          throw new Error(`${module}: state seen via see('${id}') is read-only; use ctx.set`);
        },
      });
    },
    set(id, patch) {
      const e = entity(id);
      for (const [field, value] of Object.entries(patch)) {
        const before = e.state[field];
        if (same(before, value)) continue;
        e.state[field] = clone(value);
        const key = `${id}.${field}`;
        if (current) {
          current.writes.push({ entity: id, field, before: clone(before), after: clone(value) });
          lastWriter.set(key, current.id);
        }
        count(module, key, 'writes');
      }
    },
    after(delay, label, fn) {
      push({ time: time + delay, module, kind: 'timer', label, cause: current?.id ?? null, run: fn });
    },
    every(period, label, fn) {
      // Every tick is caused by the event that started the timer, not by the previous tick,
      // so causal chains don't degenerate into a list of ticks.
      const origin = current?.id ?? null;
      const tick = () => {
        fn();
        push({ time: time + period, module, kind: 'timer', label, cause: origin, run: tick });
      };
      push({ time: time + period, module, kind: 'timer', label, cause: origin, run: tick });
    },
    send(to, type, payload, delay = 0) {
      if (!handlers.has(to)) throw new Error(`${module}: send to unknown module ${to}`);
      const message: Message = { from: module, to, type, payload: clone(payload) };
      push({
        time: time + delay,
        module: to,
        kind: 'message',
        label: type,
        cause: current?.id ?? null,
        message,
        run: () => {
          const h = handlers.get(to)!.get(type);
          if (!h) throw new Error(`${to}: no handler for message '${type}' from ${module}`);
          h(clone(message));
        },
      });
    },
    on(type, handler) {
      handlers.get(module)!.set(type, handler);
    },
  });

  const snapshot = (event: number) => {
    const state: Record<string, State> = {};
    for (const [id, e] of entities) state[id] = clone(e.state);
    snapshots.push({ time, event, state });
  };

  const checkConstraints = (event: TraceEntry) => {
    const eventId = event.id;
    const get = (id: string) => entity(id).state;
    const seen = new Set<string>();
    for (const c of model.constraints) {
      for (const b of c.check(get, time, event)) {
        const k = `${c.id}/${b.key}`;
        seen.add(k);
        if (!active.has(k)) {
          const v: Violation = {
            constraint: c.id,
            key: b.key,
            detail: b.detail,
            entities: b.entities ?? c.entities,
            start: time,
            startEvent: eventId,
            end: null,
            endEvent: null,
          };
          active.set(k, v);
          violations.push(v);
        }
      }
    }
    for (const [k, v] of active) {
      if (!seen.has(k)) {
        v.end = time;
        v.endEvent = eventId;
        active.delete(k);
      }
    }
  };

  for (const m of model.modules) handlers.set(m.id, new Map());
  snapshot(-1);
  for (const m of model.modules) {
    push({ time: 0, module: m.id, kind: 'start', label: 'start', cause: null, run: () => m.setup(makeCtx(m.id)) });
  }

  while (queue.length && queue[0].time <= opts.until) {
    if (opts.maxEvents !== undefined && trace.length >= opts.maxEvents) {
      throw new Error(`simulation reached its ${opts.maxEvents}-event limit at ${time}s`);
    }
    const p = queue.shift()!;
    time = p.time;
    const entry: TraceEntry = {
      id: nextEventId++,
      time,
      module: p.module,
      kind: p.kind,
      label: p.label,
      cause: p.cause,
      message: p.message,
      reads: [],
      writes: [],
    };
    current = entry;
    p.run();
    current = null;
    trace.push(entry);
    checkConstraints(entry);
    if (entry.writes.length) snapshot(entry.id);
  }

  return { model, seed, until: opts.until, trace, snapshots, violations, access };
}

/** The chain of events that caused `eventId`, newest first. */
export function causalChain(run: Run, eventId: number, limit = 12): TraceEntry[] {
  const chain: TraceEntry[] = [];
  let id: number | null = eventId;
  while (id !== null && chain.length < limit) {
    const e: TraceEntry | undefined = run.trace[id];
    if (!e) break;
    chain.push(e);
    id = e.cause;
  }
  return chain;
}

/** State at a given time: the latest snapshot at or before t. */
export function stateAt(run: Run, t: number): Snapshot {
  let lo = 0;
  let hi = run.snapshots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (run.snapshots[mid].time <= t) lo = mid;
    else hi = mid - 1;
  }
  return run.snapshots[lo];
}
