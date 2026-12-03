// Pulse runtime: executes a model's world (device actions and physics) and a scenario's example
// decisions on one virtual clock. Constraints and module knowledge are checked, never enforced.

import type { Expr, Rule, Step } from '../language/ast.ts';
import {
  isSubtype, knownTypes, moduleItems, typeKnown, type Model,
} from './model.ts';
import {
  deepEqual, distance, distanceToPath, isActionRef, isKind, isKindAction, isMoment, isMotion, isObject, isPoint, isRef, motionAt, motionValue, ref,
  show, tolerance, type Moment, type Point, type Value,
} from './values.ts';

export interface Entity { id: string; kind: string; fields: Record<string, Value> }
export type State = Map<string, Entity>;
export interface View { index: number; time: number; state: State }

export interface Write { entity: string; field: string; before: Value; after: Value }

export interface TraceEvent {
  index: number;
  time: number;
  kind: 'start' | 'arrival' | 'decision' | 'message' | 'action' | 'physics';
  label: string;
  module?: string;
  device?: string;
  cause?: number;
  writes: Write[];
  message?: number;
}

export interface MessageRecord {
  id: number;
  from: string;
  to: string;
  type: string;
  payload: Record<string, Value>;
  sent: number;
  time: number;
}

export interface ActionRecord {
  id: number;
  kind: string;
  action: string;
  device: string;
  args: Record<string, Value>;
  module?: string;
  start: Moment;
  end?: Moment;
}

export interface Violation {
  constraint: string;
  kind: string;
  key: string;
  start: Moment;
  end?: Moment;
  detail: string;
}

export interface KnowledgeViolation {
  module: string;
  rule: string;
  time: number;
  event: number;
  problems: string[];
}

export interface Usage {
  /** module → knowledge item → facts used (`Part.place = upperOut.end`). */
  used: Map<string, Map<string, Set<string>>>;
}

export interface Run {
  model: Model;
  until: number;
  views: View[];
  events: TraceEvent[];
  messages: MessageRecord[];
  actions: ActionRecord[];
  violations: Violation[];
  knowledgeViolations: KnowledgeViolation[];
  usage: Usage;
  /** Sub-places of devices: `upperIn.end` → its device and declaration. */
  places: Map<string, { device: string; name: string }>;
}

interface Read { entity: string; kind: string; field: string; value: Value }

/** Knowledge context of a decision taken on behalf of a module. */
interface Ctx { module: string; reads: Read[]; literals: Set<string> }

interface Env {
  view: View;
  /** State just before the view's event, at the same time (left limit). */
  prev: State;
  vars: Map<string, Value>;
  self?: string;
  ctx?: Ctx;
}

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

export function simulate(model: Model): Run {
  return new Runtime(model).run();
}

class EvalError extends Error {}

class Runtime {
  private readonly model: Model;
  private state: State = new Map();
  private readonly views: View[] = [];
  private readonly events: TraceEvent[] = [];
  private readonly messages: MessageRecord[] = [];
  private readonly actions: ActionRecord[] = [];
  private readonly violations: Violation[] = [];
  private readonly open = new Map<string, Violation>();
  private readonly knowledgeViolations: KnowledgeViolation[] = [];
  private readonly usage: Usage = { used: new Map() };
  private readonly places = new Map<string, { device: string; name: string }>();
  private readonly areas = new Map<string, Set<string>>();
  private readonly writeLog: { index: number; entity: string; field: string; after: Value }[] = [];
  private readonly queue: { time: number; seq: number; run: () => void; meta: Omit<TraceEvent, 'index' | 'time' | 'writes'> }[] = [];
  private readonly triggers = new Map<string, boolean>();
  private readonly order = new Map<string, number>();
  private seq = 0;
  private transits = 0;
  private now = 0;
  private current: TraceEvent | undefined;
  private until = 0;

  constructor(model: Model) {
    this.model = model;
  }

  // ------------------------------------------------------------ setup

  run(): Run {
    this.until = this.model.scenario.until ? this.num(this.staticEval(this.model.scenario.until)) : 10;
    this.buildState();
    this.current = { index: 0, time: 0, kind: 'start', label: 'initial state', writes: [] };
    this.commit();
    this.scheduleScenario();
    this.settle();
    while (this.queue.length && this.queue[0].time <= this.until + 1e-9) {
      const next = this.queue.shift()!;
      this.now = next.time;
      this.current = { ...next.meta, index: this.views.length, time: next.time, writes: [] };
      next.run();
      this.commit();
      this.settle();
    }
    return {
      model: this.model, until: this.until, views: this.views, events: this.events, messages: this.messages,
      actions: this.actions, violations: this.violations, knowledgeViolations: this.knowledgeViolations,
      usage: this.usage, places: this.places,
    };
  }

  private buildState(): void {
    const { model } = this;
    model.instances.forEach((instance, k) => {
      const kind = model.kinds.get(instance.kind);
      if (!kind) throw new Error(`unknown kind ${instance.kind} for ${instance.name}`);
      if (this.state.has(instance.name)) throw new Error(`duplicate instance ${instance.name}`);
      this.order.set(instance.name, k);
      const fields: Record<string, Value> = {};
      if (kind.tag === 'material') fields.place = null;
      for (const field of kind.fields) if (field.state) fields[field.name] = null;
      this.state.set(instance.name, { id: instance.name, kind: kind.name, fields });
      for (const place of kind.places) this.places.set(`${instance.name}.${place.name}`, { device: instance.name, name: place.name });
    });
    const initial = (): View => ({ index: 0, time: 0, state: this.state });
    const set = (id: string, field: string, value: Value) => {
      const entity = this.state.get(id)!;
      entity.fields[field] = value;
    };
    for (const instance of model.instances) {
      if (instance.at) set(instance.name, 'at', this.eval(instance.at, { view: initial(), prev: this.state, vars: new Map() }));
    }
    for (const instance of model.instances) {
      const env: Env = { view: initial(), prev: this.state, vars: new Map(), self: instance.name };
      for (const field of instance.fields) set(instance.name, field.name, this.eval(field.value, env));
      if (instance.in) set(instance.name, 'place', this.eval(instance.in, env));
    }
    for (const instance of model.instances) {
      const kind = model.kinds.get(instance.kind)!;
      const env: Env = { view: initial(), prev: this.state, vars: new Map(), self: instance.name };
      for (const field of kind.fields) {
        if (field.init && !instance.fields.some((f) => f.name === field.name)) set(instance.name, field.name, this.eval(field.init, env));
      }
    }
    for (const [area, members] of model.areas) {
      const ids = new Set<string>();
      for (const member of members) {
        const value = this.eval(member, { view: initial(), prev: this.state, vars: new Map() });
        if (!isRef(value)) throw new Error(`area ${area}: ${member.src} is not an instance or place`);
        ids.add(value.ref);
      }
      this.areas.set(area, ids);
    }
  }

  private scheduleScenario(): void {
    const { scenario } = this.model;
    for (const arrival of scenario.arrivals) {
      const parts = [...arrival.parts];
      const random = mulberry32(arrival.seed);
      for (let i = parts.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [parts[i], parts[j]] = [parts[j], parts[i]];
      }
      const place = this.staticEval(arrival.place);
      const from = this.num(this.staticEval(arrival.from));
      const every = this.num(this.staticEval(arrival.every));
      parts.forEach((part, k) => {
        if (!this.state.has(part)) throw new Error(`arrival of unknown part ${part}`);
        this.schedule(from + k * every, { kind: 'arrival', label: `${part} arrives at ${show(place)}` }, () => this.write(part, 'place', place));
      });
    }
    for (const rule of scenario.rules) {
      if (rule.trigger.t !== 'at') continue;
      const time = this.num(this.staticEval(rule.trigger.time));
      this.fire(rule, new Map(), undefined, time);
    }
  }

  private staticEval(expr: Expr): Value {
    return this.eval(expr, { view: this.views[this.views.length - 1] ?? { index: 0, time: 0, state: this.state }, prev: this.state, vars: new Map() });
  }

  // ------------------------------------------------------------ events and state

  private schedule(time: number, meta: Omit<TraceEvent, 'index' | 'time' | 'writes'>, run: () => void): void {
    const entry = { time: roundTime(time), seq: this.seq++, run, meta };
    let lo = 0;
    let hi = this.queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const other = this.queue[mid];
      if (other.time < entry.time || (other.time === entry.time && other.seq < entry.seq)) lo = mid + 1;
      else hi = mid;
    }
    this.queue.splice(lo, 0, entry);
  }

  private commit(): void {
    const event = this.current!;
    this.views.push({ index: event.index, time: event.time, state: new Map(this.state) });
    this.events.push(event);
  }

  private write(id: string, field: string, value: Value): void {
    const entity = this.state.get(id);
    if (!entity) throw new Error(`write to unknown ${id}`);
    const before = entity.fields[field] ?? null;
    if (deepEqual(before, value)) return;
    this.state.set(id, { ...entity, fields: { ...entity.fields, [field]: value } });
    this.current!.writes.push({ entity: id, field, before, after: value });
    this.writeLog.push({ index: this.current!.index, entity: id, field, after: value });
  }

  private latest(): Env {
    const view = this.views[this.views.length - 1];
    const prev = this.views[this.views.length - 2]?.state ?? view.state;
    return { view, prev, vars: new Map() };
  }

  /** Environment for executing inside the current (uncommitted) event. */
  private live(vars = new Map<string, Value>(), self?: string, ctx?: Ctx): Env {
    const view: View = { index: this.current!.index, time: this.now, state: this.state };
    return { view, prev: this.views[this.views.length - 1]?.state ?? this.state, vars, self, ctx };
  }

  // ------------------------------------------------------------ after each event: constraints and triggers

  private settle(): void {
    this.checkConstraints();
    const env = this.latest();
    for (const rule of this.model.scenario.rules) {
      if (rule.trigger.t === 'when') this.evaluateTrigger(rule, env, undefined);
    }
    for (const entity of env.view.state.values()) {
      const kind = this.model.kinds.get(entity.kind);
      for (const rule of kind?.rules ?? []) this.evaluateTrigger(rule, env, entity.id);
    }
  }

  private materials(state: State): string[] {
    return [...state.values()].filter((e) => isSubtype(this.model, e.kind, 'Material')).map((e) => e.id);
  }

  private evaluateTrigger(rule: Rule, base: Env, self: string | undefined): void {
    if (rule.trigger.t !== 'when') return;
    const cond = rule.trigger.cond;
    const free = [...freeVars(cond)];
    const bindings: Map<string, Value>[] = [new Map()];
    for (const name of free) {
      const next: Map<string, Value>[] = [];
      for (const binding of bindings) for (const id of this.materials(base.view.state)) next.push(new Map([...binding, [name, ref(id)]]));
      bindings.splice(0, bindings.length, ...next);
    }
    for (const vars of bindings) {
      const key = `${rule.at.line}:${rule.at.column}|${self ?? ''}|${[...vars.values()].map(show).join(',')}`;
      const ctx: Ctx | undefined = rule.module ? { module: rule.module, reads: [], literals: new Set() } : undefined;
      const truth = this.truthy(this.eval(cond, { ...base, vars, self, ctx }));
      const before = this.triggers.get(key) ?? false;
      this.triggers.set(key, truth);
      if (truth && !before) this.fire(rule, vars, self, undefined, ctx);
    }
  }

  /** Schedule a rule's body (a decision on behalf of a module, or device physics). */
  private fire(rule: Rule, vars: Map<string, Value>, self: string | undefined, at?: number, triggerCtx?: Ctx): void {
    const delay = rule.delay ? this.num(this.staticEval(rule.delay)) : 0;
    const time = (at ?? this.now) + delay;
    const cause = this.current?.index;
    const label = rule.module ? rule.src.replace(/^\w+(\[\w+\])?:\s*/, '') : `${self}: ${rule.src}`;
    this.schedule(time, { kind: rule.module ? 'decision' : 'physics', label, module: rule.module, device: self, cause }, () => {
      const ctx: Ctx | undefined = rule.module
        ? { module: rule.module, reads: [...(triggerCtx?.reads ?? [])], literals: new Set(triggerCtx?.literals ?? []) }
        : undefined;
      const problems: string[] = [];
      this.exec(rule.body, 0, this.live(vars, self, ctx), problems, () => {});
      if (ctx) this.checkKnowledge(rule, ctx, problems);
    });
  }

  // ------------------------------------------------------------ steps

  private exec(steps: Step[], start: number, env: Env, problems: string[], done: () => void): void {
    for (let i = start; i < steps.length; i++) {
      const step = steps[i];
      const live = this.live(env.vars, env.self, env.ctx);
      switch (step.s) {
        case 'wait': {
          const d = this.num(this.eval(step.over, live));
          this.continueAt(d, env, `${env.self}: waited`, () => this.exec(steps, i + 1, env, problems, done));
          return;
        }
        case 'move': {
          const d = this.num(this.eval(step.over, live));
          const target = this.eval(step.target, live);
          if (isRef(target) && this.isMaterial(target.ref)) {
            const to = this.eval(step.to, live);
            if (!isRef(to)) throw new EvalError(`${step.src}: destination is not a place`);
            const path = step.along ? (this.eval(step.along, live) as Point[]) : [this.pointOf(target, live), this.pointOf(to, live)];
            if (path.some((p) => !isPoint(p))) throw new EvalError(`${step.src}: no path`);
            const transit = `${env.self ?? 'world'}~${++this.transits}`;
            this.state.set(transit, { id: transit, kind: 'Transit', fields: { device: env.self ? ref(env.self) : null, motion: null } });
            this.write(transit, 'motion', { motion: { points: path, t0: this.now, t1: roundTime(this.now + d) } });
            this.write(target.ref, 'place', ref(transit));
            this.continueAt(d, env, `${target.ref} reaches ${to.ref}`, () => {
              this.write(target.ref, 'place', to);
              this.exec(steps, i + 1, env, problems, done);
            });
          } else if (typeof target === 'number') {
            const slot = this.lvalue(step.target, live);
            const to = this.num(this.eval(step.to, live));
            this.write(slot.entity, slot.field, { motion: { points: [[target, 0], [to, 0]], t0: this.now, t1: roundTime(this.now + d), scalar: true } });
            this.continueAt(d, env, `${env.self}.${slot.field} reaches ${show(to)}`, () => {
              this.write(slot.entity, slot.field, to);
              this.exec(steps, i + 1, env, problems, done);
            });
          } else {
            const slot = this.lvalue(step.target, live);
            const from = this.pointOf(target, live);
            const to = this.pointOf(this.eval(step.to, live), live);
            this.write(slot.entity, slot.field, { motion: { points: [from, to], t0: this.now, t1: roundTime(this.now + d) } });
            this.continueAt(d, env, `${env.self}.${slot.field} reaches ${show(to)}`, () => {
              this.write(slot.entity, slot.field, to);
              this.exec(steps, i + 1, env, problems, done);
            });
          }
          return;
        }
        case 'assign': {
          const slot = this.lvalue(step.target, live);
          const value = this.eval(step.value, live);
          if (env.ctx) this.checkWrite(env.ctx, slot.entity, problems, step.src);
          this.write(slot.entity, slot.field, slot.update(value));
          break;
        }
        case 'forall': {
          const items = this.items(this.eval(step.source, live), live);
          for (const item of items) {
            const inner = { ...env, vars: new Map([...env.vars, [step.name, item]]) };
            if (step.where && !this.truthy(this.eval(step.where, this.live(inner.vars, env.self, env.ctx)))) continue;
            this.exec(step.body, 0, inner, problems, () => {});
          }
          break;
        }
        case 'send': {
          const payload: Record<string, Value> = {};
          for (const arg of step.args) payload[arg.name] = this.eval(arg.value, live);
          const from = env.ctx?.module ?? env.self ?? 'world';
          if (env.ctx) this.checkSend(env.ctx.module, step.module, step.message, problems);
          this.send(from, step.module, step.message, payload);
          break;
        }
        case 'command': {
          const device = this.eval(step.device, live);
          if (!isRef(device) || !this.state.has(device.ref)) throw new EvalError(`${step.src}: ${step.device.src} is not a device`);
          const args = step.args.map((arg) => this.eval(arg, live));
          if (env.ctx) this.checkCommand(env.ctx.module, device.ref, step.action, problems);
          this.command(device.ref, step.action, args, env.ctx?.module);
          break;
        }
      }
    }
    done();
  }

  private continueAt(d: number, env: Env, label: string, run: () => void): void {
    this.schedule(this.now + d, { kind: 'action', label, device: env.self, module: env.ctx?.module, cause: this.current?.index }, run);
  }

  private command(device: string, action: string, args: Value[], module?: string): void {
    const kind = this.model.kinds.get(this.state.get(device)!.kind)!;
    const decl = kind.actions.get(action);
    if (!decl) throw new EvalError(`${device} (${kind.name}) has no action ${action}`);
    const vars = new Map<string, Value>();
    decl.params.forEach((param, k) => vars.set(param.name, args[k] ?? null));
    const record: ActionRecord = {
      id: this.actions.length, kind: kind.name, action, device, args: Object.fromEntries(vars), module,
      start: { moment: this.current!.index, time: this.now },
    };
    this.actions.push(record);
    this.exec(decl.body, 0, { ...this.live(vars, device), ctx: undefined }, [], () => {
      record.end = { moment: this.current!.index, time: this.now };
    });
  }

  private send(from: string, to: string, type: string, payload: Record<string, Value>): void {
    const record: MessageRecord = { id: this.messages.length, from, to, type, payload, sent: this.current!.index, time: this.now };
    this.messages.push(record);
    const label = `${from} -> ${type}(${Object.entries(payload).map(([k, v]) => `${k}: ${show(v)}`).join(', ')}) -> ${to}`;
    this.schedule(this.now, { kind: 'message', label, module: to, cause: this.current?.index, message: record.id }, () => {
      for (const rule of this.model.scenario.rules) {
        if (rule.module !== to || rule.trigger.t !== 'on' || rule.trigger.message !== type) continue;
        const vars = new Map<string, Value>();
        const ctx: Ctx = { module: to, reads: [], literals: new Set() };
        const env = this.live(vars, undefined, ctx);
        const matches = rule.trigger.fields.every(({ name, pattern }) => {
          const value = payload[name] ?? null;
          if (pattern.k === 'var') {
            if (vars.has(pattern.name)) return deepEqual(vars.get(pattern.name), value);
            vars.set(pattern.name, value);
            return true;
          }
          return deepEqual(this.eval(pattern, env), value);
        });
        if (matches) this.fire(rule, vars, undefined, undefined, ctx);
      }
    });
  }

  private lvalue(expr: Expr, env: Env): { entity: string; field: string; update: (value: Value) => Value } {
    if (expr.k === 'name' && env.self && this.hasField(env.self, expr.name)) {
      return { entity: env.self, field: expr.name, update: (v) => v };
    }
    if (expr.k === 'member') {
      const target = this.eval(expr.target, env);
      if (!isRef(target) || !this.state.has(target.ref)) throw new EvalError(`cannot assign ${expr.src}`);
      return { entity: target.ref, field: expr.field, update: (v) => v };
    }
    if (expr.k === 'index') {
      const base = this.lvalue(expr.target, env);
      const key = this.eval(expr.index, env);
      const current = this.state.get(base.entity)!.fields[base.field];
      return {
        ...base,
        update: (v) => {
          if (Array.isArray(current) && typeof key === 'number') return current.map((x, k) => (k === key ? v : x));
          return base.update({ ...(isObject(current) ? current : {}), [show(key)]: v });
        },
      };
    }
    throw new EvalError(`cannot assign ${expr.src}`);
  }

  private hasField(id: string, field: string): boolean {
    const entity = this.state.get(id);
    return Boolean(entity && field in entity.fields);
  }

  private isMaterial(id: string): boolean {
    const entity = this.state.get(id);
    return Boolean(entity && isSubtype(this.model, entity.kind, 'Material'));
  }

  // ------------------------------------------------------------ constraints

  private checkConstraints(): void {
    const env = this.latest();
    for (const constraint of this.model.constraints) {
      const breaches = new Map<string, string>();
      try {
        const f = constraint.formula;
        if (f.k === 'quant' && f.q === 'forall') {
          for (const item of this.items(this.eval(f.source, env), env)) {
            const inner = { ...env, vars: new Map([[f.name, item]]) };
            if (f.where && !this.truthy(this.eval(f.where, inner))) continue;
            if (!this.truthy(this.eval(f.body, inner))) breaches.set(label(item), this.explain(f.body, inner));
          }
        } else if (!this.truthy(this.eval(f, env))) breaches.set('global', this.explain(f, env));
      } catch (error) {
        breaches.set('error', `cannot evaluate: ${(error as Error).message}`);
      }
      const moment: Moment = { moment: env.view.index, time: env.view.time };
      for (const [key, detail] of breaches) {
        const id = `${constraint.name}/${key}`;
        if (this.open.has(id)) continue;
        const violation: Violation = { constraint: constraint.name, kind: constraint.kind, key, start: moment, detail };
        this.open.set(id, violation);
        this.violations.push(violation);
      }
      for (const [id, violation] of this.open) {
        if (violation.constraint === constraint.name && !breaches.has(violation.key)) {
          violation.end = moment;
          this.open.delete(id);
        }
      }
    }
  }

  private explain(e: Expr, env: Env): string {
    try {
      switch (e.k) {
        case 'binary': {
          if (e.op === 'and') {
            const failing = [e.left, e.right].find((x) => !this.truthy(this.eval(x, env)));
            return failing ? this.explain(failing, env) : `${e.src} is false`;
          }
          if (e.op === '=>') return this.explain(e.right, env);
          if (e.op === 'or') return `${e.src} is false`;
          return `${e.src}: ${show(this.eval(e.left, env))} ${e.op} ${show(this.eval(e.right, env))} is false`;
        }
        case 'quant': {
          const items = this.items(this.eval(e.source, env), env);
          if (e.q === 'exists') return `no ${e.name} in ${e.source.src} satisfies ${e.body.src}`;
          for (const item of items) {
            const inner = { ...env, vars: new Map([...env.vars, [e.name, item]]) };
            if (e.where && !this.truthy(this.eval(e.where, inner))) continue;
            if (!this.truthy(this.eval(e.body, inner))) return `${e.name} = ${label(item)}: ${this.explain(e.body, inner)}`;
          }
          return `${e.src} is false`;
        }
        case 'let':
          return this.explain(e.body, { ...env, vars: new Map([...env.vars, [e.name, this.eval(e.value, env)]]) });
        case 'at': {
          const at = this.viewAt(this.eval(e.when, env));
          return at ? `${this.explain(e.e, { ...at, vars: env.vars, self: env.self })} (at ${show(at.view.time)}s)` : `${e.src}: never`;
        }
        case 'prefix':
          return `${show(this.eval(e.left, env))} is not a prefix of ${show(this.eval(e.right, env))}`;
        case 'is':
          return `${e.e.src} = ${show(this.eval(e.e, env))} is not ${e.type}`;
        case 'call':
          if (e.fn === 'continuous') {
            return `${e.args[0].src} jumped from ${show(this.eval(e.args[0], { ...env, view: { ...env.view, state: env.prev } }))} to ${show(this.eval(e.args[0], env))}`;
          }
          return `${e.src} is false`;
        default:
          return `${e.src} is false`;
      }
    } catch (error) {
      return `${e.src}: ${(error as Error).message}`;
    }
  }

  // ------------------------------------------------------------ knowledge checks

  private checkWrite(ctx: Ctx, entity: string, problems: string[], src: string): void {
    const kind = this.state.get(entity)?.kind ?? '';
    const owned = this.model.modules.get(ctx.module)?.owns ?? [];
    const ok = owned.some((item) => this.model.knowledge.get(item)?.facts.some((fact) => isSubtype(this.model, kind, fact.kind)));
    if (!ok) problems.push(`writes ${entity} (${kind}), which is not knowledge it owns (${src})`);
  }

  private checkSend(module: string, to: string, message: string, problems: string[]): void {
    if (!this.model.modules.get(module)?.sends.includes(message)) problems.push(`sends ${message}, which it does not declare`);
    const receiver = this.model.modules.get(to);
    if (!receiver) problems.push(`sends to unknown module ${to}`);
    else if (!receiver.receives.includes(message)) problems.push(`sends ${message} to ${to}, which does not receive it`);
  }

  private checkCommand(module: string, device: string, action: string, problems: string[]): void {
    const kind = this.state.get(device)!.kind;
    const rights = this.model.modules.get(module)?.commands ?? [];
    const ok = rights.some((right) => isSubtype(this.model, kind, right.kind) && right.action === action
      && (!right.area || this.areas.get(right.area)?.has(device)));
    if (!ok) problems.push(`commands ${device}.${action}, which it may not command`);
  }

  private factMatches(fact: { kind: string; field?: string; area?: string }, read: Read): boolean {
    if (!isSubtype(this.model, read.kind, fact.kind)) return false;
    if (fact.field && fact.field !== read.field) return false;
    if (fact.area && read.field === 'place' && read.value !== null) return isRef(read.value) && this.within(read.value.ref, fact.area);
    return true;
  }

  private checkKnowledge(rule: Rule, ctx: Ctx, problems: string[]): void {
    const { model } = this;
    const items = moduleItems(model, ctx.module);
    const used = this.usage.used.get(ctx.module) ?? new Map<string, Set<string>>();
    this.usage.used.set(ctx.module, used);
    for (const read of ctx.reads) {
      const item = items.find((name) => model.knowledge.get(name)?.facts.some((fact) => this.factMatches(fact, read)));
      const fact = `${read.kind}.${read.field}${read.field === 'place' ? ` = ${show(read.value)}` : ''}`;
      if (!item) {
        problems.push(`reads ${read.entity}.${read.field} = ${show(read.value)}, outside its knowledge`);
        continue;
      }
      if (!used.has(item)) used.set(item, new Set());
      used.get(item)!.add(fact);
    }
    const known = knownTypes(model, ctx.module);
    for (const literal of ctx.literals) {
      const entity = this.state.get(literal);
      if (entity && model.kinds.get(entity.kind)?.tag !== 'place' && model.kinds.get(entity.kind)?.tag !== 'device') {
        if (!typeKnown(model, known, entity.kind)) problems.push(`names ${literal} (${entity.kind}), which it has no knowledge about`);
        continue;
      }
      if (entity?.kind && model.kinds.get(entity.kind)?.tag === 'device') continue;
      // A place: it must lie in an area the module knows positions in.
      const placeFacts = items.flatMap((name) => model.knowledge.get(name)?.facts ?? []).filter((f) => f.field === 'place');
      const visible = placeFacts.some((f) => !f.area || this.within(literal, f.area));
      if (!visible) problems.push(`names place ${literal}, outside the areas it knows`);
    }
    if (problems.length) {
      this.knowledgeViolations.push({ module: ctx.module, rule: rule.src, time: this.now, event: this.current!.index, problems: [...new Set(problems)] });
    }
  }

  private within(id: string, area: string, depth = 0): boolean {
    const members = this.areas.get(area);
    if (!members || depth > 8) return false;
    if (members.has(id)) return true;
    const sub = this.places.get(id);
    if (sub) return members.has(sub.device);
    const entity = this.state.get(id);
    if (entity?.kind === 'Transit') {
      const device = entity.fields.device;
      return isRef(device) && members.has(device.ref);
    }
    if (entity && isSubtype(this.model, entity.kind, 'Material')) {
      const place = entity.fields.place;
      return isRef(place) && this.within(place.ref, area, depth + 1);
    }
    return false;
  }

  // ------------------------------------------------------------ evaluation

  private truthy(v: Value): boolean {
    return v !== null && v !== false && v !== undefined;
  }

  private num(v: Value): number {
    if (typeof v !== 'number') throw new EvalError(`expected a number, got ${show(v)}`);
    return v;
  }

  private items(v: Value, env?: Env): Value[] {
    if (Array.isArray(v)) return v;
    if (isKind(v)) {
      return [...(env?.view.state ?? this.views[this.views.length - 1]?.state ?? this.state).values()]
        .filter((e) => isSubtype(this.model, e.kind, v.kindOf))
        .sort((a, b) => (this.order.get(a.id) ?? 0) - (this.order.get(b.id) ?? 0))
        .map((e) => ref(e.id));
    }
    if (isObject(v) && !isRef(v)) return Object.values(v);
    if (v === null) return [];
    throw new EvalError(`cannot iterate ${show(v)}`);
  }

  private read(env: Env, id: string, field: string): Value {
    const sub = this.places.get(`${id}.${field}`);
    if (sub) return ref(`${id}.${field}`);
    const entity = env.view.state.get(id);
    if (!entity) return null;
    let value = entity.fields[field] ?? null;
    if (isMotion(value)) value = motionValue(value.motion, env.view.time);
    if (env.ctx && entity.kind !== 'Transit') env.ctx.reads.push({ entity: id, kind: entity.kind, field, value });
    return value;
  }

  private resolve(name: string, env: Env): Value {
    if (env.vars.has(name)) return env.vars.get(name)!;
    if (env.self) {
      const self = env.view.state.get(env.self);
      if (self && name in self.fields) return this.read({ ...env, ctx: undefined }, env.self, name);
      if (this.places.has(`${env.self}.${name}`)) return ref(`${env.self}.${name}`);
    }
    if (env.view.state.has(name) || this.places.has(name)) {
      env.ctx?.literals.add(name);
      return ref(name);
    }
    if (this.model.kinds.has(name) || ['Material', 'Place', 'Device'].includes(name)) return { kindOf: name };
    return name; // a symbol
  }

  pointOf(v: Value, env: Env, depth = 0): Point {
    const p = this.pointOrNone(v, env, depth);
    if (!p) throw new EvalError(`${show(v)} has no position`);
    return p;
  }

  private pointOrNone(v: Value, env: Env, depth = 0): Point | null {
    if (depth > 10) throw new EvalError('position cycle');
    if (isPoint(v)) return v;
    if (isMotion(v)) return motionAt(v.motion, env.view.time);
    if (!isRef(v)) return null;
    const sub = this.places.get(v.ref);
    if (sub) {
      const device = env.view.state.get(sub.device)!;
      const decl = this.model.kinds.get(device.kind)!.places.find((p) => p.name === sub.name)!;
      if (!decl.at) return this.pointOrNone(ref(sub.device), env, depth + 1);
      return this.pointOrNone(this.eval(decl.at, { ...env, vars: new Map(), self: sub.device, ctx: undefined }), env, depth + 1);
    }
    const entity = env.view.state.get(v.ref);
    if (!entity) return null;
    if (entity.kind === 'Transit') {
      const motion = entity.fields.motion;
      return isMotion(motion) ? motionAt(motion.motion, env.view.time) : null;
    }
    const tag = this.model.kinds.get(entity.kind)?.tag;
    if (tag === 'material') return this.pointOrNone(entity.fields.place ?? null, env, depth + 1);
    for (const field of ['at', 'pos', 'base']) {
      if (entity.fields[field] != null) return this.pointOrNone(entity.fields[field], env, depth + 1);
    }
    return null;
  }

  private viewAt(when: Value): Env | null {
    let index: number | undefined;
    if (isMoment(when)) index = when.moment;
    else if (typeof when === 'number') {
      for (const view of this.views) if (view.time <= when + 1e-9) index = view.index;
    }
    if (index === undefined || !this.views[index]) return null;
    return { view: this.views[index], prev: this.views[index - 1]?.state ?? this.views[index].state, vars: new Map() };
  }

  private actionValue(record: ActionRecord, field: string): Value {
    switch (field) {
      case 'device': return ref(record.device);
      case 'start': return record.start;
      case 'end': return record.end ?? null;
      case 'action': return record.action;
      default: return record.args[field] ?? null;
    }
  }

  eval(e: Expr, env: Env): Value {
    switch (e.k) {
      case 'num': return e.value;
      case 'str': return e.value;
      case 'none': return null;
      case 'bool': return e.value;
      case 'var': {
        if (!env.vars.has(e.name)) throw new EvalError(`unbound $${e.name}`);
        return env.vars.get(e.name)!;
      }
      case 'name': return this.resolve(e.name, env);
      case 'tuple': return e.items.map((item) => this.eval(item, env));
      case 'list': return e.items.map((item) => this.eval(item, env));
      case 'record': return Object.fromEntries(e.fields.map((f) => [f.name, this.eval(f.value, env)]));
      case 'member': {
        const target = this.eval(e.target, env);
        if (target === null) return null;
        if (isKind(target)) return { kindAction: [target.kindOf, e.field] };
        if (isActionRef(target)) return this.actionValue(this.actions[target.actionId], e.field);
        if (isRef(target)) return this.read(env, target.ref, e.field);
        if (isObject(target)) return target[e.field] ?? null;
        throw new EvalError(`${e.target.src} = ${show(target)} has no field ${e.field}`);
      }
      case 'index': {
        const target = this.eval(e.target, env);
        const key = this.eval(e.index, env);
        if (target === null) return null;
        if (Array.isArray(target) && typeof key === 'number') return target[key] ?? null;
        if (isObject(target)) return target[show(key)] ?? null;
        throw new EvalError(`cannot index ${e.target.src}`);
      }
      case 'unary': {
        const v = this.eval(e.e, env);
        return e.op === 'not' ? !this.truthy(v) : -this.num(v);
      }
      case 'binary': return this.binary(e.op, e.left, e.right, env);
      case 'is': {
        const v = this.eval(e.e, env);
        if (!isRef(v)) return false;
        const entity = env.view.state.get(v.ref);
        if (entity) return isSubtype(this.model, entity.kind, e.type);
        return this.places.has(v.ref) && e.type === 'Place';
      }
      case 'prefix': {
        const left = this.eval(e.left, env);
        const right = this.eval(e.right, env);
        if (!Array.isArray(left) || !Array.isArray(right)) return false;
        return left.length <= right.length && left.every((item, k) => deepEqual(item, right[k]));
      }
      case 'quant': {
        const items = this.items(this.eval(e.source, env), env);
        const test = (item: Value) => {
          const inner = { ...env, vars: new Map([...env.vars, [e.name, item]]) };
          if (e.where && !this.truthy(this.eval(e.where, inner))) return e.q === 'forall';
          return this.truthy(this.eval(e.body, inner));
        };
        return e.q === 'forall' ? items.every(test) : items.some(test);
      }
      case 'count':
        return this.items(this.eval(e.source, env), env).filter((item) =>
          !e.where || this.truthy(this.eval(e.where, { ...env, vars: new Map([...env.vars, [e.name, item]]) }))).length;
      case 'map':
        return this.items(this.eval(e.source, env), env).map((item) => this.eval(e.body, { ...env, vars: new Map([...env.vars, [e.name, item]]) }));
      case 'let':
        return this.eval(e.body, { ...env, vars: new Map([...env.vars, [e.name, this.eval(e.value, env)]]) });
      case 'at': {
        const at = this.viewAt(this.eval(e.when, env));
        return at ? this.eval(e.e, { ...at, vars: env.vars, self: env.self }) : null;
      }
      case 'firstTime': {
        for (let k = 0; k <= env.view.index && k < this.views.length; k++) {
          const view = this.views[k];
          const at = { ...env, view, prev: this.views[k - 1]?.state ?? view.state };
          if (this.truthy(this.eval(e.e, at))) return { moment: k, time: view.time };
        }
        return null;
      }
      case 'call': return this.call(e.fn, e.args, env);
    }
  }

  private binary(op: string, left: Expr, right: Expr, env: Env): Value {
    if (op === 'and') return this.truthy(this.eval(left, env)) && this.truthy(this.eval(right, env));
    if (op === 'or') return this.truthy(this.eval(left, env)) || this.truthy(this.eval(right, env));
    if (op === '=>') return !this.truthy(this.eval(left, env)) || this.truthy(this.eval(right, env));
    const a = this.eval(left, env);
    const b = this.eval(right, env);
    switch (op) {
      case '==': return deepEqual(a, b);
      case '!=': return !deepEqual(a, b);
      case '~=': {
        if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tolerance;
        const pa = this.pointOrNone(a, env);
        const pb = this.pointOrNone(b, env);
        return pa !== null && pb !== null && distance(pa, pb) <= tolerance;
      }
      case 'in': {
        if (Array.isArray(b)) return b.some((item) => deepEqual(item, a));
        if (isRef(b) && isRef(a)) {
          const sub = this.places.get(a.ref);
          if (sub) return sub.device === b.ref;
          const entity = env.view.state.get(a.ref);
          if (entity?.kind === 'Transit') return deepEqual(entity.fields.device, b);
          return false;
        }
        if (isObject(b)) return Object.values(b).some((item) => deepEqual(item, a));
        return false;
      }
    }
    if (a === null || b === null) return op === '+' || op === '-' ? null : false;
    const x = this.num(a);
    const y = this.num(b);
    switch (op) {
      case '<': return x < y;
      case '<=': return x <= y;
      case '>': return x > y;
      case '>=': return x >= y;
      case '+': return x + y;
      case '-': return x - y;
      case '*': return x * y;
      case '/': return x / y;
    }
    throw new EvalError(`unknown operator ${op}`);
  }

  private call(fn: string, args: Expr[], env: Env): Value {
    const arg = (k: number) => this.eval(args[k], env);
    switch (fn) {
      case 'point': return this.pointOrNone(arg(0), env);
      case 'distance': {
        const a = this.pointOrNone(arg(0), env);
        const b = this.pointOrNone(arg(1), env);
        return a && b ? distance(a, b) : Infinity;
      }
      case 'length': {
        const v = arg(0);
        if (Array.isArray(v)) return v.length;
        if (isObject(v)) return Object.keys(v).length;
        return 0;
      }
      case 'distanceToPath': {
        const p = this.pointOrNone(arg(0), env);
        const path = arg(1);
        if (!p || !Array.isArray(path) || !path.every(isPoint)) return Infinity;
        return distanceToPath(p, path as Point[]);
      }
      case 'pathLength': {
        const v = arg(0);
        if (!Array.isArray(v) || !v.every(isPoint)) return 0;
        return v.slice(1).reduce<number>((sum, p, k) => sum + distance(v[k] as Point, p as Point), 0);
      }
      case 'first': { const v = arg(0); return Array.isArray(v) ? v[0] ?? null : null; }
      case 'last': { const v = arg(0); return Array.isArray(v) ? v[v.length - 1] ?? null : null; }
      case 'became': {
        const now = this.truthy(arg(0));
        const before = this.truthy(this.eval(args[0], { ...env, view: { ...env.view, state: env.prev } }));
        return now && !before;
      }
      case 'continuous': {
        const now = this.eval(args[0], env);
        const before = this.eval(args[0], { ...env, view: { ...env.view, state: env.prev } });
        if (now === null || before === null) return true;
        if (isPoint(now) && isPoint(before)) return distance(now, before) <= tolerance;
        return deepEqual(now, before);
      }
      case 'entryOrder': {
        const place = arg(0);
        const kind = args[1] ? arg(1) : null;
        if (!isRef(place)) return [];
        const seen: Value[] = [];
        for (const entry of this.writeLog) {
          if (entry.index > env.view.index) break;
          if (entry.field !== 'place' || !deepEqual(entry.after, place)) continue;
          const entityKind = env.view.state.get(entry.entity)?.kind ?? '';
          if (isKind(kind) && !isSubtype(this.model, entityKind, kind.kindOf)) continue;
          if (!seen.some((s) => isRef(s) && s.ref === entry.entity)) seen.push(ref(entry.entity));
        }
        return seen;
      }
      case 'actions': {
        const target = arg(0);
        return this.actions
          .filter((a) => a.start.moment <= env.view.index)
          .filter((a) => (isKindAction(target)
            ? isSubtype(this.model, a.kind, target.kindAction[0]) && a.action === target.kindAction[1]
            : isRef(target) && a.device === target.ref))
          .map((a) => ({ actionId: a.id }));
      }
      case 'running': {
        const a = arg(0);
        if (!isActionRef(a)) return false;
        const record = this.actions[a.actionId];
        return record.start.moment <= env.view.index && (!record.end || record.end.moment > env.view.index);
      }
      case 'start': {
        const a = arg(0);
        return isActionRef(a) ? this.actions[a.actionId].start : null;
      }
    }
    throw new EvalError(`unknown function ${fn}`);
  }
}

/** Short name for a quantified item: a record with an id shows as its id. */
function label(item: Value): string {
  return isObject(item) && !isRef(item) && 'id' in item ? show(item.id) : show(item);
}

function freeVars(e: Expr, into = new Set<string>()): Set<string> {
  if (e.k === 'var') into.add(e.name);
  for (const value of Object.values(e)) {
    if (value && typeof value === 'object') {
      if (Array.isArray(value)) value.forEach((v) => v && typeof v === 'object' && 'k' in v && freeVars(v as Expr, into));
      else if ('k' in value) freeVars(value as Expr, into);
      else if ('value' in value && value.value && typeof value.value === 'object' && 'k' in value.value) freeVars(value.value as Expr, into);
    }
  }
  return into;
}

// ------------------------------------------------------------ helpers for reports and the player

/** State and positions at any time, interpolating moves in progress. */
export function viewAt(run: Run, time: number): View {
  let view = run.views[0];
  for (const candidate of run.views) {
    if (candidate.time <= time + 1e-9) view = candidate;
    else break;
  }
  return { ...view, time };
}

export function positionOf(run: Run, id: string, time: number): Point | null {
  return pointIn(run, viewAt(run, time), ref(id));
}

function pointIn(run: Run, view: View, v: Value, depth = 0): Point | null {
  if (depth > 10) return null;
  if (isPoint(v)) return v;
  if (isMotion(v)) return motionAt(v.motion, view.time);
  if (!isRef(v)) return null;
  const sub = run.places.get(v.ref);
  if (sub) {
    const device = view.state.get(sub.device);
    if (!device) return null;
    const decl = run.model.kinds.get(device.kind)!.places.find((p) => p.name === sub.name)!;
    if (!decl.at) return pointIn(run, view, ref(sub.device), depth + 1);
    return pointIn(run, view, placePoint(run, view, sub.device, decl.at), depth + 1);
  }
  const entity = view.state.get(v.ref);
  if (!entity) return null;
  if (entity.kind === 'Transit') return pointIn(run, view, entity.fields.motion ?? null, depth + 1);
  if (run.model.kinds.get(entity.kind)?.tag === 'material') return pointIn(run, view, entity.fields.place ?? null, depth + 1);
  for (const field of ['at', 'pos', 'base']) {
    if (entity.fields[field] != null) return pointIn(run, view, entity.fields[field], depth + 1);
  }
  return null;
}

/** Sub-place positions use a tiny subset of expressions: a field, first(field) or last(field). */
function placePoint(run: Run, view: View, device: string, at: Expr): Value {
  const fields = view.state.get(device)?.fields ?? {};
  if (at.k === 'name') return fields[at.name] ?? null;
  if (at.k === 'call' && at.args[0]?.k === 'name') {
    const list = fields[at.args[0].name];
    if (Array.isArray(list)) return at.fn === 'first' ? list[0] : at.fn === 'last' ? list[list.length - 1] : null;
  }
  return null;
}


/** A field's value at any time; a simulated transition in progress is interpolated. */
export function fieldAt(run: Run, id: string, field: string, time: number): Value {
  const value = viewAt(run, time).state.get(id)?.fields[field] ?? null;
  return isMotion(value) ? motionValue(value.motion, time) : value;
}
