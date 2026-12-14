// Pulse runtime: executes a model's world (device actions and physics) and a scenario's example
// decisions on one virtual clock. Constraints and module knowledge are checked, never enforced.

import type { FieldDecl, Expr, Rule, Step, StoryLine } from '../language/ast.ts';
import {
  isCalculated, isLocated, isSubtype, itemFor, knownTypes, moduleItems, carries, refersTo, typeKnown, type LifecycleDef, type Model,
} from './model.ts';
import {
  deepEqual, distance, distanceToPath, isActionRef, isKind, isKindAction, isMoment, isMotion, isObject, isPoint, isRef, motionAt, motionValue, ref,
  sameThing, show, tolerance, type Moment, type Point, type Value,
} from './values.ts';

export interface Entity { id: string; kind: string; fields: Record<string, Value> }
export type State = Map<string, Entity>;
export interface View { index: number; time: number; state: State }

/** `module`: the module whose step wrote it (an assignment or a created entity's given field); none for device actions, physics, defaults and the world. */
export interface Write { entity: string; field: string; before: Value; after: Value; module?: string }

export interface TraceEvent {
  index: number;
  time: number;
  kind: 'start' | 'arrival' | 'decision' | 'message' | 'action' | 'physics' | 'disturbance' | 'end';
  label: string;
  module?: string;
  device?: string;
  cause?: number;
  writes: Write[];
  message?: number;
  /** Everyone a story's message goes to. */
  to?: string[];
  /** Knowledge a decision read, by item (an item of the module's, or, outside its knowledge, the item that holds the fact). */
  reads?: EventRead[];
}

/** `module`: who read it. */
export interface EventRead { item?: string; fact: string; outside: boolean; module: string }

export interface MessageRecord {
  id: number;
  from: string;
  to: string;
  type: string;
  payload: Record<string, Value>;
  sent: number;
  time: number;
  /** A signal: sent by the world (`from` is `world`), emitted by this device or node. */
  emitter?: string;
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

/**
 * A write to a lifecycle field. Checked, never enforced: the write happens even when the
 * transition is undeclared, its cause does not match, or its guard fails (`problems`).
 */
export interface TransitionRecord {
  lifecycle: string;
  entity: string;
  from: Value;
  to: Value;
  module?: string;
  decision?: string;
  rule?: string;
  time: number;
  event: number;
  problems: string[];
}

/**
 * A module's copy (a `mirrors` field, or one entry of it) disagreeing with the world, from `start`
 * until they agree again. A copy of none claims nothing. A thing in motion is not where the copy says
 * it is: how a module keeps its copy (optimistically on command, or on confirmation) decides how much
 * drift it has.
 */
export interface Drift { entity: string; field: string; key?: string; believed: Value; actual: Value; start: Moment; end?: Moment; read?: boolean }

/** A decision that read a copy while it disagreed with the world. */
export interface DriftDecision { module: string; rule: string; time: number; event: number; drifts: string[] }

/** A declared edge of the logical map: `device` can move things from `from` to `to`. */
export interface MapEdge { from: string; to: string; device: string }

/**
 * A located thing arriving at a map node from another node (`from` is the node it last stood at;
 * things on a carrier are at the carrier's node). `device` made the move; none for a write by a
 * module or the world. Devices carrying a thing (an arm's grip) and transits are not nodes: they are passed through.
 */
export interface Hop { thing: string; from: string; to: string; device: string | null; time: number; event: number }

export interface Usage {
  /** module → knowledge item → facts used (`Part.location = upperOut.end`). */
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
  transitions: TransitionRecord[];
  drifts: Drift[];
  driftDecisions: DriftDecision[];
  edges: MapEdge[];
  /** Map nodes that stand for several nodes → those nodes. */
  nodeMembers: Map<string, string[]>;
  /** Drawing outlines of grouped nodes (layout geometry; nothing in a run reads them). */
  nodeOutlines: Map<string, Point[]>;
  hops: Hop[];
  /** `Module.decision` → how many times a scenario step played it in this run. */
  decisions: Map<string, number>;
  usage: Usage;
  /** Nodes devices bring with them: `upperFeed.end` → its device and declaration. */
  deviceNodes: Map<string, { device: string; name: string }>;
}

/** A fact a decision read; `key` when it read one entry of a map (`stock.at[Left01]`). */
interface Read { entity: string; kind: string; field: string; value: Value; key?: string }

/** Knowledge context of a decision taken on behalf of a module. */
interface Ctx { module: string; reads: Read[]; literals: Set<string>; rule?: Rule }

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
  private readonly transitions: TransitionRecord[] = [];
  private readonly drifts: Drift[] = [];
  private readonly openDrifts = new Map<string, Drift>();
  /** The world value an open drift's copy disagrees with right now. */
  private readonly driftNow = new Map<string, Value>();
  private readonly driftDecisions: DriftDecision[] = [];
  private readonly edges: MapEdge[] = [];
  private readonly edgeKeys = new Set<string>();
  private readonly nodes = new Set<string>();
  private readonly nodeMembers = new Map<string, string[]>();
  private readonly nodeOutlines = new Map<string, Point[]>();
  /** A node inside a grouped node → that node. */
  private readonly memberOf = new Map<string, string>();
  /** Per located thing: its last location that resolved to a node. */
  private readonly lastAt = new Map<string, Value>();
  private readonly hops: Hop[] = [];
  private readonly decisions = new Map<string, number>();
  private readonly usage: Usage = { used: new Map() };
  private readonly deviceNodes = new Map<string, { device: string; name: string }>();
  private readonly areas = new Map<string, Set<string>>();
  private readonly writeLog: { index: number; entity: string; field: string; after: Value }[] = [];
  private readonly queue: { time: number; seq: number; run: () => void | boolean; meta: Omit<TraceEvent, 'index' | 'time' | 'writes'> }[] = [];
  private readonly triggers = new Map<string, boolean>();
  private readonly order = new Map<string, number>();
  /** Stories: the entities each module or person has been told about or brought up first. */
  private readonly heard = new Map<string, Set<string>>();
  /** Entities some message has named. */
  private readonly named = new Set<string>();
  /** `party|entity.field` → the last value the party was told. */
  private readonly told = new Map<string, Value>();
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
    this.calculate();
    this.copyInitial();
    this.calculate();
    this.current.writes = [];
    this.commit();
    this.scheduleScenario();
    this.scheduleStories();
    this.settle();
    while (this.queue.length && this.queue[0].time <= this.until + 1e-9) {
      const next = this.queue.shift()!;
      this.now = next.time;
      this.current = { ...next.meta, index: this.views.length, time: next.time, writes: [] };
      // A delayed decision whose condition no longer holds does nothing: no event is recorded.
      if (next.run() === false) continue;
      this.calculate();
      this.commit();
      this.settle();
    }
    // The horizon is an event: constraints are checked once more at `until`, so an obligation whose
    // deadline passed after the last event (a train that never arrives) is still judged.
    this.now = this.until;
    this.current = { index: this.views.length, time: this.until, kind: 'end', label: 'horizon', writes: [] };
    this.commit();
    this.checkConstraints();
    this.checkMirrors();
    return {
      model: this.model, until: this.until, views: this.views, events: this.events, messages: this.messages,
      actions: this.actions, violations: this.violations, knowledgeViolations: this.knowledgeViolations,
      transitions: this.transitions, drifts: this.drifts, driftDecisions: this.driftDecisions, edges: this.edges, nodeMembers: this.nodeMembers, nodeOutlines: this.nodeOutlines, hops: this.hops, decisions: this.decisions, usage: this.usage, deviceNodes: this.deviceNodes,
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
      if (kind.located) fields.location = null;
      for (const field of kind.fields) if (field.state) fields[field.name] = null;
      this.state.set(instance.name, { id: instance.name, kind: kind.name, fields });
      for (const node of kind.nodes) this.deviceNodes.set(`${instance.name}.${node.name}`, { device: instance.name, name: node.name });
      if (kind.tag === 'node') this.nodes.add(instance.name);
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
      if (instance.in) set(instance.name, 'location', this.eval(instance.in, env));
    }
    for (const instance of model.instances) {
      const kind = model.kinds.get(instance.kind)!;
      const env: Env = { view: initial(), prev: this.state, vars: new Map(), self: instance.name };
      for (const field of kind.fields) {
        if (field.init && !isCalculated(field) && !instance.fields.some((f) => f.name === field.name)) set(instance.name, field.name, this.eval(field.init, env));
      }
    }
    for (const [area, members] of model.areas) {
      const ids = new Set<string>();
      for (const member of members) {
        const value = this.eval(member, { view: initial(), prev: this.state, vars: new Map() });
        if (!isRef(value)) throw new Error(`area ${area}: ${member.src} is not an instance or node`);
        ids.add(value.ref);
      }
      this.areas.set(area, ids);
    }
    for (const group of model.nodeGroups) {
      const members = group.members.map((e) => {
        const value = this.eval(e, { view: initial(), prev: this.state, vars: new Map() });
        const kind = isRef(value) ? this.model.kinds.get(this.state.get(value.ref)?.kind ?? '') : undefined;
        if (!isRef(value) || (kind?.tag !== 'node' && !this.deviceNodes.has(value.ref))) throw new Error(`map: ${e.src} in "${group.src}" is not a node`);
        if (this.memberOf.has(value.ref)) throw new Error(`map: ${value.ref} is in nodes ${this.memberOf.get(value.ref)} and ${group.name}`);
        this.memberOf.set(value.ref, group.name);
        return value.ref;
      });
      this.nodeMembers.set(group.name, members);
      this.nodes.add(group.name);
      if (group.outline) {
        const outline = this.eval(group.outline, { view: initial(), prev: this.state, vars: new Map() });
        if (!Array.isArray(outline) || !outline.every(isPoint)) throw new Error(`map: the outline of node ${group.name} is not a path`);
        this.nodeOutlines.set(group.name, outline as Point[]);
      }
    }
    for (const edge of model.edges) {
      const resolve = (e: Expr) => {
        if (e.k === 'name' && this.nodeMembers.has(e.name)) return e.name;
        const value = this.eval(e, { view: initial(), prev: this.state, vars: new Map() });
        if (!isRef(value) || (!this.state.has(value.ref) && !this.deviceNodes.has(value.ref))) throw new Error(`map: ${e.src} in "${edge.src}" is not a node or device`);
        if (this.memberOf.has(value.ref)) throw new Error(`map: ${value.ref} in "${edge.src}" is inside node ${this.memberOf.get(value.ref)}; use the node`);
        return value.ref;
      };
      const device = resolve(edge.by);
      if (this.model.kinds.get(this.state.get(device)?.kind ?? '')?.tag !== 'device') throw new Error(`map: ${edge.by.src} in "${edge.src}" is not a device`);
      for (const from of edge.from.map(resolve)) {
        for (const to of edge.to.map(resolve)) {
          this.nodes.add(from);
          this.nodes.add(to);
          const key = `${from}|${to}|${device}`;
          if (this.edgeKeys.has(key)) continue;
          this.edgeKeys.add(key);
          this.edges.push({ from, to, device });
        }
      }
    }
    for (const id of this.located(this.state)) {
      const at = this.state.get(id)!.fields.location ?? null;
      if (this.nodeOf(at)) this.lastAt.set(id, at);
    }
  }

  /** The map node a location stands for: a node itself, the group it is in, or the node its carrier is at. */
  private nodeOf(location: Value, depth = 0): string | null {
    if (!isRef(location) || depth > 8) return null;
    if (this.memberOf.has(location.ref)) return this.memberOf.get(location.ref)!;
    if (this.nodes.has(location.ref)) return location.ref;
    const entity = this.state.get(location.ref);
    if (entity && this.model.kinds.get(entity.kind)?.carries) return this.nodeOf(entity.fields.location ?? null, depth + 1);
    return null;
  }

  /** After a located thing's location was written: record a hop if it arrived at another node. */
  private recordHop(thing: string, device: string | undefined): void {
    const at = this.state.get(thing)?.fields.location ?? null;
    const to = this.nodeOf(at);
    if (!to) return;
    const previous = this.lastAt.get(thing);
    this.lastAt.set(thing, at);
    const from = previous === undefined ? null : this.nodeOf(previous);
    if (!from || from === to) return;
    this.hops.push({ thing, from, to, device: device ?? null, time: this.now, event: this.current!.index });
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
        this.schedule(from + k * every, { kind: 'arrival', label: `${part} arrives at ${show(place)}` }, () => {
          this.write(part, 'location', place);
          this.recordHop(part, undefined);
        });
      });
    }
    for (const rule of scenario.rules) {
      if (rule.trigger.t !== 'at') continue;
      const time = this.num(this.staticEval(rule.trigger.time));
      const every = rule.trigger.every ? this.num(this.staticEval(rule.trigger.every)) : 0;
      if (rule.trigger.every && every <= 0) throw new Error(`every ${show(every)}: the period must be positive`);
      for (let t = time; t <= this.until + 1e-9; t += every) {
        this.fire(rule, new Map(), undefined, t);
        if (!every) break;
      }
    }
  }

  // ------------------------------------------------------------ stories

  /** A story's messages follow each other a second apart, on its own clock; `wait` lets time pass. */
  private scheduleStories(): void {
    for (const story of this.model.scenario.stories) {
      const start = this.num(this.staticEval(story.start));
      const every = story.every ? this.num(this.staticEval(story.every)) : 0;
      if (story.every && every <= 0) throw new Error(`story ${story.name}: every ${show(every)}: the period must be positive`);
      for (let again = start; again <= this.until + 1e-9; again += every) {
        let time = again;
        let born: Extract<StoryLine, { l: 'new' }>[] = [];
        for (const line of story.lines) {
          if (line.l === 'wait') time += this.num(this.staticEval(line.over));
          else if (line.l === 'new') born.push(line);
          else {
            this.tell(line, born, time);
            born = [];
            time += 1;
          }
        }
        // After the last message there is no next one to come with: it happens on its own.
        const last = born;
        if (last.length) {
          const { kind } = last[0].instance;
          const owner = this.ownerOf(kind, this.model.kinds.get(kind)?.fields[0]?.name ?? '');
          this.schedule(time, { kind: 'decision', label: `new ${last.map((l) => l.instance.name).join(', ')}`, module: owner }, () => {
            const problems: string[] = [];
            this.bringIn(last, problems);
            if (problems.length) this.knowledgeViolations.push({ module: owner ?? story.name, rule: story.name, time: this.now, event: this.current!.index, problems });
          });
        }
        if (!every) break;
      }
    }
  }

  /** Things written in a story come into being. */
  private bringIn(born: Extract<StoryLine, { l: 'new' }>[], problems: string[]): void {
    for (const { instance } of born) {
      if (this.state.has(instance.name)) { problems.push(`${instance.name} already exists`); continue; }
      const step = { s: 'create' as const, kind: instance.kind, name: instance.name, fields: instance.fields, at: instance.loc, src: `${instance.kind} ${instance.name}` };
      this.create(step, this.live(), undefined, problems);
      for (const w of this.current!.writes) if (w.entity === instance.name) w.module = this.ownerOf(instance.kind, w.field);
      for (const field of this.model.kinds.get(instance.kind)?.fields ?? []) {
        if (field.init && !isCalculated(field) && !instance.fields.some((f) => f.name === field.name)) this.checkFormula(instance.name, field.name);
      }
    }
  }

  /** One message of a story. What it changes follows from the system file (`on Message`, `from Message`). */
  private tell(line: Extract<StoryLine, { l: 'message' }>, born: Extract<StoryLine, { l: 'new' }>[], time: number): void {
    const { model } = this;
    const { from, to, message: type } = line;
    const meta: Omit<TraceEvent, 'index' | 'time' | 'writes'> = {
      kind: 'message', label: line.src, module: model.modules.has(from) ? from : undefined, device: model.modules.has(from) ? undefined : from, to: [...to],
    };
    this.schedule(time, meta, () => {
      const problems: string[] = [];
      this.bringIn(born, problems);
      const def = model.messages.get(type);
      const payload: Record<string, Value> = {};
      const ctx: Ctx | undefined = model.modules.has(from) ? { module: from, reads: [], literals: new Set() } : undefined;
      const quoted: Ctx | undefined = ctx && { module: from, reads: [], literals: new Set() };
      line.values.forEach((value, k) => { payload[def?.fields[k]?.name ?? `value${k + 1}`] = this.workOut(value, undefined, quoted); });
      // `LampStock.availability` in the line: show what it was at that moment.
      line.values.forEach((value, k) => {
        if (value.k === 'member') this.current!.label = this.current!.label.replace(value.src, `${value.src} = ${this.show(payload[def?.fields[k]?.name ?? `value${k + 1}`])}`);
      });
      this.current!.message = this.messages.length;
      for (const receiver of to) {
        this.messages.push({ id: this.messages.length, from, to: receiver, type, payload, sent: this.current!.index, time: this.now });
      }
      // What comes into being with a message is known to everyone who takes part in it.
      for (const { instance } of born) for (const field of instance.fields) for (const party of [from, ...to]) this.told.set(`${party}|${instance.name}.${field.name}`, this.state.get(instance.name)!.fields[field.name] ?? null);
      // What the line itself looks up counts as read, unless somebody told the sender.
      const lookedUp = (quoted?.reads ?? []).filter((read) => !this.told.has(`${from}|${read.entity}.${read.field}`));
      this.judgeTelling(from, to, type, payload, ctx, problems);
      for (const read of lookedUp) if (!ctx!.reads.some((r) => r.entity === read.entity && r.field === read.field)) ctx!.reads.push(read);
      this.keep(type, payload, [from, ...to]);
      // Told to a device, it is done (a line that does not fit the action does nothing; the static checks say why).
      if (def?.device && line.values.length === def.fields.length) for (const receiver of to) {
        if (this.state.get(receiver)?.kind === def.device) this.command(receiver, type, def.fields.map((f) => payload[f.name] ?? null), ctx?.module);
      }
      if (ctx) this.checkKnowledge({ src: line.src } as Rule, ctx, problems);
      else if (problems.length) this.knowledgeViolations.push({ module: from, rule: line.src, time: this.now, event: this.current!.index, problems });
    });
  }

  private ownerOf(kind: string, field: string): string | undefined {
    const owner = itemFor(this.model, kind, field)?.owner;
    return owner && this.model.modules.has(owner) ? owner : undefined;
  }

  /**
   * Could the sender say this? It may name a thing it was told about, brought up first, or looks up
   * (`reads`); and what it says about a thing's recorded facts must be what the record says.
   */
  private judgeTelling(from: string, to: string[], type: string, payload: Record<string, Value>, ctx: Ctx | undefined, problems: string[]): void {
    const heard = (party: string) => {
      if (!this.heard.has(party)) this.heard.set(party, new Set());
      return this.heard.get(party)!;
    };
    const needs = ctx ? this.model.modules.get(ctx.module)!.reads : [];
    const looksUp = (kind: string, field?: string) => needs.some((item) => this.model.knowledge.get(item)?.facts.some((f) =>
      isSubtype(this.model, kind, f.kind) && (!field || !f.field || f.field === field)));
    const writes = (kind: string) => this.model.kinds.get(kind)!.fields.some((f) => this.ownerOf(kind, f.name) === from);
    const things = this.things(payload);
    for (const id of things) {
      if (id !== from && this.named.has(id) && !heard(from).has(id) && !looksUp(this.state.get(id)!.kind) && !writes(this.state.get(id)!.kind)) problems.push(`names ${id}, which nobody told ${from} about`);
      this.named.add(id);
      for (const party of [from, ...to]) heard(party).add(id);
    }
    // Sending a whole thing (`order: Order`, not `id Order`) takes reading what is in it; its status is not part of that.
    if (ctx) for (const { name, type: carried } of this.model.messages.get(type)?.fields ?? []) {
      const value = payload[name];
      if (carried.t !== 'named' || !isRef(value) || !this.state.has(value.ref)) continue;
      const whole = this.state.get(value.ref)!;
      for (const field of this.model.kinds.get(whole.kind)!.fields) {
        if (field.lifecycle || this.ownerOf(whole.kind, field.name) === from) continue;
        // Nor does what it was told, or wrote itself, as long as that still holds.
        const known = this.told.get(`${from}|${value.ref}.${field.name}`);
        if (known !== undefined && deepEqual(known, whole.fields[field.name] ?? null)) continue;
        ctx.reads.push({ entity: value.ref, kind: whole.kind, field: field.name, value: whole.fields[field.name] ?? null });
      }
    }
    // What it says may also be on record with something about that thing (an order's payment), in the
    // message's own domain or in one whose types it uses (`stock: Availability`: the stock count).
    const uses = (this.model.messages.get(type)?.fields ?? []).map((f) => refersTo(f.type)).filter((name) => this.model.types.has(name));
    const domains = [...this.model.domains.values()].filter((d) => d.messages.has(type) || uses.some((name) => d.names.has(name)));
    const records = domains.flatMap((d) => [...d.names]).filter((kind) => this.model.kinds.has(kind)).map((kind) => this.subjectOf(things, kind)).filter((id) => id !== undefined);
    for (const id of new Set([...things, ...records])) {
      const kind = this.model.kinds.get(this.state.get(id)!.kind);
      for (const [name, said] of Object.entries(payload)) {
        const field = kind?.fields.find((f) => f.name === name);
        if (!field || (isRef(said) && !things.includes(id))) continue; // the id that leads to the record says nothing about it
        // Said of the thing it names (a sick leave's last day), not of another record with such a field (the employer's).
        if (!things.includes(id) && things.some((thing) => this.model.kinds.get(this.state.get(thing)!.kind)?.fields.some((f) => f.name === name))) continue;
        if (!field.from?.includes(type)) {
          const kept = this.state.get(id)!.fields[name] ?? null;
          const actual = isMotion(kept) ? motionValue(kept.motion, this.now) : kept;
          if (!deepEqual(said, actual)) problems.push(`says ${id}.${name} is ${this.show(said)}; the record says ${this.show(actual)}`);
          const owns = this.ownerOf(kind!.name, name) === from;
          if (ctx && (owns || looksUp(kind!.name, name) || !this.told.has(`${from}|${id}.${name}`))) ctx.reads.push({ entity: id, kind: kind!.name, field: name, value: actual });
        }
        for (const party of to) this.told.set(`${party}|${id}.${name}`, said);
      }
    }
  }

  /** The things a message names. */
  private things(payload: Record<string, Value>): string[] {
    return Object.values(payload).filter(isRef).map((v) => v.ref).filter((id) => this.state.has(id));
  }

  /** Which `kind` a message is about: one it names, one that thing refers to, or one that refers to them (see `isAbout`). */
  private subjectOf(named: string[], kind: string): string | undefined {
    const links = (id: string) => {
      const entity = this.state.get(id)!;
      return this.model.kinds.get(entity.kind)!.fields.filter((f) => this.model.kinds.has(refersTo(f.type)))
        .map((f) => entity.fields[f.name]).filter(isRef).map((v) => v.ref).filter((ref) => this.state.has(ref));
    };
    const linked = named.flatMap(links);
    const direct = [...named, ...linked].find((id) => this.state.get(id)!.kind === kind);
    if (direct) return direct;
    const all = [...this.state].filter(([, entity]) => entity.kind === kind).map(([id]) => id).reverse(); // newest first
    for (const near of [named, linked]) {
      const found = all.find((id) => links(id).some((to) => near.includes(to)));
      if (found) return found;
    }
    return undefined;
  }

  /**
   * Records what a message says: fields declared `from` it, and lifecycles that move `on` it. Several
   * modules can each keep their own copy of what one message says; who does not take part keeps nothing.
   */
  private keep(type: string, payload: Record<string, Value>, parties: string[]): void {
    const def = this.model.messages.get(type);
    if (!def) return;
    const named = this.things(payload);
    const subject = (kind: string) => this.subjectOf(named, kind);
    for (const kind of this.model.kinds.values()) for (const field of kind.fields) for (const source of field.from ?? []) {
      const id = source === type ? subject(kind.name) : undefined;
      const owner = this.ownerOf(kind.name, field.name);
      if (!id || (owner && !parties.includes(owner))) continue;
      const before = this.state.get(id)!.fields[field.name] ?? null;
      const name = carries(this.model, def, field)[0];
      const value = payload[name] ?? null;
      // Told the whole thing (`record: PatientRecord`), there is nothing to look up; told which one (`id`), there is.
      const whole = def.fields.find((f) => f.name === name)?.type.t === 'named';
      const said = whole ? this.copyOf(field.type, value) : this.copied(field.type, value, id, kind.name, field.name);
      this.write(id, field.name, field.type.t === 'list' ? [...(Array.isArray(before) ? before : []), said] : said, owner);
    }
    for (const lifecycle of this.model.lifecycles.values()) {
      const moves = lifecycle.transitions.filter((t) => 'on' in t.cause && t.cause.on === type);
      const id = moves.length ? subject(lifecycle.kind) : undefined;
      if (!id) continue;
      const before = this.state.get(id)!.fields[lifecycle.field] ?? null;
      const move = moves.find((t) => t.from === before);
      const module = this.ownerOf(lifecycle.kind, lifecycle.field);
      // Checked, never repaired: a message in the wrong state still moves it, and the run says so.
      const target = (move ?? moves[0]).to;
      this.transitions.push({
        lifecycle: `${lifecycle.kind}.${lifecycle.field}`, entity: id, from: before, to: target, module, rule: type, time: this.now, event: this.current!.index,
        problems: move ? [] : [`${type} while ${show(before)}; expected ${[...new Set(moves.map((t) => t.from))].join(' or ')}`],
      });
      this.write(id, lifecycle.field, target, module);
    }
  }

  private staticEval(expr: Expr): Value {
    return this.eval(expr, { view: this.views[this.views.length - 1] ?? { index: 0, time: 0, state: this.state }, prev: this.state, vars: new Map() });
  }

  // ------------------------------------------------------------ events and state

  private schedule(time: number, meta: Omit<TraceEvent, 'index' | 'time' | 'writes'>, run: () => void | boolean): void {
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

  /** Works out the calculated fields again, until none changes (one may use another, also of another thing). */
  private calculate(): void {
    const fields = [...this.model.kinds.values()].flatMap((kind) => kind.fields.filter(isCalculated).map((field) => ({ kind: kind.name, field })));
    if (!fields.length) return;
    const before = new Map([...this.state].map(([id, entity]) => [id, entity]));
    const written = this.current!.writes.length;
    const logged = this.writeLog.length;
    for (let round = 0; ; round++) {
      const seen = this.current!.writes.length;
      for (const { kind, field } of fields) for (const entity of [...this.state.values()]) {
        if (entity.kind === kind) this.write(entity.id, field.name, this.workOut(field.init!, entity.id));
      }
      if (this.current!.writes.length === seen) break;
      if (round > fields.length * this.state.size) throw new EvalError(`${fields.map((f) => `${f.kind}.${f.field.name}`).join(', ')}: calculated from each other without end`);
    }
    // Only the outcome is recorded, not the rounds.
    const changed = new Map(this.current!.writes.splice(written).map((w) => [`${w.entity}.${w.field}`, w]));
    this.writeLog.splice(logged);
    for (const { entity: id, field } of changed.values()) {
      const was = before.get(id)!.fields[field] ?? null;
      const after = this.state.get(id)!.fields[field] ?? null;
      if (deepEqual(was, after)) continue;
      this.current!.writes.push({ entity: id, field, before: was, after });
      this.writeLog.push({ index: this.current!.index, entity: id, field, after });
      this.checkFormula(id, field);
    }
  }

  /** Whoever writes a field works out its formula, and has to know what the formula reads. */
  private checkFormula(id: string, name: string): void {
    const { kind } = this.state.get(id)!;
    const init = this.model.kinds.get(kind)!.fields.find((f) => f.name === name)?.init;
    const module = this.ownerOf(kind, name);
    if (!init || !module || !this.model.flows.length) return;
    const ctx: Ctx = { module, reads: [], literals: new Set() };
    this.workOut(init, id, ctx);
    this.checkKnowledge({ src: `${kind}.${name} = ${init.src}` } as Rule, ctx, []);
  }

  /**
   * `items: list Product from AddToCart` (not `id Product`) keeps the product itself, as it is at that
   * moment. Whoever writes the field looks it up, and has to know what is in it.
   */
  private copied(type: FieldDecl['type'], said: Value, id: string, kind: string, name: string): Value {
    const copy = this.copyOf(type, said);
    if (copy === said) return said;
    const thing = this.state.get((copy as { ref: string }).ref)!;
    const module = this.ownerOf(kind, name);
    if (module) {
      const reads = Object.entries(thing.fields).filter(([field]) => this.ownerOf(thing.kind, field) !== module)
        .map(([field, value]) => ({ entity: thing.id, kind: thing.kind, field, value }));
      this.checkKnowledge({ src: `${id}.${name} keeps ${thing.id}` } as Rule, { module, reads, literals: new Set() }, []);
    }
    return copy;
  }

  /** The thing as it is now, if the type asks for the thing itself; a copy stays the copy it is. */
  private copyOf(type: FieldDecl['type'], said: Value): Value {
    const one = type.t === 'list' ? type.of : type;
    const thing = one.t === 'named' && isRef(said) && !said.copy ? this.state.get(said.ref) : undefined;
    return thing ? { ref: thing.id, copy: { ...thing.fields } } : said;
  }

  /** What a scenario puts into such a field at the start is copied too, as it is at the start. */
  private copyInitial(): void {
    for (const [id, entity] of [...this.state]) for (const field of this.model.kinds.get(entity.kind)?.fields ?? []) {
      const value = entity.fields[field.name];
      if (!field.from || value === undefined) continue;
      this.write(id, field.name, Array.isArray(value) ? value.map((v) => this.copyOf(field.type, v)) : this.copyOf(field.type, value));
    }
  }

  /** None when it cannot be worked out (a number it needs was never given, a misspelled name); the static checks say why. */
  private workOut(e: Expr, self?: string, ctx?: Ctx): Value {
    try {
      return this.eval(e, { ...this.live(new Map(), self), ctx });
    } catch (error) {
      if (error instanceof EvalError) return null;
      throw error;
    }
  }

  private commit(): void {
    const event = this.current!;
    this.views.push({ index: event.index, time: event.time, state: new Map(this.state) });
    this.events.push(event);
  }

  private write(id: string, field: string, value: Value, module?: string): void {
    const entity = this.state.get(id);
    if (!entity) throw new Error(`write to unknown ${id}`);
    const before = entity.fields[field] ?? null;
    if (deepEqual(before, value)) return;
    this.state.set(id, { ...entity, fields: { ...entity.fields, [field]: value } });
    this.current!.writes.push(module ? { entity: id, field, before, after: value, module } : { entity: id, field, before, after: value });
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
    this.checkMirrors();
    const env = this.latest();
    for (const rule of this.model.scenario.rules) {
      if (rule.trigger.t === 'when') this.evaluateTrigger(rule, env, undefined);
    }
    for (const entity of env.view.state.values()) {
      const kind = this.model.kinds.get(entity.kind);
      for (const rule of kind?.rules ?? []) this.evaluateTrigger(rule, env, entity.id);
    }
  }

  private located(state: State): string[] {
    return [...state.values()].filter((e) => isLocated(this.model, e.kind)).map((e) => e.id);
  }

  /**
   * What a free variable of a condition ranges over: the entities of a kind when the condition says
   * `$x is Kind` (as one of its top-level `and` terms), otherwise the located entities.
   */
  private domain(cond: Expr, name: string, state: State): string[] {
    const kind = typeOf(cond, name);
    if (!kind) return this.located(state);
    return [...state.values()].filter((e) => isSubtype(this.model, e.kind, kind)).map((e) => e.id);
  }

  private evaluateTrigger(rule: Rule, base: Env, self: string | undefined): void {
    if (rule.trigger.t !== 'when') return;
    const cond = rule.trigger.cond;
    const free = [...freeVars(cond)];
    const bindings: Map<string, Value>[] = [new Map()];
    for (const name of free) {
      const next: Map<string, Value>[] = [];
      for (const binding of bindings) for (const id of this.domain(cond, name, base.view.state)) next.push(new Map([...binding, [name, ref(id)]]));
      bindings.splice(0, bindings.length, ...next);
    }
    for (const vars of bindings) {
      const key = `${rule.at.line}:${rule.at.column}|${self ?? ''}|${[...vars.values()].map((v) => show(v)).join(',')}`;
      const ctx: Ctx | undefined = isModule(rule.module) ? { module: rule.module!, reads: [], literals: new Set() } : undefined;
      const truth = this.truthy(this.eval(cond, { ...base, vars, self, ctx }));
      const before = this.triggers.get(key) ?? false;
      this.triggers.set(key, truth);
      if (truth && !before) this.fire(rule, vars, self, undefined, ctx);
    }
  }

  /** Schedule a rule's body (a decision on behalf of a module, or device physics). */
  private fire(rule: Rule, vars: Map<string, Value>, self: string | undefined, at?: number, triggerCtx?: Ctx, guard?: Expr): void {
    const delay = rule.delay ? this.num(this.staticEval(rule.delay)) : 0;
    const time = (at ?? this.now) + delay;
    const cause = this.current?.index;
    const step = rule.src.replace(/^\w+(\.\w+)?(\[\w+\])?:\s*/, '');
    const label = rule.module ? (rule.decision ? `${rule.decision} · ${step}` : step) : `${self}: ${rule.src}`;
    const kind = rule.module === 'world' ? 'disturbance' : rule.module ? 'decision' : 'physics';
    this.schedule(time, { kind, label, module: isModule(rule.module) ? rule.module : undefined, device: self, cause }, () => {
      const ctx: Ctx | undefined = isModule(rule.module)
        ? { module: rule.module!, reads: [...(triggerCtx?.reads ?? [])], literals: new Set(triggerCtx?.literals ?? []), rule }
        : undefined;
      if (guard) {
        // `on Message when condition after d`: the module decides d after hearing the message, on
        // what is true then. Free variables of the condition range over located entities.
        const env = this.live(vars, self, ctx);
        const binding = this.bindings(guard, vars, this.state).find((b) => this.truthy(this.eval(guard, { ...env, vars: b })));
        if (!binding) return false;
        vars = binding;
      }
      if (rule.module && rule.decision) {
        const key = `${rule.module}.${rule.decision}`;
        this.decisions.set(key, (this.decisions.get(key) ?? 0) + 1);
      }
      const problems: string[] = [];
      this.exec(rule.body, 0, this.live(vars, self, ctx), problems, () => {});
      if (ctx) {
        this.checkKnowledge(rule, ctx, problems);
        this.checkDriftReads(rule, ctx);
      }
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
          if (isRef(target) && this.isLocated(target.ref)) {
            const to = this.eval(step.to, live);
            if (!isRef(to)) throw new EvalError(`${step.src}: destination is not a location`);
            const path = step.along ? (this.eval(step.along, live) as Point[]) : [this.pointOf(target, live), this.pointOf(to, live)];
            if (path.some((p) => !isPoint(p))) throw new EvalError(`${step.src}: no path`);
            const transit = `${env.self ?? 'world'}~${++this.transits}`;
            const before = this.state.get(target.ref)!.fields.location ?? null;
            this.state.set(transit, { id: transit, kind: 'Transit', fields: { device: env.self ? ref(env.self) : null, from: before, to, motion: null } });
            this.write(transit, 'motion', { motion: { points: path, t0: this.now, t1: roundTime(this.now + d) } });
            this.write(target.ref, 'location', ref(transit));
            this.continueAt(d, env, `${target.ref} reaches ${to.ref}`, () => {
              this.write(target.ref, 'location', to);
              this.recordHop(target.ref, env.self);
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
          if (env.ctx) this.checkWrite(env.ctx, slot.entity, slot.field, problems, step.src);
          const lifecycle = this.lifecycleOf(slot.entity, slot.field);
          if (lifecycle) this.checkTransition(lifecycle, slot.entity, value, env.ctx);
          this.write(slot.entity, slot.field, slot.update(value), env.ctx?.module);
          if (slot.field === 'location' && this.isLocated(slot.entity)) this.recordHop(slot.entity, env.self);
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
        case 'emit': {
          const payload: Record<string, Value> = {};
          for (const arg of step.args) payload[arg.name] = this.eval(arg.value, live);
          if (env.ctx || !env.self) problems.push(`emits ${step.message}; only devices and nodes emit signals`);
          else this.emit(env.self, step.message, payload);
          break;
        }
        case 'create': {
          this.create(step, live, env.ctx, problems);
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

  /**
   * A decision brings a new entity into being. Its given fields (and its location, with `in`) are
   * writes by the deciding module, checked like any other; the rest start at their defaults.
   */
  private create(step: Extract<Step, { s: 'create' }>, env: Env, ctx: Ctx | undefined, problems: string[]): void {
    const kind = this.model.kinds.get(step.kind);
    if (!kind) throw new EvalError(`${step.src}: unknown kind ${step.kind}`);
    let name = step.name ?? '';
    if (!step.name) for (let n = 1; !name || this.state.has(name) || this.model.created.has(name); n++) name = `${kind.name}${n}`;
    if (this.state.has(name)) throw new EvalError(`${step.src}: ${name} already exists`);
    const values = step.fields.map((f) => [f.name, this.eval(f.value, env)] as const);
    const location = step.in ? this.eval(step.in, env) : null;
    if (ctx) {
      for (const [field] of values) this.checkWrite(ctx, name, field, problems, step.src, step.kind);
      if (step.in) this.checkWrite(ctx, name, 'location', problems, step.src, step.kind);
      const owned = (this.model.modules.get(ctx.module)?.writes ?? []).some((item) =>
        this.model.knowledge.get(item)?.facts.some((fact) => isSubtype(this.model, step.kind, fact.kind)));
      if (!owned) problems.push(`creates ${name} (${step.kind}), outside the knowledge it writes (${step.src})`);
    }
    this.order.set(name, this.order.size);
    this.state.set(name, { id: name, kind: kind.name, fields: {} });
    if (kind.located) this.write(name, 'location', location, step.in ? ctx?.module : undefined);
    for (const [field, value] of values) {
      const decl = kind.fields.find((f) => f.name === field);
      const keep = (v: Value) => (decl?.from ? this.copied(decl.type, v, name, kind.name, field) : v);
      this.write(name, field, Array.isArray(value) ? value.map(keep) : keep(value), ctx?.module);
    }
    for (const field of kind.fields) {
      if (isCalculated(field) || values.some(([name]) => name === field.name)) continue;
      this.write(name, field.name, field.init ? this.workOut(field.init, name) : null);
    }
    if (kind.located && this.nodeOf(location)) this.lastAt.set(name, location);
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

  private send(from: string, to: string, type: string, payload: Record<string, Value>, emitter?: string): void {
    const record: MessageRecord = { id: this.messages.length, from, to, type, payload, sent: this.current!.index, time: this.now, emitter };
    this.messages.push(record);
    const label = `${emitter ?? from} -> ${type}(${Object.entries(payload).map(([k, v]) => `${k}: ${this.show(v)}`).join(', ')}) -> ${to}`;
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
        if (!matches) continue;
        const guard = rule.trigger.when;
        if (!guard) {
          this.fire(rule, vars, undefined, undefined, ctx);
          continue;
        }
        if (rule.delay) {
          this.fire(rule, vars, undefined, undefined, ctx, guard);
          continue;
        }
        // `on Message(…) when condition`: the condition is read by the module; its free variables
        // not bound by the message range over located entities, as in `when` triggers.
        for (const binding of this.bindings(guard, vars, env.view.state)) {
          const guardCtx: Ctx = { module: to, reads: [...ctx.reads], literals: new Set(ctx.literals) };
          if (this.truthy(this.eval(guard, { ...env, vars: binding, ctx: guardCtx }))) this.fire(rule, binding, undefined, undefined, guardCtx);
        }
      }
    });
  }

  /** A device or node emits a signal: every module wired to it (within its area, if given) receives it. */
  private emit(emitter: string, type: string, payload: Record<string, Value>): void {
    for (const module of this.model.modules.values()) {
      if (!module.receives.includes(type)) continue;
      const area = module.receiveAreas[type];
      if (area && !this.within(emitter, area)) continue;
      this.send('world', module.name, type, payload, emitter);
    }
  }

  /** Every binding of an expression's free variables (beyond those given) to located entities. */
  private bindings(e: Expr, given: Map<string, Value>, state: State): Map<string, Value>[] {
    let out: Map<string, Value>[] = [new Map(given)];
    for (const name of freeVars(e)) {
      if (given.has(name)) continue;
      out = out.flatMap((binding) => this.domain(e, name, state).map((id) => new Map([...binding, [name, ref(id)]])));
    }
    return out;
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

  private isLocated(id: string): boolean {
    const entity = this.state.get(id);
    return Boolean(entity && isLocated(this.model, entity.kind));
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

  private show(v: Value): string {
    return show(v, this.model.keyFields);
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
          return `${e.src}: ${this.show(this.eval(e.left, env))} ${e.op} ${this.show(this.eval(e.right, env))} is false`;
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
          return at ? `${this.explain(e.e, { ...at, vars: env.vars, self: env.self })} (at ${this.show(at.view.time)}s)` : `${e.src}: never`;
        }
        case 'prefix':
          return `${this.show(this.eval(e.left, env))} is not a prefix of ${this.show(this.eval(e.right, env))}`;
        case 'is':
          return `${e.e.src} = ${this.show(this.eval(e.e, env))} is not ${e.type}`;
        case 'call':
          if (e.fn === 'edge') {
            const [from, to, device] = e.args.map((arg) => this.show(this.eval(arg, env)));
            return `no edge ${from} -> ${to} by ${device} in the map`;
          }
          if (e.fn === 'continuous') {
            return `${e.args[0].src} jumped from ${this.show(this.eval(e.args[0], { ...env, view: { ...env.view, state: env.prev } }))} to ${this.show(this.eval(e.args[0], env))}`;
          }
          return `${e.src} is false`;
        default:
          return `${e.src} is false`;
      }
    } catch (error) {
      return `${e.src}: ${(error as Error).message}`;
    }
  }

  // ------------------------------------------------------------ copies and drift

  /** After each event: compare every `mirrors` copy with the world; open and close drifts. */
  private checkMirrors(): void {
    const env = this.latest();
    const moment: Moment = { moment: env.view.index, time: env.view.time };
    const current = new Map<string, Omit<Drift, 'start'>>();
    for (const entity of env.view.state.values()) {
      for (const field of this.model.kinds.get(entity.kind)?.fields ?? []) {
        if (!field.mirrors) continue;
        const value = entity.fields[field.name] ?? null;
        const compare = (believed: Value, actual: Value, key?: string) => {
          if (believed === null || this.agrees(believed, actual, env.view.state)) return;
          current.set(`${entity.id}.${field.name}[${key ?? ''}]`, { entity: entity.id, field: field.name, key, believed, actual });
        };
        const world = (key?: string) => {
          const vars = new Map<string, Value>(key === undefined ? [] : [['key', ref(key)]]);
          return this.eval(field.mirrors!, { ...env, vars, self: entity.id, ctx: undefined });
        };
        if (field.type.t === 'map' && isObject(value) && !isRef(value)) {
          for (const [key, believed] of Object.entries(value)) compare(believed, world(key), key);
        } else compare(value, world());
      }
    }
    for (const [id, drift] of current) {
      this.driftNow.set(id, drift.actual);
      const open = this.openDrifts.get(id);
      // One drift while the copy keeps the same wrong value; `actual` is where the world first differed.
      if (open && deepEqual(open.believed, drift.believed)) continue;
      if (open) open.end = moment;
      const next: Drift = { ...drift, start: moment };
      this.openDrifts.set(id, next);
      this.drifts.push(next);
    }
    for (const [id, open] of this.openDrifts) {
      if (current.has(id)) continue;
      open.end = moment;
      this.openDrifts.delete(id);
      this.driftNow.delete(id);
      // A copy kept by the signal of the same change (put down, then told) never disagreed for any
      // time; it is not a drift unless a decision read it in between.
      if (open.end.time === open.start.time && !open.read) this.drifts.splice(this.drifts.indexOf(open), 1);
    }
  }

  /**
   * Does a copy agree with the world? Equal values agree. A copy cannot see inside a move: while a
   * device moves a thing (a transit, or the thing carried by it), believing where the move started or
   * where it goes agrees, and so does believing the device itself.
   */
  private agrees(believed: Value, actual: Value, state: State): boolean {
    if (deepEqual(believed, actual)) return true;
    if (!isRef(actual)) return false;
    const holder = state.get(actual.ref);
    if (!holder) return false;
    if (holder.kind === 'Transit') {
      const { device, from, to } = holder.fields;
      return [device, from, to].some((v) => v != null && deepEqual(v, believed));
    }
    if (this.model.kinds.get(holder.kind)?.tag !== 'device') return false;
    const running = this.actions.filter((a) => a.device === holder.id && !a.end);
    return running.some((a) => Object.values(a.args).some((v) => deepEqual(v, believed)));
  }

  /**
   * A decision that read a copy while it drifted: record which entries were wrong. Only steps that
   * play a declared decision count; bookkeeping (a copy kept from signals) reads an entry to update it.
   */
  private checkDriftReads(rule: Rule, ctx: Ctx): void {
    if (!rule.decision) return;
    const drifts: string[] = [];
    for (const read of ctx.reads) {
      for (const [id, open] of this.openDrifts) {
        if (open.entity !== read.entity || open.field !== read.field) continue;
        if (read.key !== undefined && open.key !== undefined && read.key !== open.key) continue;
        open.read = true;
        const text = `${open.entity}.${open.field}${open.key ? `[${open.key}]` : ''} = ${this.show(open.believed)}, modelled world: ${this.show(this.driftNow.get(id) ?? open.actual)}`;
        if (!drifts.includes(text)) drifts.push(text);
      }
    }
    if (drifts.length) this.driftDecisions.push({ module: ctx.module, rule: rule.src, time: this.now, event: this.current!.index, drifts });
  }

  // ------------------------------------------------------------ lifecycles

  private lifecycleOf(entity: string, field: string): LifecycleDef | undefined {
    const kind = this.state.get(entity)?.kind;
    if (!kind) return undefined;
    return [...this.model.lifecycles.values()].find((l) => l.field === field && isSubtype(this.model, kind, l.kind));
  }

  /** Check a lifecycle write against the declared transitions, before it happens. */
  private checkTransition(lifecycle: LifecycleDef, entity: string, to: Value, ctx: Ctx | undefined): void {
    const from = this.state.get(entity)!.fields[lifecycle.field] ?? null;
    if (deepEqual(from, to)) return;
    const name = `${lifecycle.kind}.${lifecycle.field}`;
    const problems: string[] = [];
    const transition = lifecycle.transitions.find((t) => t.from === from && t.to === to);
    const rule = ctx?.rule;
    const record: TransitionRecord = {
      lifecycle: name, entity, from, to, module: ctx?.module, decision: rule?.decision, rule: rule?.src,
      time: this.now, event: this.current!.index, problems,
    };
    this.transitions.push(record);
    if (!transition) {
      problems.push(`${show(from)} -> ${show(to)} is not a transition of ${name}`);
      return;
    }
    // Guards and conditions are evaluated by the runtime, not read by the module: no knowledge context.
    const env = this.live(new Map(), entity);
    const holds = (e: Expr) => {
      try {
        return this.truthy(this.eval(e, env));
      } catch (error) {
        problems.push(`${e.src}: ${(error as Error).message}`);
        return true;
      }
    };
    const cause = transition.cause;
    if ('by' in cause) {
      const { module, decision } = cause.by;
      if (ctx?.module !== module || rule?.decision !== decision) {
        const actual = ctx ? (rule?.decision ? `${ctx.module}.${rule.decision}` : `a ${ctx.module} step that plays no decision`) : 'the world';
        problems.push(`${transition.from} -> ${transition.to} by ${module}.${decision}: made by ${actual}`);
      }
    } else if ('on' in cause) {
      if (rule?.trigger.t !== 'on' || rule.trigger.message !== cause.on) problems.push(`${transition.from} -> ${transition.to} on ${cause.on}: not made on ${cause.on}`);
    } else if (!holds(cause.when)) {
      problems.push(`${transition.from} -> ${transition.to} when: ${this.explain(cause.when, env)}`);
    }
    if (transition.guard && !holds(transition.guard)) problems.push(`guard failed: ${this.explain(transition.guard, env)}`);
  }

  // ------------------------------------------------------------ knowledge checks

  private checkWrite(ctx: Ctx, entity: string, field: string, problems: string[], src: string, kindName?: string): void {
    const kind = kindName ?? this.state.get(entity)?.kind ?? '';
    const owned = this.model.modules.get(ctx.module)?.writes ?? [];
    const ok = owned.some((item) => this.model.knowledge.get(item)?.facts.some((fact) =>
      isSubtype(this.model, kind, fact.kind) && (!fact.field || fact.field === field)));
    if (!ok) problems.push(`writes ${entity}.${field} (${kind}), outside the knowledge it writes (${src})`);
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
    if (fact.area && read.field === 'location' && read.value !== null) return isRef(read.value) && this.within(read.value.ref, fact.area);
    return true;
  }

  private checkKnowledge(rule: Rule, ctx: Ctx, problems: string[]): void {
    const { model } = this;
    const items = moduleItems(model, ctx.module);
    const used = this.usage.used.get(ctx.module) ?? new Map<string, Set<string>>();
    this.usage.used.set(ctx.module, used);
    for (const read of ctx.reads) {
      const item = items.find((name) => model.knowledge.get(name)?.facts.some((fact) => this.factMatches(fact, read)));
      const fact = `${read.kind}.${read.field}${read.field === 'location' ? ` = ${show(read.value)}` : ''}`;
      const reads = (this.current!.reads ??= []);
      const holder = item ?? [...model.knowledge.values()].find((k) => k.facts.some((f) => this.factMatches(f, read)))?.name;
      if (!reads.some((r) => r.item === holder && r.fact === fact && r.module === ctx.module)) reads.push({ item: holder, fact, outside: !item, module: ctx.module });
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
      if (entity && model.kinds.get(entity.kind)?.tag !== 'node' && model.kinds.get(entity.kind)?.tag !== 'device') {
        if (!typeKnown(model, known, entity.kind)) problems.push(`names ${literal} (${entity.kind}), which it has no knowledge about`);
        continue;
      }
      if (entity?.kind && model.kinds.get(entity.kind)?.tag === 'device') continue;
      // A node: it must lie in an area the module knows positions in, or knows the map of (a fact on
      // the node's kind: `Node within storage`). Device nodes are of their device's kind.
      const nodeKind = entity?.kind ?? this.state.get(this.deviceNodes.get(literal)?.device ?? '')?.kind ?? '';
      const covers = (f: { kind: string; field?: string; area?: string }) =>
        (f.field === 'location' || (!f.field && (f.kind === 'Node' || isSubtype(model, nodeKind, f.kind))))
        && (!f.area || this.within(literal, f.area));
      // Prefer a map item (nodes) over a position item for the usage record.
      const item = items.find((name) => model.knowledge.get(name)?.facts.some((f) => !f.field && covers(f)))
        ?? items.find((name) => model.knowledge.get(name)?.facts.some(covers));
      if (!item) {
        problems.push(`names node ${literal}, outside the areas it knows`);
        continue;
      }
      if (model.knowledge.get(item)?.facts.some((f) => !f.field && covers(f))) {
        if (!used.has(item)) used.set(item, new Set());
        used.get(item)!.add(`node ${literal}`);
      }
    }
    if (problems.length) {
      this.knowledgeViolations.push({ module: ctx.module, rule: rule.src, time: this.now, event: this.current!.index, problems: [...new Set(problems)] });
    }
  }

  private within(id: string, area: string, depth = 0): boolean {
    const members = this.areas.get(area);
    if (!members || depth > 8) return false;
    if (members.has(id)) return true;
    const sub = this.deviceNodes.get(id);
    if (sub) return members.has(sub.device);
    const entity = this.state.get(id);
    if (entity?.kind === 'Transit') {
      const device = entity.fields.device;
      return isRef(device) && members.has(device.ref);
    }
    if (entity && isLocated(this.model, entity.kind)) {
      const place = entity.fields.location;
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
    const sub = this.deviceNodes.get(`${id}.${field}`);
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
    if (name === 'self' && env.self) return ref(env.self);
    if (env.self) {
      const self = env.view.state.get(env.self);
      if (self && name in self.fields) return this.read({ ...env, ctx: undefined }, env.self, name);
      if (this.deviceNodes.has(`${env.self}.${name}`)) return ref(`${env.self}.${name}`);
    }
    if (env.view.state.has(name) || this.deviceNodes.has(name)) {
      env.ctx?.literals.add(name);
      return ref(name);
    }
    if (this.model.created.has(name)) return null; // created later by a decision
    if (this.model.kinds.has(name) || ['Entity', 'Node', 'Device'].includes(name)) return { kindOf: name };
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
    const sub = this.deviceNodes.get(v.ref);
    if (sub) {
      const device = env.view.state.get(sub.device)!;
      const decl = this.model.kinds.get(device.kind)!.nodes.find((p) => p.name === sub.name)!;
      if (!decl.at) return this.pointOrNone(ref(sub.device), env, depth + 1);
      return this.pointOrNone(this.eval(decl.at, { ...env, vars: new Map(), self: sub.device, ctx: undefined }), env, depth + 1);
    }
    const entity = env.view.state.get(v.ref);
    if (!entity) return null;
    if (entity.kind === 'Transit') {
      const motion = entity.fields.motion;
      return isMotion(motion) ? motionAt(motion.motion, env.view.time) : null;
    }
    const kind = this.model.kinds.get(entity.kind);
    if (kind?.located) return this.pointOrNone(entity.fields.location ?? null, env, depth + 1);
    // A device that carries: carried things are at its carry point (an arm's tool).
    if (kind?.carryAt) return this.pointOrNone(this.eval(kind.carryAt, { ...env, vars: new Map(), self: entity.id, ctx: undefined }), env, depth + 1);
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
        if (isRef(target)) return target.copy ? target.copy[e.field] ?? null : this.read(env, target.ref, e.field);
        if (isObject(target)) return target[e.field] ?? null;
        throw new EvalError(`${e.target.src} = ${show(target)} has no field ${e.field}`);
      }
      case 'index': {
        const reads = env.ctx?.reads.length ?? 0;
        const target = this.eval(e.target, env);
        const read = env.ctx && e.target.k === 'member' && env.ctx.reads.length === reads + 1 ? env.ctx.reads[reads] : undefined;
        const key = this.eval(e.index, env);
        if (read) read.key = show(key);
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
        return this.deviceNodes.has(v.ref) && e.type === 'Node';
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
      case 'count': case 'map': {
        const inner = (item: Value) => ({ ...env, vars: new Map([...env.vars, [e.name, item]]) });
        const chosen = this.items(this.eval(e.source, env), env).filter((item) => !e.where || this.truthy(this.eval(e.where, inner(item))));
        return e.k === 'count' ? chosen.length : chosen.map((item) => this.eval(e.body, inner(item)));
      }
      case 'let':
        return this.eval(e.body, { ...env, vars: new Map([...env.vars, [e.name, this.eval(e.value, env)]]) });
      case 'if': return this.eval(this.truthy(this.eval(e.cond, env)) ? e.then : e.else, env);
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
      case '==': return sameThing(a, b);
      case '!=': return !sameThing(a, b);
      case '~=': {
        if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tolerance;
        const pa = this.pointOrNone(a, env);
        const pb = this.pointOrNone(b, env);
        return pa !== null && pb !== null && distance(pa, pb) <= tolerance;
      }
      case 'in': {
        if (Array.isArray(b)) return b.some((item) => sameThing(item, a));
        if (isRef(b) && isRef(a)) {
          const sub = this.deviceNodes.get(a.ref);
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
      // The time of the state being judged: the event's instant, or a past instant under `at`.
      case 'now': return env.view.time;
      case 'abs': return Math.abs(this.num(arg(0)));
      case 'sum': return this.items(arg(0), env).reduce<number>((total, v) => total + this.num(v), 0);
      case 'min': case 'max': {
        const values = (args.length === 1 ? this.items(arg(0), env) : args.map((_, k) => arg(k))).map((v) => this.num(v));
        if (!values.length) return null;
        return fn === 'min' ? Math.min(...values) : Math.max(...values);
      }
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
          if (entry.field !== 'location' || !deepEqual(entry.after, place)) continue;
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
      case 'hops': {
        const kind = args[0] ? arg(0) : null;
        return this.hops
          .filter((h) => h.event <= env.view.index)
          .filter((h) => !isKind(kind) || isSubtype(this.model, env.view.state.get(h.thing)?.kind ?? '', kind.kindOf))
          .map((h) => ({
            id: `${h.thing} ${h.from} -> ${h.to}`, thing: ref(h.thing), from: ref(h.from), to: ref(h.to),
            device: h.device ? ref(h.device) : null, time: h.time,
          }));
      }
      case 'edges': {
        const kind = args[0] ? arg(0) : null;
        return this.edges
          .filter((e) => !isKind(kind) || isSubtype(this.model, env.view.state.get(e.device)?.kind ?? '', kind.kindOf))
          .map((e) => ({ id: `${e.device} ${e.from} -> ${e.to}`, from: ref(e.from), to: ref(e.to), device: ref(e.device) }));
      }
      case 'nextNode': {
        // The one node an edge of `device` leads to from `from`. A model error if there is none or
        // several: the device would need a decision the map does not make.
        const [from, device] = [arg(0), arg(1)];
        if (!isRef(from) || !isRef(device)) return null;
        const node = this.memberOf.get(from.ref) ?? from.ref;
        const targets = this.edges.filter((e) => e.from === node && e.device === device.ref).map((e) => e.to);
        if (targets.length !== 1) throw new EvalError(`nextNode(${node}, ${device.ref}): ${targets.length ? `several edges (${targets.join(', ')})` : 'no edge'} in the map`);
        return ref(targets[0]);
      }
      case 'top': {
        // The thing on top at a location: of the things located there, the last to arrive. A list of
        // zero or one, so a device action can `forall m in top(from): …` without a conditional.
        const at = arg(0);
        if (!isRef(at)) return [];
        let best: { id: string; index: number } | null = null;
        for (const entry of this.writeLog) {
          if (entry.index > env.view.index) break;
          if (entry.field !== 'location' || !isRef(entry.after) || entry.after.ref !== at.ref) continue;
          const now = env.view.state.get(entry.entity)?.fields.location;
          if (isRef(now) && now.ref === at.ref && (!best || entry.index >= best.index)) best = { id: entry.entity, index: entry.index };
        }
        // Things placed there before the run (initial state) have no write: take them if nothing else.
        if (!best) {
          const there = [...env.view.state.values()].filter((e) => isRef(e.fields.location) && (e.fields.location as { ref: string }).ref === at.ref);
          if (there.length) best = { id: there[there.length - 1].id, index: -1 };
        }
        return best ? [ref(best.id)] : [];
      }
      case 'carried': {
        const by = arg(0);
        if (!isRef(by)) return [];
        return [...env.view.state.values()].filter((e) => isRef(e.fields.location) && (e.fields.location as { ref: string }).ref === by.ref).map((e) => ref(e.id));
      }
      case 'members': {
        const node = arg(0);
        if (!isRef(node)) return [];
        return (this.nodeMembers.get(node.ref) ?? [node.ref]).map((id) => ref(id));
      }
      case 'edge': {
        const [from, to, device] = [arg(0), arg(1), arg(2)];
        return isRef(from) && isRef(to) && isRef(device) && this.edgeKeys.has(`${from.ref}|${to.ref}|${device.ref}`);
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

/** A scenario step's actor is a module, not the world (`world:` steps are disturbances). */
function isModule(name: string | undefined): boolean {
  return Boolean(name) && name !== 'world';
}

/** Short name for a quantified item: a record with an id shows as its id. */
function label(item: Value): string {
  return isObject(item) && !isRef(item) && 'id' in item ? show(item.id) : show(item);
}

/** The kind a condition gives a variable with a top-level `$x is Kind` term. */
function typeOf(e: Expr, name: string): string | undefined {
  if (e.k === 'is' && e.e.k === 'var' && e.e.name === name) return e.type;
  if (e.k === 'binary' && e.op === 'and') return typeOf(e.left, name) ?? typeOf(e.right, name);
  return undefined;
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
  const sub = run.deviceNodes.get(v.ref);
  if (sub) {
    const device = view.state.get(sub.device);
    if (!device) return null;
    const decl = run.model.kinds.get(device.kind)!.nodes.find((p) => p.name === sub.name)!;
    if (!decl.at) return pointIn(run, view, ref(sub.device), depth + 1);
    return pointIn(run, view, placePoint(run, view, sub.device, decl.at), depth + 1);
  }
  const entity = view.state.get(v.ref);
  if (!entity) return null;
  if (entity.kind === 'Transit') return pointIn(run, view, entity.fields.motion ?? null, depth + 1);
  const kind = run.model.kinds.get(entity.kind);
  if (kind?.located) return pointIn(run, view, entity.fields.location ?? null, depth + 1);
  if (kind?.carryAt) return pointIn(run, view, placePoint(run, view, entity.id, kind.carryAt), depth + 1);
  for (const field of ['at', 'pos', 'base']) {
    if (entity.fields[field] != null) return pointIn(run, view, entity.fields[field], depth + 1);
  }
  return null;
}

/** Device node and carry positions use a tiny subset of expressions: a field, first(field) or last(field). */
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
