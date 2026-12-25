// Resolves parsed system, layout and scenario files into one model, and runs the static checks.

import type {
  ActionDecl, Decl, Edge, Expr, Fact, FieldDecl, Instance, LayoutFile, DeviceNodeDecl, DeviceState, Handler, Scenario, ScenarioFile, Step, Story, StoryLine,
  SystemFile, Transition, TypeRef,
} from '../language/ast.ts';
import { innerSteps } from '../language/ast.ts';
import type { Split } from '../language/clock.ts';
import type { SourceLocation } from '../language/lexer.ts';
import { placeKeys, plainType } from './keys.ts';
import { workOutKeys } from './storykeys.ts';
import { checkBoundaries } from './boundaries.ts';
import { checkOwnParts, moduleOf, placeParties } from './parties.ts';
import { checkUnits, measureKey, type Known } from './units.ts';

export type KindTag = 'node' | 'device' | 'entity' | 'world';

export interface Kind {
  name: string;
  tag: KindTag;
  doc: string;
  /** Has a `location` (a place or a carrier) and moves continuously. */
  located: boolean;
  /** A device that stands in the system: what it says it knows, checked like a module's. */
  knows?: string[];
  /** `object Package = Part | Shield | Stack;`: one of these, and nothing else. */
  union?: string[];
  /** `entity Orders = List<Order>;`: it is a list, kept in its field `list`. */
  list?: boolean;
  /** `object`: physical and the world's. It lies at a point or on a carrier; its `location` is the node whose area that point is in, worked out and never written. */
  object?: boolean;
  /** Other entities can be located on it. A carrier is not a place. */
  carries?: string[] | 'many';
  /** A place that takes several things. */
  holds?: string[] | 'many';
  /** `entity Command[battery: id Battery, slot: Number]`: the fields that say which one it is (`keys.ts`). */
  per?: string[];
  fields: FieldDecl[];
  /** Nodes a device brings with it (`node entry at first(path);`). */
  nodes: DeviceNodeDecl[];
  /** For a device that carries: the point where carried things are (`carries Entity at tool`). */
  carryAt?: Expr;
  actions: Map<string, ActionDecl>;
  /** What a device does when it is told a message in a state that has no `on` for it: `on Limits(low, high) => { … }`, by the message. */
  handlers: Map<string, Handler>;
  /** `in Picking(at: Spot) { … }`: the states it can be in, the first where it starts; its `mode` field says which. */
  states: Map<string, DeviceState>;
}

/** Data with one writer: a module, or the world for what a device does (`reads: Battery`). */
export interface DataItem { name: string; owner: string; fact: Fact }

/** A part of the domain to understand: its kinds, types and messages. */
export interface DomainDef { name: string; doc: string; /** The other parts it rests on, as in a module. */ knows: string[]; names: Set<string>; messages: Set<string>; /** A module's own things, known by that module only. */ of?: string }

export interface ModuleDef {
  name: string;
  doc: string;
  /** `module Monitor[site: id Site]`: one for each site, `Monitor[North]`; what it knows, writes, hears and says is the same for each. */
  per?: FieldDecl;
  /** The domains it understands, and `id Order`: that there are orders and which one is meant, nothing more. */
  knows: string[];
  writes: string[];
  reads: string[];
  /** The same as its definition says it: `Order.total` allows that field only, though the item that holds it is `Order`. */
  mayRead: string[];
  /** The messages it hears and sends in this scenario. */
  receives: string[];
  sends: string[];
  /** The messages its definition lists, in any scenario. An empty list says nothing: listing them is optional. */
  declared: { receives: string[]; sends: string[] };
}

/** The states of an entity (`Cargo.status`) and the allowed moves between them. The first state is initial. */
export interface LifecycleDef { kind: string; field: string; states: string[]; transitions: Transition[] }

/** A message. `actor`: an action of that kind of device, done by itself in a story (`Olaf does takeAway(R2S1)`). */
export interface MessageDef { name: string; actor?: string; fields: FieldDecl[] }
/** A message from a sender to its receivers, as the stories play it. An end is a module, or an entity kind for people (`Customer`). */
export interface FlowDef { from: string; message: string; to: string[]; line: number; file?: string; story: string }
export interface ConstraintDef { name: string; kind: string; formula: Expr; doc: string; /** Made from a field's bounds (`charge: MWh in lowest..capacity`). */ bounds?: true; }
/** `issue Name { by: …; reads: …; }`: a known problem. What `by` reads of somebody else's (`Bid`, `Bid.amount`) is silenced, and reported as silenced. */
export interface IssueDef { name: string; doc: string; by: string[]; reads: string[] }

/**
 * What the static checks report. `error`: the model is wrong as written (an unknown name, a wrong type): fix it
 * before the run means anything. The rest are problems of the design: `owner`, a thing written or changed by
 * another than its maker; `unheard`, a story uses a message the party has not heard; `indirect`, a knowledge block
 * uses another one without saying that it knows it; `unhandled`, a device is told a message it has no `on` for.
 */
export interface Problem {
  kind: 'error' | 'owner' | 'unheard' | 'must-know' | 'stale-copy' | 'indirect' | 'unhandled';
  subject: string;
  detail: string;
}

export interface Model {
  name: string;
  kinds: Map<string, Kind>;
  types: Map<string, Decl & ({ d: 'type' } | { d: 'enum' })>;
  /** The units it declares, and what they are made of: `MW * h`, or a `count` of another. */
  units: Map<string, { of?: TypeRef; count: number }>;
  /** What an expression measures, as far as that can be told: for showing its value in the right unit. */
  measures: WeakMap<Expr, NonNullable<Known>>;
  domains: Map<string, DomainDef>;
  /** Data items: who writes what. */
  data: Map<string, DataItem>;
  modules: Map<string, ModuleDef>;
  messages: Map<string, MessageDef>;
  flows: FlowDef[];
  constraints: ConstraintDef[];
  issues: IssueDef[];
  /** Keyed by `Kind.field`. */
  lifecycles: Map<string, LifecycleDef>;
  /** Fields marked `key` in record types: reports show such a record by its key. */
  keyFields: Set<string>;
  /** Things the stories bring into being, by name → kind. Until created, the name is none. */
  created: Map<string, string>;
  /** What the scenario says is different at the start (`start { change … }`), as written: the value and the one it replaces, if it had one. */
  startsWith: { name: string; field: string; value: string; was?: string }[];
  /** Layout and scenario instances, in declaration order (layout first). */
  instances: Instance[];
  /** The layout's logical map (unresolved; the runtime resolves names to nodes and devices). */
  edges: Edge[];
  /** Map nodes that stand for several nodes. */
  nodeGroups: LayoutFile['groups'];
  /** Where the player draws modules and kinds of people, if the layout has a diagram (percent across, down). */
  places: Map<string, [number, number]>;
  scenario: Scenario;
  /** `Cart.items`: the fields with copies that a story of any of the system's scenarios changes after the thing is made. */
  worked: Set<string>;
  problems: Problem[];
}

export const builtinTypes = new Set(['Number', 'Length', 'Duration', 'Time', 'Interval', 'Bool', 'Point', 'Path', 'Text', 'Node', 'Location', 'Entity', 'Device']);
const supertypes: Record<KindTag, string> = { node: 'Node', device: 'Device', entity: 'Entity', world: 'World' };

export function buildModel(system: SystemFile, layout: LayoutFile, scenarios: ScenarioFile, scenarioName?: string, open: OpenScenarios = () => { throw new Error('there are no other files'); }): Model {
  const scenario = resolveScenario(scenarios, scenarioName, open);
  const model: Model = {
    name: system.name,
    kinds: new Map(),
    types: new Map(),
    units: new Map(),
    measures: new WeakMap(),
    domains: new Map(),
    data: new Map(),
    modules: new Map(),
    messages: new Map(),
    flows: [],
    constraints: [],
    issues: [],
    lifecycles: new Map(),
    keyFields: new Set(),
    created: new Map(),
    // A world is there once, under its own name.
    instances: [
      ...system.decls.flatMap((d) => (d.d === 'world' ? [{ kind: d.name, name: d.name, fields: [], loc: d.at }] : [])),
      ...layout.instances, ...scenario.instances,
    ].map((instance) => ({ ...instance })),
    startsWith: [],
    edges: layout.edges ?? [],
    nodeGroups: layout.groups ?? [],
    places: new Map(layout.places.map((p) => [p.name, p.at])),
    scenario,
    worked: new Set(),
    problems: [],
  };
  for (const decl of system.decls) if (decl.d === 'domain') {
    const names = (of: string[]) => new Set(decl.body.filter((inner) => of.includes(inner.d)).map((inner) => inner.name));
    model.domains.set(decl.name, { name: decl.name, doc: decl.doc, knows: decl.knows, names: names(['entity', 'device', 'node', 'type', 'enum']), messages: names(['message']), ...(decl.of ? { of: decl.of } : {}) });
  }
  for (const decl of system.decls.flatMap((d) => (d.d === 'domain' ? d.body : [d]))) {
    switch (decl.d) {
      case 'type': case 'enum':
        model.types.set(decl.name, decl);
        if (decl.d === 'type') for (const field of decl.fields ?? []) if (field.key) model.keyFields.add(field.name);
        break;
      case 'node': case 'device': case 'entity': case 'world':
        // A device with states is in one of them: its `mode`, which starts at the first.
        const first = decl.states[0];
        const moded = first ? [{ name: 'mode', type: { t: 'word' }, state: true, states: true, init: { k: 'name', name: first.name, src: first.name }, at: first.at } as FieldDecl] : [];
        if (moded.length && decl.fields.some((f) => f.name === 'mode')) model.problems.push({ kind: 'error', subject: `${decl.name}.mode`, detail: `${decl.name} has states, and its mode is the field that says which: give this field another name` });
        model.kinds.set(decl.name, {
          name: decl.name, tag: decl.d, doc: decl.doc, located: Boolean(decl.located), ...(decl.object ? { object: true } : {}), carries: decl.carries, carryAt: decl.carryAt, holds: decl.holds, per: decl.per, ...(decl.knows ? { knows: decl.knows } : {}), ...(decl.union ? { union: decl.union } : {}), ...(decl.list ? { list: true } : {}), fields: [...decl.fields.filter((f) => !moded.length || f.name !== 'mode'), ...moded], nodes: decl.nodes,
          actions: new Map(decl.actions.map((action) => [action.name, action])), handlers: new Map(decl.handlers.map((h) => [h.message, h])),
          states: new Map(decl.states.map((state) => [state.name, state])),
        });
        // One `on` for each message.
        decl.handlers.forEach((h, k) => { if (decl.handlers.findIndex((other) => other.message === h.message) < k) model.problems.push({ kind: 'error', subject: `${decl.name}: ${h.src}`, detail: `${decl.name} already has an \`on ${h.message}\`: a device does one thing with a message` }); });
        break;
      case 'unit': model.units.set(decl.name, { of: decl.of, count: decl.count }); break;
      case 'module': model.modules.set(decl.name, { name: decl.name, doc: decl.doc, ...(decl.per ? { per: decl.per } : {}), knows: decl.knows, writes: decl.writes, reads: decl.reads, mayRead: decl.reads, receives: [], sends: [], declared: { receives: decl.receives, sends: decl.sends } }); break;
      case 'message': model.messages.set(decl.name, { name: decl.name, fields: decl.fields }); break;
      case 'constraint': model.constraints.push({ name: decl.name, kind: decl.kind, formula: decl.formula, doc: decl.doc }); break;
      case 'issue': model.issues.push({ name: decl.name, doc: decl.doc, by: decl.by, reads: decl.reads }); break;
    }
  }
  // `charge: MWh in lowest..capacity` is a constraint on each such thing: the run checks it, and nothing keeps the value there.
  for (const kind of model.kinds.values()) for (const field of kind.fields) if (field.bounds) {
    const it = kind.name[0].toLowerCase() + kind.name.slice(1);
    const own = new Set(kind.fields.map((f) => f.name));
    const ofIt = (e: Expr): Expr => {
      if (e.k === 'name' && own.has(e.name)) return { k: 'member', target: { k: 'name', name: it, src: it }, field: e.name, src: e.src };
      const copy: Record<string, unknown> = { ...e };
      for (const [key, value] of Object.entries(e)) {
        if (Array.isArray(value)) copy[key] = value.map((x) => (x && typeof x === 'object' && 'k' in x ? ofIt(x as Expr) : x));
        else if (value && typeof value === 'object' && 'k' in value) copy[key] = ofIt(value as Expr);
      }
      return copy as Expr;
    };
    const src = `${field.name} in ${field.bounds.src}`;
    const body: Expr = { k: 'binary', op: 'in', left: ofIt({ k: 'name', name: field.name, src: field.name }), right: ofIt(field.bounds), src };
    const formula: Expr = { k: 'quant', q: 'forall', name: it, source: { k: 'name', name: kind.name, src: kind.name }, body, src: `forall ${it} in ${kind.name}: ${src}` };
    model.constraints.push({ name: `${kind.name}.${field.name}`, kind: kind.tag === 'entity' ? 'quality' : 'physical', formula, doc: `Where ${kind.name}.${field.name} must stay.`, bounds: true });
  }
  // What a device does unasked (an operator taking a part away) is played by its action's name; it is told the rest in messages.
  for (const decl of system.decls) for (const device of decl.d === 'domain' ? decl.body : [decl]) if (device.d === 'device') for (const action of device.actions) {
    const other = model.messages.get(action.name);
    if (other) { model.problems.push({ kind: 'error', subject: `${device.name}.${action.name}`, detail: `${action.name} is already ${other.actor ? `an action of ${other.actor}` : 'a message'}` }); continue; }
    model.messages.set(action.name, { name: action.name, actor: device.name, fields: action.params.map((param) => ({ ...param, state: false, at: device.at })) });
    if (decl.d === 'domain') model.domains.get(decl.name)!.messages.add(action.name);
  }
  // `status: lifecycle;` starts in the first state of `lifecycle Order { … }`.
  for (const decl of system.decls.flatMap((d) => (d.d === 'domain' ? d.body : [d]))) if (decl.d === 'lifecycle') {
    const states = [...new Set(decl.transitions.flatMap((t) => [t.from, t.to]))];
    const status = model.kinds.get(decl.name)?.fields.find((f) => f.lifecycle);
    if (!status) { model.problems.push({ kind: 'error', subject: `lifecycle ${decl.name}`, detail: `${decl.name} has no \`status: lifecycle;\`` }); continue; }
    status.init = { k: 'name', name: states[0], src: states[0] };
    model.lifecycles.set(`${decl.name}.status`, { kind: decl.name, field: 'status', states, transitions: decl.transitions });
  }
  for (const kind of model.kinds.values()) if (kind.fields.some((f) => f.lifecycle) && !model.lifecycles.has(`${kind.name}.status`)) {
    model.problems.push({ kind: 'error', subject: `${kind.name}.status`, detail: `there is no \`lifecycle ${kind.name} { … }\`` });
  }
  changeStart(model);
  workOutKeys(model, (subject, detail) => model.problems.push({ kind: 'error', subject, detail }));
  placeKeys(model, (subject, detail) => model.problems.push({ kind: 'error', subject, detail }));
  for (const story of scenario.stories) for (const line of story.lines) if (line.l === 'new') model.created.set(line.instance.name, line.instance.kind);
  placeParties(model, (subject, detail) => model.problems.push({ kind: 'error', subject, detail }));
  // `writes: Order, Parcel.status;`: each is an item of data, owned by the writer.
  const there = (name: string) => model.kinds.has(name.split('.')[0]);
  const item = (name: string, owner: string) => {
    const [kind, field] = name.split('.');
    model.data.set(name, { name, owner, fact: { kind, field, src: name } });
  };
  const second = new Map<string, string[]>();
  for (const module of model.modules.values()) for (const name of module.writes.filter(there)) {
    if (model.data.has(name)) second.set(name, [...(second.get(name) ?? []), module.name]);
    else item(name, module.name);
  }
  for (const [name, writers] of second) for (const writer of writers) model.problems.push({ kind: 'owner', subject: writer, detail: `writes ${name}, but ${model.data.get(name)!.owner} already does` });
  // What a device does is the world's: `reads: Battery` sees it live.
  for (const module of model.modules.values()) for (const name of module.reads.filter(there)) {
    const [kind, field] = name.split('.');
    if (model.kinds.get(kind)!.tag === 'device' && !itemFor(model, kind, field ?? '')) item(name, 'world');
  }
  // A read is of the item that holds it: `reads: Product.price` is part of Catalog's `Product`.
  for (const module of model.modules.values()) module.reads = [...new Set(module.reads.map((name) => {
    const [kind, field] = name.split('.');
    return (field && there(name) ? itemFor(model, kind, field) : undefined)?.name ?? name;
  }))];
  placeValues(model);
  checkOwnParts(model, (subject, detail) => model.problems.push({ kind: 'owner', subject, detail }));
  playedFlows(model);
  checkUnits(model, (subject, detail) => model.problems.push({ kind: 'error', subject, detail }));
  check(model);
  checkBoundaries(model, system);
  return model;
}

/** The `none` put where a named value skipped a field: not given, so not checked as a value. */
const skipped = new WeakSet<Expr>();

/** A story line's values in the order of its message's fields: named ones go to their field, a skipped field gets `none`. */
function placeValues(model: Model): void {
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'message' && line.given.some((g) => g.name !== undefined)) {
    const fields = model.messages.get(line.message)?.fields;
    if (!fields) continue;
    const where = lineOf(story, line.at);
    const say = (detail: string) => model.problems.push({ kind: 'error', subject: where, detail });
    const values: (Expr | undefined)[] = line.given.filter((g) => g.name === undefined).map((g) => g.value);
    for (const { name, value } of line.given) if (name !== undefined) {
      const k = fields.findIndex((f) => f.name === name);
      if (k < 0) say(`${line.message} has no ${name}; it carries ${fields.map((f) => f.name).join(', ') || 'nothing'}`);
      else if (values[k]) say(`${line.message}.${name} is given twice`);
      else values[k] = value;
    }
    fields.slice(0, values.length).forEach((field, k) => {
      if (values[k]) return;
      if (field.type.t !== 'optional') say(`${line.message}.${field.name} is not given`);
      values[k] = { k: 'none', src: 'none' } as Expr;
      skipped.add(values[k]);
    });
    line.values = values as Expr[];
  }
}

/** `Quarter`, in `type Quarter = Interval every 15min;`: how its intervals follow each other. */
export function splitNamed(model: Model, name: string): Split | undefined {
  const decl = model.types.get(name);
  return decl?.d === 'type' ? decl.split : undefined;
}

/** The type behind an alias (`type Trades = List<Trade>`) and a `?`. */
export function behind(model: Model, type: TypeRef): TypeRef {
  if (type.t === 'optional') return behind(model, type.of);
  const decl = type.t === 'named' ? model.types.get(type.name) : undefined;
  return decl?.d === 'type' && decl.alias && !decl.split ? behind(model, decl.alias) : type;
}

const listOf = (model: Model, type: TypeRef): TypeRef | undefined => { const list = behind(model, type); return list.t === 'list' ? list.of : undefined; };

/** Names set inside a value: `t` in `map(t in Trade: t.power)`. */
type Vars = Map<string, TypeRef>;

/** The names inside a `map`: an item of its source, and the item's place. */
function itemVars(model: Model, e: Expr & { k: 'map' }, vars: Vars): Vars {
  const source = e.source.k === 'name' && !vars.has(e.source.name) && model.kinds.has(e.source.name) ? undefined : behind(model, valueType(model, e.source, vars));
  const item: TypeRef = e.type !== undefined ? { t: 'named', name: e.type }
    : !source ? { t: 'named', name: (e.source as { name: string }).name }
    : source.t === 'list' ? source.of : source.t === 'dict' ? source.value : { t: 'unknown' };
  const inner = new Map([...vars, [e.name, item]]);
  if (e.place) inner.set(e.place, { t: 'named', name: 'Number' });
  return inner;
}

/** `[]` and `none`: they fit beside a value of any type, and say nothing about it. */
const isNothing = (e: Expr) => e.k === 'none' || (e.k === 'list' && !e.items.length);

/** The one type of several values, when they have one: of the branches of an `if`, of the items of a list. */
function commonType(model: Model, values: Expr[], vars: Vars): TypeRef {
  const types = values.filter((value) => !isNothing(value)).map((value) => valueType(model, value, vars));
  return types.find((type) => types.every((other) => fits(model, type, other))) ?? { t: 'unknown' };
}

/** Type of a value in a story: the kind of the thing it names, or what a number or text is. */
function valueType(model: Model, value: Expr, vars: Vars = new Map()): TypeRef {
  const named = (name: string): TypeRef => ({ t: 'named', name });
  const unknown: TypeRef = { t: 'unknown' };
  const typeOf = (e: Expr) => valueType(model, e, vars);
  const isNumber = (e: Expr) => measureKey(model, typeOf(e)) !== undefined;
  switch (value.k) {
    case 'num': case 'count': return named('Number');
    case 'str': return named('Text');
    case 'bool': case 'is': case 'quant': case 'for': return named('Bool');
    case 'range': return named('Interval');
    case 'lookup': return { t: 'list', of: named(value.kind) };
    // Worked out in place: `-90`, `1d + 4h`, `Sale.power + Call.power`.
    case 'unary': return value.op === 'not' ? named('Bool') : isNumber(value.e) ? named('Number') : unknown;
    case 'binary': {
      if (!['+', '-', '*', '/'].includes(value.op)) return named('Bool');
      const sides = [value.left, value.right];
      // `trades + [T2]`, `trades + T2`: a list with more in it.
      if (value.op === '+' && sides.some((side) => listOf(model, typeOf(side)))) {
        const items = sides.filter((side) => !isNothing(side)).map((side) => listOf(model, typeOf(side)) ?? typeOf(side));
        return { t: 'list', of: items.find((type) => items.every((other) => fits(model, type, other))) ?? unknown };
      }
      const dict = sides.map((side) => behind(model, typeOf(side))).find((type) => type.t === 'dict');
      if (dict) return dict;
      return sides.every(isNumber) ? named('Number') : unknown;
    }
    case 'list': return { t: 'list', of: commonType(model, value.items, vars) };
    case 'dict': return { t: 'dict', key: commonType(model, value.keys, vars), value: commonType(model, value.values, vars) };
    case 'map': {
      const inner = itemVars(model, value, vars);
      const of = valueType(model, value.body, inner);
      return value.key ? { t: 'dict', key: valueType(model, value.key, inner), value: of } : { t: 'list', of };
    }
    case 'if': return commonType(model, [value.then, value.else], vars);
    case 'let': return valueType(model, value.body, new Map([...vars, [value.name, typeOf(value.value)]]));
    case 'call': {
      if (splitNamed(model, value.fn)) return named(value.fn);
      if (value.fn === 'sum' && value.args[0]) {
        const item = listOf(model, typeOf(value.args[0]));
        if (item && behind(model, item).t === 'dict') return item;
      }
      if (['overlap', 'now', 'abs', 'floor', 'sum', 'length', 'distance', 'pathLength'].includes(value.fn)) return named('Number');
      if (value.fn === 'became') return named('Bool');
      if (value.fn === 'lyingAt' && value.args[0].k === 'name') return named(value.args[0].name);
      const [first] = value.args;
      if (first && (['first', 'last', 'one'].includes(value.fn) || (['min', 'max'].includes(value.fn) && value.args.length === 1))) return listOf(model, typeOf(first)) ?? unknown;
      if (['min', 'max', 'clamp'].includes(value.fn)) return commonType(model, value.args, vars);
      return unknown;
    }
    case 'index': {
      if (value.target.k === 'name' && !vars.has(value.target.name) && model.kinds.get(value.target.name)?.per) return named(value.target.name);
      const target = behind(model, typeOf(value.target));
      return target.t === 'list' ? target.of : target.t === 'dict' ? target.value : target.t === 'word' ? target : unknown;
    }
    case 'slice': return typeOf(value.target);
    // `LampStock.availability`: what that thing's record says. `belt.end`: a node of the belt.
    case 'member': {
      const target = typeOf(value.target);
      const range = behind(model, target);
      if (range.t === 'range' && ['min', 'max'].includes(value.field)) return range.of;
      // `type Trade = Order;`: a trade has the fields of an order.
      const of = refersTo(splitNamed(model, refersTo(target)) ? target : range);
      // `q.start` is a moment, `q.next` another one of the same.
      if (of === 'Interval' || splitNamed(model, of)) return named(['previous', 'next'].includes(value.field) ? of : 'Number');
      if (model.kinds.get(of)?.nodes.some((node) => node.name === value.field)) return named('Node');
      // `chariot.deck`: a place too, where what is put down lies on it.
      if (model.kinds.get(of)?.fields.some((field) => field.name === value.field && field.element)) return named('Location');
      return (of ? fieldType(model, of, value.field) : undefined) ?? (of || target.t === 'word' ? { t: 'word' } : unknown);
    }
    case 'name': {
      const own = vars.get(value.name);
      if (own) return own;
      // `AddProduct.price`, in a thing made from that message.
      const kind = instanceKind(model, value.name) ?? (model.messages.has(value.name) ? value.name : undefined);
      if (kind) return named(kind);
      const choices = [...model.types.values()].filter((type) => type.d === 'enum' && type.values.includes(value.name));
      return choices.length === 1 ? named(choices[0].name) : { t: 'word' };
    }
    default: return unknown;
  }
}

/** Does the type leave something open: `List<…>` of what nobody can tell? */
const isUnknown = (type: TypeRef): boolean => type.t === 'unknown' || ((type.t === 'list' || type.t === 'optional') && isUnknown(type.of)) || (type.t === 'dict' && isUnknown(type.value));

/** The kind of a thing in the layout, the scenario or a story. */
/** What a story line gives values to: something new, or something that changes. */
export function givenIn(model: Model, line: StoryLine): Instance | undefined {
  if (line.l === 'new') return line.instance;
  return line.l === 'change' ? { ...line.change, kind: instanceKind(model, line.change.name) ?? '' } : undefined;
}

export const instanceKind = (model: Model, name: string) => model.created.get(name) ?? model.instances.find((i) => i.name === name)?.kind;

/** What a device says by itself: the states it goes into that are messages. */
function says(model: Model, kind: Kind): Set<string> {
  return new Set([...kind.states.keys()].filter((name) => model.messages.has(name)));
}

/** Does a story wait for this line? It does when the sender says it by itself: a belt reporting that something arrived. */
export function isWaitedFor(model: Model, line: { from: string; message: string }): boolean {
  const kind = model.kinds.get(instanceKind(model, line.from) ?? '');
  return Boolean(kind && says(model, kind).has(line.message));
}

/** The data flow, read from the stories. */
function playedFlows(model: Model): void {
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'message') {
    const from = partyOf(model, line.from);
    const to = line.to.map((party) => partyOf(model, party));
    model.flows.push({ from, message: line.message, to, ...writtenAt(story, line.at), story: story.name });
    const add = (list: string[] | undefined) => { if (list && !list.includes(line.message)) list.push(line.message); };
    add(model.modules.get(from)?.sends);
    to.forEach((party) => add(model.modules.get(party)?.receives));
  }
}

/** The domain that defines a kind, a type or a message. */
export const domainOf = (model: Model, name: string, what: 'names' | 'messages') => [...model.domains.values()].find((domain) => domain[what].has(name))?.name;

/** The kinds and types one gets to see with a value of this type. An id shows nothing of what it stands for. `inside`: also what they hold. */
export function contents(model: Model, type: TypeRef, into = new Set<string>(), inside = true): Set<string> {
  for (const name of typeNames(model, type, new Set())) {
    if (into.has(name)) continue;
    into.add(name);
    if (inside) for (const field of model.kinds.get(name)?.fields ?? []) contents(model, field.type, into);
  }
  return into;
}

/** `Order` for `id Order`, also in a list or when optional. */
function idOf(type: TypeRef): string | undefined {
  if (type.t === 'id') return type.of;
  return type.t === 'list' || type.t === 'optional' ? idOf(type.of) : undefined;
}

/**
 * What each module has to understand, and why: the domain of every message it sends or hears, here or by its definition, the
 * domain of everything such a message carries in full, and the domain of the data it reads or writes. Where one of
 * these only names a thing (`order: id Order`), it has to know `id Order`, unless it knows the domain.
 */
export function mustKnow(model: Model, module: string): Map<string, Set<string>> {
  const needed = new Map<string, Set<string>>();
  const because = (domain: string | undefined, why: string) => {
    if (domain) needed.set(domain, (needed.get(domain) ?? new Set()).add(why));
  };
  const device = model.modules.has(module) ? undefined : model.kinds.get(module);
  const def = device ? { knows: device.knows ?? [], sends: [], receives: [], declared: { sends: [], receives: [] }, writes: [], mayRead: [] } : model.modules.get(module)!;
  // A module knows its own things.
  const knows = (domain: string) => def.knows.includes(domain) || model.domains.get(domain)?.of === module;
  const names = (type: TypeRef, own: string | undefined, why: string) => {
    const kind = idOf(type);
    const domain = kind && domainOf(model, kind, 'names');
    if (domain && domain !== own && !knows(domain)) because(`id ${kind}`, why);
  };
  // A device: what it is told and says (its `on`s, the states it says, the lines of the stories), and the types of its values.
  const heard = new Set<string>();
  if (device) {
    for (const handler of [...device.handlers.values(), ...[...device.states.values()].flatMap((state) => state.handlers)]) if (!device.actions.get(handler.message)?.fault) heard.add(handler.message);
    for (const state of device.states.keys()) if (model.messages.has(state)) heard.add(state);
    for (const flow of model.flows) if ([flow.from, ...flow.to].some((party) => partyOf(model, party) === module) && !model.messages.get(flow.message)?.actor) heard.add(flow.message);
    const typed = (type: TypeRef, why: string) => {
      names(type, undefined, why);
      for (const name of contents(model, type, new Set(), false)) because(domainOf(model, name, 'names'), why);
    };
    for (const field of device.fields) typed(field.type, `${module}.${field.name}`);
    for (const state of device.states.values()) for (const param of state.params) typed(param.type, `in ${state.name}(${param.name})`);
    for (const action of device.actions.values()) for (const param of action.params) typed(param.type, `${action.name}(${param.name})`);
  }
  for (const name of new Set([...def.sends, ...def.receives, ...def.declared.sends, ...def.declared.receives, ...heard])) {
    const own = domainOf(model, name, 'messages');
    because(own, name);
    for (const field of model.messages.get(name)?.fields ?? []) {
      names(field.type, own, name);
      for (const type of contents(model, field.type)) {
        const domain = domainOf(model, type, 'names');
        if (domain !== own) because(domain, `${name} carries ${type}`);
        for (const inside of model.kinds.get(type)?.fields ?? []) names(inside.type, domain, `${name} carries ${type}.${inside.name}`);
      }
    }
  }
  // Who knows a part of the domain knows what its things and messages name.
  for (const domain of def.knows.map((name) => model.domains.get(name))) if (domain) {
    const by = new Map<string, Set<string>>();
    for (const name of [...domain.names, ...domain.messages]) for (const field of (model.kinds.get(name) ?? model.messages.get(name))?.fields ?? []) {
      const kind = idOf(field.type);
      if (kind) by.set(kind, (by.get(kind) ?? new Set()).add(name));
    }
    for (const [kind, users] of by) names({ t: 'id', of: kind }, domain.name, `${domain.name} speaks of it (${[...users].join(', ')})`);
  }
  // One field can be known without the rest of its domain: `knows: Order.total`.
  const field = (name: string, why: string) => {
    const domain = domainOf(model, name.split('.')[0], 'names');
    because(domain && name.includes('.') && !knows(domain) ? name : domain, why);
  };
  for (const [from, to] of makes(model, module)) field(from, `makes ${to} from ${from}`);
  for (const [verb, items] of [['writes', def.writes], ['reads', def.mayRead]] as const) for (const item of items) {
    const [kind, only] = item.split('.');
    const fact = { kind, field: only as string | undefined };
    if (!model.kinds.has(kind)) continue;
    const own = domainOf(model, fact.kind, 'names');
    if (verb === 'reads' && fact.field) field(item, `reads ${item}`);
    else because(own, `${verb} ${item}`);
    for (const field of model.kinds.get(fact.kind)?.fields ?? []) if (!fact.field || fact.field === field.name) names(field.type, own, `${verb} ${fact.kind}.${field.name}`);
  }
  for (const domain of [...needed.keys()]) if (model.domains.get(domain)?.of === module) needed.delete(domain);
  return needed;
}

/**
 * What a party has to know that it says it does not: a `must-know`; or, of what is another module's own, a border to
 * judge (`indirect`), since nobody else can know it: share it in knowledge, or send less.
 */
function reportMustKnow(model: Model, party: string, knows: string[]): void {
  for (const name of knows) {
    const of = model.domains.get(name)?.of;
    if (!isKnowable(model, name)) model.problems.push({ kind: 'error', subject: party, detail: `knows ${name}, which is not described` });
    else if (of && of !== party) model.problems.push({ kind: 'error', subject: party, detail: `knows ${name}, which is ${of}'s own: others know its things by id (${[...model.domains.get(name)!.names].map((n) => `id ${n}`).join(', ')}), or it is shared in knowledge` });
  }
  for (const [domain, why] of mustKnow(model, party)) {
    if (knows.includes(domain)) continue;
    const of = model.domains.get(domain)?.of;
    if (of) model.problems.push({ kind: 'indirect', subject: party, detail: `uses what is ${of}'s own: ${[...why].join(', ')}` });
    else model.problems.push({ kind: 'must-know', subject: party, detail: `must know ${domain}: ${[...why].join(', ')}` });
  }
}

/** Every kind that a type names only by id, also as the key or value of a map. */
export function idsIn(type: TypeRef): string[] {
  switch (type.t) {
    case 'id': return [type.of];
    case 'list': case 'optional': return idsIn(type.of);
    case 'dict': return [...idsIn(type.key), ...idsIn(type.value)];
    case 'tuple': return type.items.flatMap(idsIn);
    default: return [];
  }
}

/** Are these the same type, seen through aliases (`type Price = Number`)? */
function sameType(model: Model, a: TypeRef, b: TypeRef): boolean {
  const plain = (type: TypeRef): string => {
    const measure = measureKey(model, type);
    if (measure !== undefined) return `number ${measure}`;
    if (type.t === 'id') return type.of;
    if (type.t === 'optional') return plain(type.of);
    if (type.t !== 'named') return type.t;
    const decl = model.types.get(type.name);
    return decl?.d === 'type' && decl.alias ? plain(decl.alias) : type.name;
  };
  return plain(a) === plain(b);
}

/** Can a value of this type stand there? A `Location` is any node, or something that carries. */
function fits(model: Model, expected: TypeRef, given: TypeRef): boolean {
  if (isUnknown(given)) return false;
  // Whether it is the right number, or interval, is checked with the units.
  const measured = (t: TypeRef) => measureKey(model, t) !== undefined || (t.t === 'named' && (t.name === 'Interval' || Boolean(splitNamed(model, t.name))));
  if (measured(expected) && measured(given)) return true;
  const [list, items] = [listOf(model, expected), listOf(model, given)];
  if (list && items) return fits(model, list, items);
  const [dict, other] = [behind(model, expected), behind(model, given)];
  if (dict.t === 'dict' && other.t === 'dict') return fits(model, dict.key, other.key) && fits(model, dict.value, other.value);
  if (sameType(model, expected, given)) return true;
  const [to, kind] = [refersTo(expected), refersTo(given)];
  return Boolean(to && kind) && (isSubtype(model, kind, to) || (kind === 'Node' && to === 'Location'));
}

/** Where a story line is, for problems: in which file too, when it is not the one that is played. */
export const lineOf = (story: Story, at: SourceLocation = story.at): string => {
  const { file, line } = writtenAt(story, at);
  return `${at.scene ? `${lineOf(story, at.scene.at)}, in ${at.scene.name}` : story.name}, ${file ? `${file} ` : ''}line ${line}`;
};

/** The line and its file, which is none for the one that is played. A line of a scene is where the scene is. */
export const writtenAt = (story: Story, at: SourceLocation): { file?: string; line: number } => ({ file: at.scene ? at.scene.file : story.file, line: at.line });

/** Opens the scenario file that `from` names, seen from the file `by`, and says what it is called seen from the one that is played. */
export type OpenScenarios = (from: string, by: string | undefined) => { file: ScenarioFile; path: string | undefined };

function resolveScenario(played: ScenarioFile, name: string | undefined, open: OpenScenarios): Scenario {
  const chosen = name ? played.scenarios.find((scenario) => scenario.name === name) : played.scenarios[0];
  if (!chosen && !played.scenarios.length) throw new Error('there is no scenario in this file: its scenes are played by others');
  if (!chosen) throw new Error(`unknown scenario ${name}; known: ${played.scenarios.map((scenario) => scenario.name).join(', ')}`);
  // `path`: the file the scenario is in, when it is not the one that is played.
  const resolve = (written: Scenario, file: ScenarioFile, path: string | undefined, seen: Set<string>): Scenario => {
    const scenario = path ? { ...written, stories: written.stories.map((story) => ({ ...story, file: path })), start: written.start?.map((change) => ({ ...change, file: path })) } : written;
    if (!scenario.extends) return scenario;
    const key = `${path ?? ''} ${scenario.name}`;
    if (seen.has(key)) throw new Error(`scenario ${scenario.name} extends itself`);
    const other = scenario.from === undefined ? { file, path } : open(scenario.from, path);
    const base = other.file.scenarios.find((s) => s.name === scenario.extends);
    if (!base) throw new Error(`scenario ${scenario.name} extends unknown ${scenario.extends}${scenario.from ? ` from ${scenario.from}` : ''}`);
    const parent = resolve(base, other.file, other.path, new Set([...seen, key]));
    // Something of the base is changed at the start, and not declared again: the reader could not tell the two apart.
    for (const { name } of scenario.instances) if (parent.instances.some((instance) => instance.name === name)) {
      throw new Error(`scenario ${scenario.name}: ${name} is already there in ${parent.name}. Say what is different: start { change ${name} { … } }`);
    }
    return {
      ...scenario,
      begins: scenario.begins ?? parent.begins,
      until: scenario.until ?? parent.until,
      instances: [...parent.instances, ...scenario.instances],
      start: [...(parent.start ?? []), ...(scenario.start ?? [])],
      stories: [...parent.stories, ...scenario.stories],
    };
  };
  const scenario = resolve(chosen, played, undefined, new Set());
  // `after Store`: after every `Store[…]`.
  const named = (name: string) => {
    const passes = scenario.stories.filter((story) => story.of === name).map((story) => story.name);
    return passes.length ? passes : [name];
  };
  return { ...scenario, stories: scenario.stories.map((story) => ({ ...story, after: story.after.flatMap(named) })) };
}

/** `self.price / 2` in a change is half of what it was: the value that was given stands in the place of `self.price`. */
function withOld(value: Expr, old: Map<string, Expr>, isList = false): Expr {
  const put = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(put);
    if (typeof node !== 'object' || node === null) return node;
    const e = node as Expr;
    if (e.k === 'member' && e.target.k === 'name' && e.target.name === 'self') return old.get(e.field) ?? node;
    // `= self + [T3]`: a thing that is a list.
    if (isList && e.k === 'name' && e.name === 'self' && old.has('list')) return old.get('list')!;
    return Object.fromEntries(Object.entries(node).map(([key, part]) => [key, put(part)]));
  };
  return put(value) as Expr;
}

/** Puts what is different at the start into the things that are there. Everything that is worked out from them follows. */
function changeStart(model: Model): void {
  const { scenario } = model;
  for (const change of scenario.start ?? []) {
    const instance = model.instances.find(({ name }) => name === change.name);
    if (!instance) {
      model.problems.push({ kind: 'error', subject: `start, ${change.file ? `${change.file} ` : ''}line ${change.loc.line}`, detail: `changes ${change.name}, but no such thing is there from the start` });
      continue;
    }
    const say = (field: string, value: Expr, was?: Expr) => {
      const before = model.startsWith.findIndex((x) => x.name === change.name && x.field === field);
      if (before >= 0) model.startsWith.splice(before, 1);
      model.startsWith.push({ name: change.name, field, value: value.src, ...(was && { was: was.src }) });
    };
    if (change.listed) instance.listed = true;
    if (change.in) { say('location', change.in, instance.in); instance.in = change.in; }
    // All are worked out from what was there, before any is given.
    const old = new Map(instance.fields.map((field) => [field.name, field.value]));
    for (const { name, value: written } of change.fields) {
      const value = withOld(written, old, model.kinds.get(instance.kind)?.list);
      say(name, value, instance.fields.find((field) => field.name === name)?.value);
      const given = instance.fields.some((field) => field.name === name);
      instance.fields = given ? instance.fields.map((field) => (field.name === name ? { name, value } : field)) : [...instance.fields, { name, value }];
    }
  }
}

// ------------------------------------------------------------------ types and knowledge coverage

export function isLocated(model: Model, kind: string): boolean {
  return Boolean(model.kinds.get(kind)?.located);
}

/** Is `kind` the same as, or a subtype of, `type`? A `Location` is a place or a carrier. */
export function isSubtype(model: Model, kind: string, type: string): boolean {
  if (kind === type) return true;
  // A part is a package when the package is one of the part and others.
  const union = model.kinds.get(type)?.union;
  if (union) return union.some((member) => member !== type && isSubtype(model, kind, member));
  const decl = model.kinds.get(kind);
  if (!decl) return false;
  if (supertypes[decl.tag] === type) return true;
  return type === 'Location' && (decl.tag === 'node' || Boolean(decl.carries));
}

function typeNames(model: Model, type: TypeRef, into: Set<string>, seen = new Set<string>()): Set<string> {
  switch (type.t) {
    case 'optional': case 'list': case 'range': return typeNames(model, type.of, into, seen);
    case 'dict': typeNames(model, type.key, into, seen); return typeNames(model, type.value, into, seen);
    case 'tuple': type.items.forEach((item) => typeNames(model, item, into, seen)); return into;
    case 'word': case 'id': case 'unit': case 'unknown': return into;
    case 'named': {
      if (model.units.has(type.name)) return into;
      if (builtinTypes.has(type.name) && !['Node', 'Location'].includes(type.name)) return into;
      into.add(type.name);
      if (type.name === 'Location') into.add('Node');
      const decl = model.types.get(type.name);
      if (decl && !seen.has(type.name)) {
        seen.add(type.name);
        if (decl.d === 'type' && decl.fields) decl.fields.forEach((field) => typeNames(model, field.type, into, seen));
        if (decl.d === 'type' && decl.alias) typeNames(model, decl.alias, into, seen);
      }
      return into;
    }
  }
}

export function fieldType(model: Model, kind: string, field: string): TypeRef | undefined {
  if (field === 'location' && (isLocated(model, kind) || kind === 'Entity')) return { t: 'named', name: 'Location' };
  const record = model.types.get(kind);
  const fields = model.kinds.get(kind)?.fields ?? model.messages.get(kind)?.fields ?? (record?.d === 'type' ? record.fields : undefined);
  return fields?.find((decl) => decl.name === field)?.type;
}

/** The item of data that holds a fact (`Order.status`), items for that one field first. */
export function itemFor(model: Model, kind: string, field: string): DataItem | undefined {
  const items = [...model.data.values()];
  const match = (exact: boolean) => items.find(({ fact }) => isSubtype(model, kind, fact.kind) && (exact ? fact.field === field : !fact.field));
  return match(true) ?? match(false);
}

/** The end of a flow a name stands for: the module itself, or a person's kind (Ann → Customer). */
export function partyOf(model: Model, name: string): string {
  const module = moduleOf(model, name);
  if (module) return module.name;
  return model.instances.find((instance) => instance.name === name)?.kind ?? name;
}

/** `left: Number = e` without `state`: worked out from other things after every event, written by nobody. */
export const isCalculated = (field: FieldDecl): boolean => Boolean(field.init) && !field.state;

/** The kind a field refers to, in full or by id. */
export const refersTo = (type: TypeRef): string => (type.t === 'named' ? type.name : type.t === 'id' ? type.of : type.t === 'optional' ? refersTo(type.of) : '');

/**
 * Can a message say which `kind` it is about? It names one, names something that refers to one (a
 * parcel: its order), or names what one refers to (an order: the payment for it).
 */
export function isAbout(model: Model, message: MessageDef, kind: string): boolean {
  const per = model.kinds.get(kind)?.per;
  if (per && !missingKeys(model, message, kind).length) return true;
  const links = (name: string, but: string[] = []) => (model.kinds.get(name)?.fields ?? []).filter((field) => !but.includes(field.name)).map((field) => refersTo(field.type)).filter((to) => model.kinds.has(to));
  const named = message.fields.map((field) => refersTo(field.type));
  const near = [...named, ...named.flatMap((name) => links(name))];
  // One battery has many commands: a part of the key does not say which one.
  return near.includes(kind) || links(kind, per).some((to) => near.some((n) => n === to || isSubtype(model, to, n)));
}

/**
 * Where a message has the value of a key field: in its own field of that name and type (`quarter: Quarter`), or else in
 * the one thing or record it carries that has such a field (`of`: the way to it, `row`, `trade`), or else as the keys of
 * a Dict (`dicts`: `power: Dict<Quarter, MW>`), which is about each of them. Undefined when it has none, or several.
 */
export function keySource(model: Model, message: MessageDef, kind: string, key: string): { of?: string[]; dicts?: string[] } | undefined {
  const { own, through, dicts } = keyPlaces(model, message, kind, key);
  return own ? {} : through.length === 1 ? { of: through[0] } : dicts.length ? { dicts } : undefined;
}

function keyPlaces(model: Model, message: MessageDef, kind: string, key: string): { own: boolean; through: string[][]; dicts: string[] } {
  const wanted = plainType(model, fieldType(model, kind, key)!);
  const same = (field: FieldDecl): boolean => {
    const type = field.name === key ? plainType(model, field.type) : undefined;
    return type !== undefined && wanted !== undefined && (type === wanted || (model.kinds.has(type) && isSubtype(model, type, wanted)));
  };
  // A thing has it or not; a record can also hold another one that has it.
  const ways = (fields: FieldDecl[], seen: string[] = []): string[][] => fields.flatMap((field) => {
    const type = behind(model, field.type);
    const name = refersTo(type);
    if (model.kinds.has(name)) return model.kinds.get(name)!.fields.some(same) ? [[field.name]] : [];
    const record = type.t === 'named' && !seen.includes(name) ? model.types.get(name) : undefined;
    if (record?.d !== 'type' || !record.fields) return [];
    return record.fields.some(same) ? [[field.name]] : ways(record.fields, [...seen, name]).map((way) => [field.name, ...way]);
  });
  const dicts = message.fields.filter((field) => {
    const type = behind(model, field.type);
    const by = type.t === 'dict' ? plainType(model, type.key) : undefined;
    return by !== undefined && by === wanted;
  });
  return { own: message.fields.some(same), through: ways(message.fields), dicts: dicts.map((field) => field.name) };
}

/** The parts of the key of `kind` that the message does not say. */
const missingKeys = (model: Model, message: MessageDef, kind: string): string[] => model.kinds.get(kind)!.per!.filter((key) => !keySource(model, message, kind, key));

export function moduleItems(model: Model, module: string): string[] {
  const def = model.modules.get(module);
  if (!def) return [];
  return [...new Set([...def.writes, ...def.reads])];
}

// ------------------------------------------------------------------ static checks

function check(model: Model): void {
  const report = (kind: Problem['kind'], subject: string, detail: string) => model.problems.push({ kind, subject, detail });
  // `object Package = Part | Shield | Stack;`: one of object kinds; a thing is always one of them.
  // All of one sort: things on the floor, or records, never both.
  for (const kind of model.kinds.values()) for (const member of kind.union ?? []) {
    const of = model.kinds.get(member);
    if (kind.object && !of?.object) report('error', kind.name, `${kind.name} is one of ${kind.union!.join(', ')}, and ${member} is no object`);
    else if (!kind.object && (of?.tag !== 'entity' || of.object)) report('error', kind.name, `${kind.name} is one of ${kind.union!.join(', ')}, and ${member} is no entity: a record is one of records`);
  }
  // An object is the world's: only the world and devices touch it. A system knows of it only by being told,
  // so a record, a message or a module that names one, even by id, is wrong.
  const objectsIn = (type: TypeRef, into: string[] = []): string[] => {
    switch (type.t) {
      case 'optional': case 'list': case 'range': return objectsIn(type.of, into);
      case 'dict': objectsIn(type.key, into); return objectsIn(type.value, into);
      case 'tuple': type.items.forEach((item) => objectsIn(item, into)); return into;
      case 'id': case 'named': {
        const name = type.t === 'id' ? type.of : type.name;
        if (model.kinds.get(name)?.object) into.push(type.t === 'id' ? `id ${name}` : name);
        return into;
      }
      default: return into;
    }
  };
  const touches = (who: string, field: string, type: TypeRef) => {
    for (const name of objectsIn(type)) report('error', who, `${who}.${field} is ${name}, a thing on the floor: only the world and devices touch it; the system knows of it by what it is told, a record or a place`);
  };
  for (const kind of model.kinds.values()) if (kind.tag === 'entity' && !kind.object) for (const field of kind.fields) touches(kind.name, field.name, field.type);
  for (const message of model.messages.values()) if (!message.actor) for (const field of message.fields) touches(message.name, field.name, field.type);
  for (const [name, decl] of model.types) if (decl.d === 'type') {
    for (const field of decl.fields ?? []) touches(name, field.name, field.type);
    if (decl.alias) for (const object of objectsIn(decl.alias)) report('error', name, `${name} is ${object}, a thing on the floor: only the world and devices touch it`);
  }
  for (const domain of model.domains.values()) for (const name of domain.knows) {
    if (model.kinds.get(name.replace(/^id /, ''))?.object) report('error', domain.name, `${domain.name} knows ${name}, a thing on the floor: only the world and devices touch it`);
  }
  for (const def of model.modules.values()) for (const name of [...def.knows, ...def.writes, ...def.reads]) {
    if (model.kinds.get(name.replace(/^id /, ''))?.object) report('error', def.name, `${def.name} knows ${name}, a thing on the floor: only the world and devices touch it; a module knows of it by what it is told`);
  }
  for (const instance of model.instances) {
    const union = model.kinds.get(instance.kind)?.union;
    if (union) report('error', instance.name, `${instance.name} is a ${instance.kind}, which is one of ${union.join(', ')}: say which`);
  }
  // `element deck carries Package;` names kinds there are.
  for (const kind of model.kinds.values()) for (const field of kind.fields) for (const name of field.carries ?? []) {
    if (!model.kinds.has(name) && name !== 'Entity') report('error', `${kind.name}.${field.name}`, `carries ${name}, which is not described`);
  }
  // `Arm1 does pipeCracks`: one of its actions without values, which the parser cannot tell from a state.
  model.scenario = { ...model.scenario, stories: model.scenario.stories.map((story) => ({ ...story, lines: story.lines.map((line) => {
    if (line.l !== 'does') return line;
    const kind = model.kinds.get(partyOf(model, line.device));
    if (kind?.tag !== 'device' || kind.states.has(line.state) || !kind.actions.has(line.state)) return line;
    return { l: 'message' as const, from: line.device, message: line.state, values: [], given: [], to: [], src: line.src, at: line.at, does: true as const };
  }) })) };
  for (const module of model.modules.values()) for (const [verb, items] of [['writes', module.writes], ['reads', module.reads]] as const) for (const item of items) {
    const [kind, field] = item.split('.');
    if (!model.kinds.has(kind)) report('error', module.name, `${verb} ${item}, which is not described`);
    else if (field && !fieldType(model, kind, field)) report('error', module.name, `${verb} ${item}; ${kind} has no ${field}`);
    else if (verb === 'reads' && !model.data.has(item)) report('error', module.name, `reads ${item}, which no module writes`);
  }
  for (const [name, kind] of model.created) {
    if (!model.kinds.has(kind)) report('error', name, `created as unknown kind ${kind}`);
    if (model.instances.some((instance) => instance.name === name)) report('error', name, 'comes into being in a story but is also there from the start');
  }
  if (model.places.size) {
    for (const name of model.places.keys()) if (!model.modules.has(name) && !model.kinds.has(name) && !instanceKind(model, name)) report('error', name, 'has a place in the diagram but does not exist');
    for (const name of model.modules.keys()) if (!model.places.has(name)) report('error', name, 'has no place in the diagram');
  }
  // The layout's map is the logical view: every node instance is declared in it, nothing else is.
  for (const instance of model.instances) {
    const tag = model.kinds.get(instance.kind)?.tag;
    if (tag === 'node' && !instance.inMap) report('error', instance.name, `node ${instance.kind} ${instance.name} is declared outside the layout's map`);
    if (tag && tag !== 'node' && instance.inMap) report('error', instance.name, `${instance.kind} ${instance.name} is not a node; declare it outside the map`);
    if (instance.size && !instance.inMap) report('error', instance.name, `only a node in the map has a size: the area it names`);
  }
  for (const [name, lifecycle] of model.lifecycles) {
    if (!model.kinds.has(lifecycle.kind)) report('error', name, `unknown kind ${lifecycle.kind}`);
    for (const t of lifecycle.transitions) {
      if (!model.messages.has(t.on)) report('error', name, `${t.src}: unknown message ${t.on}`);
    }
  }
  checkHandlers(model, report);
  // The world changes by itself, and only the world does.
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'change') {
    const world = model.kinds.get(instanceKind(model, line.change.name) ?? '')?.tag === 'world';
    if (line.change.byItself && !world) report('error', lineOf(story, line.change.loc), `say who changes it: change ${line.change.name} by …`);
    if (!line.change.byItself && world) report('error', lineOf(story, line.change.loc), `${line.change.name} is the world: nobody in the design changes it (change ${line.change.name} { … })`);
  }
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'new' && model.kinds.get(line.instance.kind)?.tag === 'world') {
    report('error', lineOf(story, line.instance.loc), `${line.instance.kind} is the world: there is one, and it is there from the start`);
  }
  checkLists(model, (subject, detail) => report('error', subject, detail));
  checkCalculated(model, (subject, detail) => report('error', subject, detail));
  checkGiven(model, (subject, detail) => report('error', subject, detail));
  checkCircles(model, (subject, detail) => report('error', subject, detail));
  checkMakers(model, report);
  checkStaleCopies(model, (subject, detail) => report('stale-copy', subject, detail));
  checkFlows(model, (subject, detail) => report('error', subject, detail));
  for (const issue of model.issues) {
    const subject = `issue ${issue.name}`;
    if (!issue.doc) report('error', subject, 'has no comment: say in it what is wrong');
    for (const who of issue.by) if (!model.modules.has(who) && model.kinds.get(who)?.tag !== 'entity') report('error', subject, `${who} is not a module or a kind of people`);
    for (const item of issue.reads) {
      const [kind, field] = item.split('.');
      if (!model.kinds.has(kind)) report('error', subject, `reads ${item}, which is not described`);
      else if (field && !fieldType(model, kind, field)) report('error', subject, `reads ${item}; ${kind} has no ${field}`);
    }
  }
}

/** What writes a field: `mode = …`, or `self.mode = …`. */
function writesField(steps: Step[], name: string): Step | undefined {
  for (const step of steps) {
    if (step.s === 'assign' && ((step.target.k === 'name' && step.target.name === name) || (step.target.k === 'member' && step.target.field === name))) return step;
    const inner = writesField(innerSteps(step), name);
    if (inner) return inner;
  }
  return undefined;
}

/** Does a device take this message, in any of its states or at all? */
export function takes(kind: Kind, message: string): boolean {
  return kind.handlers.has(message) || [...kind.states.values()].some((state) => state.handlers.some((h) => h.message === message));
}

/**
 * States: a step or an `on` goes into one there is, with the values it takes, and calls an action there is; only such a
 * step changes the state; a story's `does` names one of its states.
 */
function checkStates(model: Model, report: (kind: Problem['kind'], subject: string, detail: string) => void): void {
  const steps = (body: Step[]): Step[] => body.flatMap((step) => [step, ...steps(innerSteps(step))]);
  for (const kind of model.kinds.values()) {
    if (kind.tag !== 'device') continue;
    const names = [...kind.states.keys()];
    const goesTo = (subject: string, name: string, args: number) => {
      const state = kind.states.get(name);
      if (!state) report('error', subject, names.length ? `${kind.name} has no state ${name}; it has ${names.join(', ')}` : `${kind.name} has no states: write them (in ${name} { … })`);
      else if (args !== state.params.length) report('error', subject, `${name} takes ${state.params.map((p) => p.name).join(', ') || 'nothing'}; given ${args}`);
    };
    const calls = (subject: string, name: string, args: number) => {
      const action = kind.actions.get(name);
      if (!action) report('error', subject, `${kind.name} has no action ${name}${kind.actions.size ? `; it has ${[...kind.actions.keys()].join(', ')}` : ''}`);
      // A fault is not something the device does: it comes when the scenario says.
      else if (action.fault) report('error', subject, `${name} is a fault of ${kind.name}: it is not done by ${kind.name}, and comes when a scenario says (… does ${name})`);
      else if (args !== action.params.length) report('error', subject, `${name} takes ${action.params.map((p) => p.name).join(', ') || 'nothing'}; given ${args}`);
    };
    // An until's steps are done in each dt: they only change values, also in the actions they call.
    const onlyValues = (subject: string, body: Step[], seen: Set<string>) => {
      for (const step of body) {
        if (step.s === 'if') onlyValues(subject, [...step.then, ...step.else], seen);
        else if (step.s === 'call') {
          const action = kind.actions.get(step.action);
          if (action && !seen.has(action.name)) onlyValues(subject, action.body, new Set([...seen, action.name]));
        } else if (step.s !== 'let' && step.s !== 'assign') report('error', subject, `${step.src}: an until's steps are done in each dt, and only change values (x = …, let, if, or an action that does only these)`);
      }
    };
    // A loop never ends by itself: a step after it in the same block is never done.
    const afterLoop = (subject: (step: Step) => string, body: Step[]) => {
      body.forEach((step, k) => {
        if (step.s === 'until' && step.loop && k < body.length - 1) report('error', subject(body[k + 1]), `${body[k + 1].src}: comes after a loop, which ends only when the device goes into another state`);
        if (step.s === 'if') { afterLoop(subject, step.then); afterLoop(subject, step.else); }
      });
    };
    const check = (subject: (step: Step) => string, body: Step[]) => {
      afterLoop(subject, body);
      for (const step of steps(body)) {
        if (step.s === 'go') goesTo(subject(step), step.state, step.args.length);
        if (step.s === 'call') calls(subject(step), step.action, step.args.length);
        if (step.s === 'until') onlyValues(subject(step), step.body, new Set());
      }
      const written = names.length ? writesField(body, 'mode') : undefined;
      if (written) report('error', subject(written), `${written.src}: a step that names a state goes into it (${names[0]};)`);
    };
    for (const action of kind.actions.values()) check((step) => `${kind.name}.${action.name}: ${step.src}`, action.body);
    // What goes wrong changes values; the device finds out with an `on`, or never does.
    for (const action of kind.actions.values()) if (action.fault) for (const step of steps(action.body)) {
      if (step.s === 'go') report('error', `${kind.name}.${action.name}: ${step.src}`, `${step.src}: a fault does not move ${kind.name} into a state; it changes what there is, and the device finds out with an on (on ${action.name}() => ${step.state};)`);
    }
    // A name given to a value must not hide one of the device's own fields.
    const hides = (subject: string, params: { name: string }[]) => {
      for (const p of params) if (kind.fields.some((f) => f.name === p.name)) report('error', subject, `${p.name} is ${kind.name}'s own field: give the value another name`);
    };
    for (const action of kind.actions.values()) hides(`${kind.name}.${action.name}`, action.params);
    for (const state of kind.states.values()) hides(`${kind.name}: ${state.src}`, state.params);
    for (const handler of [...kind.handlers.values(), ...[...kind.states.values()].flatMap((state) => state.handlers)]) hides(`${kind.name}: ${handler.src}`, handler.params.map((name) => ({ name })));
    const first = [...kind.states.values()][0];
    if (first?.params.length) report('error', `${kind.name}: ${first.src}`, `${kind.name} starts in ${first.name}, and nobody gives it ${first.params.map((p) => p.name).join(', ')}`);
    [...kind.states.values()].forEach((state, k) => {
      if (names.indexOf(state.name) < k) report('error', `${kind.name}: ${state.src}`, `${kind.name} already has a state ${state.name}`);
      // Going into it says the message of its name, with what the state was given and the device's own values.
      for (const field of model.messages.get(state.name)?.fields ?? []) {
        if (!state.params.some((p) => p.name === field.name) && !kind.fields.some((f) => f.name === field.name)) report('error', `${kind.name}: ${state.src}`, `going into ${state.name} says it, and ${state.name} carries ${field.name}: give the state or ${kind.name} a value named ${field.name}`);
      }
      check((step) => `${kind.name}: ${step.src}`, state.body);
    });
    // An `on` of the device holds in every state that has none for that message.
    for (const handler of [...kind.handlers.values(), ...[...kind.states.values()].flatMap((state) => state.handlers)]) {
      const subject = `${kind.name}: ${handler.src}`;
      const message = model.messages.get(handler.message);
      // `on pipeCracks()`: how the device finds out that one of its faults came.
      const fault = message?.actor === kind.name && kind.actions.get(handler.message)?.fault;
      if (!message || (message.actor && !fault)) report('error', subject, `${handler.message} is not a message${message?.actor === kind.name ? ` but an action of ${kind.name}; only a fault is found out with on` : ''}`);
      else if (handler.params.length !== message.fields.length) report('error', subject, `${handler.message} carries ${message.fields.map((f) => f.name).join(', ') || 'nothing'}; named ${handler.params.length}`);
      check(() => subject, handler.body);
    }
  }
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'does') {
    const kind = model.kinds.get(partyOf(model, line.device));
    if (kind?.tag !== 'device') report('error', lineOf(story, line.at), `${line.device} is not a device: only a device does something by itself`);
    else if (!kind.states.has(line.state)) report('error', lineOf(story, line.at), `${kind.name} has no state ${line.state}${kind.states.size ? `; it has ${[...kind.states.keys()].join(', ')}` : ''}`);
  }
}

/** A device told a message it has no `on` for does nothing with it. */
function checkHandlers(model: Model, report: (kind: Problem['kind'], subject: string, detail: string) => void): void {
  checkStates(model, report);
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'message' && !model.messages.get(line.message)?.actor) for (const to of line.to) {
    const kind = model.kinds.get(partyOf(model, to));
    if (kind?.tag === 'device' && !takes(kind, line.message)) report('unhandled', lineOf(story, line.at), `${to} is told ${line.message} and does nothing with it`);
  }
}

/** The issue that silences this read of somebody else's: by the reader, or the kind of person it is, and of the thing or its field. */
export function issueFor(model: Model, reader: string, readerKind: string | undefined, kind: string, field?: string): IssueDef | undefined {
  return model.issues.find((issue) => issue.by.some((who) => who === reader || who === readerKind) && issue.reads.some((item) => {
    const [of, only] = item.split('.');
    return isSubtype(model, kind, of) && (!only || only === field);
  }));
}

/** `= [ … ]` is for a thing that is a list, and the only way to give it one. */
function checkLists(model: Model, report: (subject: string, detail: string) => void): void {
  const check = (where: string, thing: Instance) => {
    const kind = model.kinds.get(thing.kind);
    if (!kind) return;
    if (thing.listed && !kind.list) report(where, `${kind.name} is not a list (entity ${kind.name} = List<…>;): give its fields, { field: value; }`);
    if (!thing.listed && kind.list && thing.fields.some((f) => f.name === 'list')) report(where, `${thing.name} is a list itself: ${thing.name} = [ … ];`);
  };
  for (const instance of model.instances) check(instance.name, instance);
  for (const story of model.scenario.stories) for (const line of story.lines) {
    const thing = givenIn(model, line);
    if (thing) check(lineOf(story, thing.loc), thing);
  }
}

/** A calculated field is worked out; nobody gives it a value. */
function checkCalculated(model: Model, report: (subject: string, detail: string) => void): void {
  const told = model.scenario.stories.flatMap((story) => story.lines.flatMap((line) => givenIn(model, line) ?? []));
  // In a story, the line itself is reported.
  for (const { name, kind, fields } of model.instances) for (const field of fields) {
    if (model.kinds.has(kind) && !fieldType(model, kind, field.name) && field.name !== 'list') report(name, `${kind} has no ${field.name}`);
  }
  for (const instance of [...model.instances, ...told]) for (const given of instance.fields) {
    const field = model.kinds.get(instance.kind)?.fields.find((f) => f.name === given.name);
    if (field && isCalculated(field)) report(`${instance.name}.${given.name}`, `is calculated (${field.init!.src}); it cannot be given`);
    else if (field?.lifecycle) {
      const states = model.lifecycles.get(`${instance.kind}.status`)?.states;
      if (states && given.value.k === 'name' && !states.includes(given.value.name)) report(`${instance.name}.status`, `is ${states.join(', ')}; given ${given.value.name}`);
    } else if (field) for (const detail of strayWords(model, instance.kind, field.type, given.value)) report(`${instance.name}.${given.name}`, detail);
  }
}

/** `limit: self.twice`, where `twice` is worked out from `limit`: there is nothing to begin with. In a `new` line, what it gives is worked out before. */
function checkCircles(model: Model, report: (subject: string, detail: string) => void): void {
  // `type Order { a: MW = b; b: MW = a; }`: a record is worked out whenever it is read, and would never end.
  for (const type of model.types.values()) if (type.d === 'type') {
    const calculated = new Map((type.fields ?? []).filter((f) => f.init).map((f) => [f.name, ownFields(model, type.name, f.init!, true)]));
    const reported = new Set<string>();
    const follow = (path: string[]): void => {
      for (const next of calculated.get(path.at(-1)!) ?? []) {
        if (next === path[0] && !path.some((field) => reported.has(field))) {
          report(`${type.name}.${next}`, `is worked out from itself: ${[...path, next].join(' from ')}`);
          path.forEach((field) => reported.add(field));
        } else if (!path.includes(next)) follow([...path, next]);
      }
    };
    for (const name of calculated.keys()) follow([name]);
  }
  const check = (where: string, { name, kind, fields }: Instance, isNew: boolean) => {
    const def = model.kinds.get(kind);
    const from = (field: string): string[] => {
      const given = fields.find((f) => f.name === field);
      const value = given ? (isNew ? undefined : given.value) : def?.fields.find((f) => f.name === field)?.init;
      return value ? ownFields(model, kind, value, !given) : [];
    };
    const reported = new Set<string>();
    const visit = (path: string[]): void => {
      for (const next of from(path.at(-1)!)) {
        if (next === path[0]) {
          if (!path.some((field) => reported.has(field))) report(where, `${name}.${path[0]} is worked out from itself: ${[...path, next].join(' from ')}`);
          path.forEach((field) => reported.add(field));
        } else if (!path.includes(next)) visit([...path, next]);
      }
    };
    // Calculated fields that use only each other are found when they are worked out.
    for (const field of def?.fields ?? []) if (!isCalculated(field)) visit([field.name]);
  };
  for (const instance of model.instances) check(instance.name, instance, false);
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'new') check(lineOf(story, line.instance.loc), line.instance, true);
}

/** A thing has a value for each of its fields from the start; what can be missing is said in the entity (`price: EUR?`). */
export const mustBeGiven = (field: FieldDecl): boolean => field.type.t !== 'optional' && !field.lifecycle && !field.init;

function checkGiven(model: Model, report: (subject: string, detail: string) => void): void {
  const check = (where: string, { kind, name, fields }: Instance) => {
    const def = model.kinds.get(kind);
    if (def?.tag !== 'entity') return;
    for (const field of def.fields) if (mustBeGiven(field) && !fields.some((f) => f.name === field.name)) {
      if (def.list && field.name === 'list') report(where, `${name} is a list, and is not given one: ${name} = [ … ];, or = [];`);
      else report(where, `${name} has no ${field.name}: give it one, or put a ? after its type if it can be missing`);
    }
  };
  for (const instance of model.instances) check(instance.name, instance);
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'new') check(lineOf(story, line.instance.loc), line.instance);
}

/** Bare words given where a text or a choice belongs, that name neither a choice nor anything else. */
function strayWords(model: Model, kind: string, type: TypeRef, value: Expr): string[] {
  if (type.t === 'optional') return strayWords(model, kind, type.of, value);
  if (type.t === 'list') return value.k === 'list' ? value.items.flatMap((item) => strayWords(model, kind, type.of, item)) : [];
  if (type.t === 'dict') return value.k === 'dict' || value.k === 'put' ? [...value.keys.flatMap((key) => strayWords(model, kind, type.key, key)), ...value.values.flatMap((item) => strayWords(model, kind, type.value, item))] : [];
  if (type.t !== 'named') return [];
  const decl = model.types.get(type.name);
  if (decl?.d === 'type' && decl.alias) return strayWords(model, kind, decl.alias, value);
  if (decl?.d === 'type' && value.k === 'record') return value.fields.flatMap((given) => {
    const field = decl.fields?.find((f) => f.name === given.name);
    return field ? strayWords(model, kind, field.type, given.value) : [];
  });
  if (value.k !== 'name' || instanceKind(model, value.name) || model.messages.has(value.name)) return [];
  const isOwn = fieldType(model, kind, value.name) && `${value.name} is a field of ${kind}: write self.${value.name}`;
  if (decl?.d === 'enum') return decl.values.includes(value.name) ? [] : [isOwn || `is ${decl.values.join(', ')}; given ${value.name}`];
  return type.name === 'Text' ? [isOwn || `is Text, written in quotes; given ${value.name}`] : [];
}

/** `Orders`, `id Order` or `Order.total`. */
export function isKnowable(model: Model, name: string): boolean {
  const [kind, field] = name.split('.');
  if (field) return Boolean(fieldType(model, kind, field));
  return name.startsWith('id ') ? model.kinds.has(name.slice(3)) : model.domains.has(name);
}

/** What a value is made of: `AnnOrder.total` → Order.total. */
function madeOf(model: Model, value: Expr): string[] {
  const found = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (typeof node !== 'object' || node === null) return;
    const e = node as Expr;
    if (e.k === 'member') {
      const kind = refersTo(behind(model, valueType(model, e.target)));
      if (model.kinds.has(kind) && fieldType(model, kind, e.field)) found.add(`${kind}.${e.field}`);
    }
    Object.values(e).forEach(visit);
  };
  visit(value);
  return [...found];
}

/** What the stories make a field of such a thing out of: Payment, total → Order.total. */
export const madeFrom = (model: Model, kind: string | undefined, field: string): string[] => model.scenario.stories.flatMap((story) => story.lines)
  .flatMap((line) => { const given = givenIn(model, line); return given && given.kind === kind ? given.fields : []; }).filter((given) => given.name === field).flatMap((given) => madeOf(model, given.value));

/**
 * What a module makes in the stories out of things of another part of the domain (a payment's total out of an
 * order's), as `[source, what it makes]`. Whoever makes a value has to know its sources; who is sent it does not.
 */
function makes(model: Model, module: string): [string, string][] {
  const made: [string, string][] = [];
  const add = (value: Expr, own: string | undefined, to: string) => {
    for (const from of madeOf(model, value)) if (domainOf(model, from.split('.')[0], 'names') !== own) made.push([from, to]);
  };
  for (const story of model.scenario.stories) for (const line of story.lines) {
    const given = givenIn(model, line);
    if (given) for (const { name, value } of given.fields) {
      const { kind } = given;
      if ((given.by === undefined ? itemFor(model, kind, name)?.owner : partyOf(model, given.by)) === module) add(value, domainOf(model, kind, 'names'), `${kind}.${name}`);
    }
    // `from AfterReserve`: made out of the whole thing.
    if (given?.by !== undefined && partyOf(model, given.by) === module) for (const source of given.from ?? []) {
      const from = instanceKind(model, source);
      if (from && domainOf(model, from, 'names') !== domainOf(model, given.kind, 'names')) made.push([from, given.kind]);
    }
    if (line.l === 'message' && line.from === module) line.values.forEach((value, k) => {
      add(value, domainOf(model, line.message, 'messages'), `${line.message}.${model.messages.get(line.message)?.fields[k]?.name ?? k + 1}`);
    });
  }
  return made;
}

/**
 * `new Payment DanPayment by Payments`, `change Lamp by Catalog`: somebody who exists; only the maker changes a
 * thing; a module gives values only to what it writes, and makes what it writes.
 */
function checkMakers(model: Model, report: (kind: Problem['kind'], subject: string, detail: string) => void): void {
  const makers = new Map<string, string>();
  // Whoever comes first makes it and owns it. Two parties of one kind may meet on one thing in another scenario, if not in these.
  // A module for each counts as one: whose site a thing is, is checked with its key.
  const either = new Map<string, Set<string>>();
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'new' && line.orChange && line.instance.by) either.set(line.instance.kind, new Set([...(either.get(line.instance.kind) ?? []), partyOf(model, line.instance.by)]));
  for (const [kind, parties] of either) if (parties.size > 1) report('owner', kind, `is made or changed by ${[...parties].join(' and by ')}: whoever comes first owns the one they meet on, and the other changes somebody else's`);
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'new' && line.instance.by) makers.set(line.instance.name, line.instance.by);
  for (const story of model.scenario.stories) for (const line of story.lines) {
    if (line.l === 'message') {
      const before = story.lines.slice(0, story.lines.indexOf(line));
      for (const message of new Set(line.values.flatMap((value) => messagesIn(model, value)))) {
        if (!heardBefore(before, message, line.from)) report('unheard', lineOf(story, line.at), `${line.from} uses ${message}, which it has not heard or said in this story`);
      }
    }
    const thing = givenIn(model, line);
    for (const value of line.l === 'message' ? line.values : (thing?.fields ?? []).map((f) => f.value)) {
      for (const odd of notCarried(model, value)) report('error', lineOf(story, line.l === 'message' ? line.at : thing!.loc), odd);
    }
    if (!thing?.by) continue;
    const { by, from = [], keyFrom = [], kind, name, fields, loc } = thing;
    const changes = line.l === 'change';
    // `new or change` is either, so it passes the checks of both.
    const either = line.l === 'new' && Boolean(line.orChange);
    if (!kind) { report('error', lineOf(story, loc), `${name} is changed, but no such thing is there or comes into being`); continue; }
    const before = story.lines.slice(0, story.lines.indexOf(line));
    for (const source of from) {
      if (!model.messages.has(source)) {
        if (!instanceKind(model, source)) report('error', lineOf(story, loc), `${name} is ${changes ? 'changed' : 'made'} from ${source}, which is not a message or a thing`);
      } else if (!heardBefore(before, source, by)) report('unheard', lineOf(story, loc), `${by} ${changes ? 'changes' : 'makes'} ${name} from ${source}, which it has not heard`);
    }
    for (const message of new Set([...keyFrom, ...fields.flatMap((part) => messagesIn(model, part.value))])) {
      if (!from.includes(message) && !heardBefore(before, message, by)) report('unheard', lineOf(story, loc), `${by} uses ${message}, which it has not heard or said in this story`);
    }
    const given = fields.map((field) => field.name);
    // It may be new, so what it uses of itself needs a value without this line: a key, a default.
    if (!changes) for (const field of fields) for (const missing of notYet(model, kind, field.value)) {
      report('error', lineOf(story, loc), `${name}.${field.name}: ${field.value.src} uses ${missing}, which has no value yet: only this line gives it one`);
    }
    for (const { name: field } of fields) {
      if (!(thing.listed && field === 'list') && !model.kinds.get(kind)?.fields.some((f) => f.name === field)) report('error', lineOf(story, loc), `${kind} has no ${field}`);
    }
    if (changes || either) {
      // `AddProduct` does not say which product: it can only make a new one.
      for (const source of from) {
        const message = model.messages.get(source);
        if (!message || isAbout(model, message, kind)) continue;
        // One of a module for each knows its own site: what the message leaves out of the key, the site, it knows.
        const own = moduleOf(model, by)?.per;
        const ownKey = (key: string) => Boolean(own && fieldType(model, kind, key) && isSubtype(model, refersTo(fieldType(model, kind, key)!), refersTo(own.type)));
        if (own && model.kinds.get(kind)!.per && missingKeys(model, message, kind).every(ownKey)) continue;
        const missing = model.kinds.get(kind)!.per && missingKeys(model, message, kind).map((key) => {
          const { through } = keyPlaces(model, message, kind, key);
          return { several: through.length > 1, text: through.length > 1 ? through.map((way) => [...way, key].join('.')).join(' and ') : `${key} (${plainType(model, fieldType(model, kind, key)!)})` };
        });
        const several = missing ? missing.filter((m) => m.several) : [];
        report('error', lineOf(story, loc), `${name} is changed from ${source}, which does not say which ${kind} it is about: ${several.length ? `it has ${several.map((m) => m.text).join(', ')}` : missing ? `it has no ${missing.map((m) => m.text).join(', ')}` : 'it can only make a new one'}`);
      }
      if (!fields.length) report('error', lineOf(story, loc), `${name} is changed, but the line does not say what changes: { field: value; }`);
      for (const field of given) if (model.lifecycles.get(`${kind}.status`)?.field === field) report('error', lineOf(story, loc), `${name}.${field} goes through its lifecycle: the messages move it`);
      const maker = makers.get(name);
      if (!either && maker !== undefined && maker !== by) report('owner', lineOf(story, loc), `${by} changes ${name}, which is ${maker}'s: only ${maker} changes it`);
    }
    if (!moduleOf(model, by)) {
      if (!instanceKind(model, by)) report('error', lineOf(story, loc), `${name} is ${changes ? 'changed' : 'made'} by ${by}, which is not a module, a person or a device`);
      else if (!changes) for (const writer of new Set([...model.data.values()].filter((d) => d.fact.kind === kind && !d.fact.field).map((d) => d.owner))) {
        report('owner', writer, `writes ${kind}, but ${by} makes ${name}: a thing is its maker's`);
      }
      continue;
    }
    for (const field of given) {
      const owner = itemFor(model, kind, field)?.owner;
      if (owner !== partyOf(model, by)) report('owner', by, `${changes ? 'changes' : 'makes'} ${name} and gives it ${field}, which ${owner ? `${owner} writes` : 'no module writes'}`);
    }
  }
}

/** The fields of the thing itself that a value uses: `self.traded`, and in the system file (`bare`) also `traded`. */
function ownFields(model: Model, kind: string, e: Expr, bare: boolean, bound: string[] = []): string[] {
  const record = model.types.get(kind);
  const fields = model.kinds.get(kind)?.fields ?? (record?.d === 'type' ? record.fields : undefined);
  const has = (name: string) => !bound.includes(name) && Boolean(fields?.some((f) => f.name === name));
  if (e.k === 'name') return bare && has(e.name) ? [e.name] : [];
  if (e.k === 'member' && e.target.k === 'name' && e.target.name === 'self') return fields?.some((f) => f.name === e.field) ? [e.field] : [];
  if (e.k === 'record') return e.fields.flatMap((field) => ownFields(model, kind, field.value, bare, bound));
  const names = e.k === 'let' ? [e.name] : e.k === 'quant' || e.k === 'count' || e.k === 'map' ? [e.name, ...(e.place ? [e.place] : [])] : [];
  const outside = e.k === 'let' ? e.value : 'source' in e ? e.source : undefined;
  return partsOf(e).flatMap((part) => ownFields(model, kind, part, bare, part === outside ? bound : [...bound, ...names]));
}

/** The fields that a value in a `new` line needs, also through calculated ones, and that only the line itself gives. */
function notYet(model: Model, kind: string, value: Expr): string[] {
  const def = model.kinds.get(kind);
  const seen = new Set<string>();
  const visit = (e: Expr, bare: boolean): string[] => ownFields(model, kind, e, bare).flatMap((name) => {
    if (seen.has(name) || def!.per?.includes(name)) return [];
    seen.add(name);
    const field = def!.fields.find((f) => f.name === name)!;
    return mustBeGiven(field) ? [name] : field.init ? visit(field.init, true) : [];
  });
  return visit(value, false);
}

/** `AddProduct.cost`, when the message carries no cost. */
function notCarried(model: Model, e: Expr): string[] {
  if (e.k === 'member' && e.target.k === 'name') {
    const [name] = messagesIn(model, e.target);
    const message = name && model.messages.get(name);
    if (message && !message.fields.some((f) => f.name === e.field)) return [`${name} has no ${e.field}; it carries ${message.fields.map((f) => f.name).join(', ') || 'nothing'}`];
  }
  return partsOf(e).flatMap((part) => notCarried(model, part));
}

const partsOf = (e: Expr): Expr[] => Object.values(e).flatMap((value) => (Array.isArray(value) ? value : [value]))
  .filter((value): value is Expr => Boolean(value) && typeof value === 'object' && 'k' in value);

/** The messages a value is taken from (`PlaceOrder.cart`). */
function messagesIn(model: Model, e: Expr): string[] {
  if (e.k === 'name') return model.messages.has(e.name) && !instanceKind(model, e.name) ? [e.name] : [];
  return partsOf(e).flatMap((value) => messagesIn(model, value));
}

/** Did the party hear or say the last such message in the lines before? An older one would be used without a word. */
const heardBefore = (before: StoryLine[], message: string, party: string): boolean => {
  const last = before.findLast((l) => l.l === 'message' && l.message === message);
  return last?.l === 'message' && (last.to.includes(party) || last.from === party);
};

/**
 * The fields with copies (`Cart.items`) that a story changes after the thing is made: the thing is worked on, and what
 * is in them is used as if it were current. Other changes (an order is told which payment is its own) leave a record a record.
 */
export function workedOn(model: Model, stories = model.scenario.stories, kindOf = (name: string) => instanceKind(model, name)): Map<string, Set<string>> {
  const whole = (type: TypeRef): boolean => (type.t === 'list' || type.t === 'optional' ? whole(type.of) : type.t === 'named' && model.kinds.get(type.name)?.tag === 'entity');
  const found = new Map<string, Set<string>>();
  for (const story of stories) for (const line of story.lines) {
    const change = changeIn(line);
    const kind = change && kindOf(change.name);
    for (const { name } of kind ? change.fields : []) {
      const type = fieldType(model, kind!, name);
      if (type && whole(type)) found.set(`${kind}.${name}`, new Set([...(found.get(`${kind}.${name}`) ?? []), lineOf(story, change!.loc)]));
    }
  }
  return found;
}

/** What a line changes, if it changes a thing that is there: a `change`, and a `new or change` too. */
const changeIn = (line: StoryLine): { name: string; fields: { name: string }[]; loc: SourceLocation } | undefined =>
  line.l === 'change' ? line.change : line.l === 'new' && line.orChange ? line.instance : undefined;

/** A field that is worked on, holding copies of a kind that is changed too, keeps each as it was when it was put in. */
function checkStaleCopies(model: Model, report: (subject: string, detail: string) => void): void {
  const changed = new Map<string, Set<string>>();
  for (const story of model.scenario.stories) for (const line of story.lines) {
    const change = changeIn(line);
    const kind = change && instanceKind(model, change.name);
    if (kind) changed.set(kind, new Set([...(changed.get(kind) ?? []), lineOf(story, change!.loc)]));
  }
  const whole = (type: TypeRef): string | undefined => (type.t === 'list' || type.t === 'optional' ? whole(type.of) : type.t === 'named' && model.kinds.get(type.name)?.tag === 'entity' ? type.name : undefined);
  for (const [name, where] of workedOn(model)) {
    const kind = name.split('.')[0];
    const of = whole(fieldType(model, kind, name.split('.')[1])!);
    if (!of || !changed.has(of)) continue;
    report(name, `holds copies of ${of}, and each stays as it was when it was put in. ${of} is changed (${[...changed.get(of)!][0]}), and so is a ${kind} after it is made (${[...where][0]}): it is used as if all were current`);
  }
}

/** Stories: who takes part, and whether the owner of a fact takes part in the messages that change it. */
function checkFlows(model: Model, report: (subject: string, detail: string) => void): void {
  for (const flow of model.flows) for (const end of [flow.from, ...flow.to]) {
    if (!model.modules.has(end) && !model.kinds.has(end)) report(`${flow.story}, ${flow.file ? `${flow.file} ` : ''}line ${flow.line}`, `${end} is not a module or a person`);
  }
  for (const story of model.scenario.stories) if (story.every) for (const line of story.lines) if (line.l === 'new' && !line.orChange) {
    report(lineOf(story, line.instance.loc), `${line.instance.name} would come into being again each time the story repeats`);
  }
  // The same line, unrolled from a `for`, makes the same name again.
  const born = new Map<string, SourceLocation>();
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'new' && !line.orChange) {
    const { name, loc } = line.instance;
    const before = born.get(name);
    // Something with a key is a matter for the run: there is one of it, and the design makes a second.
    if (!line.instance.keys && before?.line === loc.line && before.column === loc.column) report(lineOf(story, loc), `${name} would come into being again ${loc.scene ? `each time ${loc.scene.name} is played: its name has to be given to the scene` : 'in each pass of the loop: its name has to come from the list'}`);
    born.set(name, loc);
  }
  for (const story of model.scenario.stories) for (const other of story.after) {
    if (!model.scenario.stories.some((s) => s.name === other)) report(lineOf(story), `starts after ${other}, which is not a story`);
  }
  // A thing on the floor is the world's: a message, said between parties, and a record never name one.
  const objectsNamed = (e: unknown, into = new Set<string>()): Set<string> => {
    if (!e || typeof e !== 'object') return into;
    if (Array.isArray(e)) { e.forEach((item) => objectsNamed(item, into)); return into; }
    const x = e as Record<string, unknown>;
    if (x.k === 'name' && typeof x.name === 'string' && model.kinds.get(instanceKind(model, x.name) ?? '')?.object) into.add(x.name);
    for (const [key, value] of Object.entries(x)) if (key !== 'src' && key !== 'at' && key !== 'loc') objectsNamed(value, into);
    return into;
  };
  const onTheFloor = (name: string) => `${name}, a thing on the floor: only the world and devices touch it; the system knows of it by what it is told, a place or a record`;
  for (const story of model.scenario.stories) for (const line of story.lines) {
    if (line.l === 'message' && !model.messages.get(line.message)?.actor) for (const name of objectsNamed(line.values)) report(lineOf(story, line.at), `${line.message} names ${onTheFloor(name)}`);
    const made = givenIn(model, line);
    if (made && !model.kinds.get(made.kind)?.object) for (const name of objectsNamed(made.fields)) report(lineOf(story, line.l === 'new' ? line.instance.loc : (line as { at?: SourceLocation }).at), `${made.name} names ${onTheFloor(name)}`);
  }
  // The lines against the message types.
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'message') {
    const where = lineOf(story, line.at);
    const fields = model.messages.get(line.message)?.fields;
    if (!fields) { report(where, `message ${line.message} is not defined`); continue; }
    const { actor } = model.messages.get(line.message)!;
    if (!actor && line.does) report(where, `${line.message} is a message, not an action: tell somebody (${line.from} -> ${line.message}(…) -> Whom)`);
    else if (!actor && !line.to.length) report(where, `nobody is told ${line.message}`);
    if (actor && !line.to.length && !line.does) report(where, `${line.message} is an action that ${line.from} does by itself: ${line.from} does ${line.src.replace(/^\w+\s*->\s*/, '')}`);
    if (actor && line.to.length) report(where, `${line.message} is an action of ${actor}: tell ${line.to.join(', ')} a message it has an \`on\` for`);
    else if (actor && partyOf(model, line.from) !== actor) report(where, `${line.message} is an action of ${actor}; ${line.from} is not one`);
    // What is optional at the end can be left out.
    const enough = line.values.length <= fields.length && fields.slice(line.values.length).every((field) => field.type.t === 'optional');
    if (!enough) report(where, `${line.message} carries ${fields.map((f) => f.name).join(', ') || 'nothing'}; given ${line.values.length} value${line.values.length === 1 ? '' : 's'}`);
    else fields.slice(0, line.values.length).forEach((field, k) => {
      const label = (type: TypeRef): string => {
        switch (type.t) {
          case 'word': return 'a word';
          case 'unit': return [type.times.join('*'), ...type.per].join('/');
          case 'range': return `Range<${label(type.of)}>`;
          case 'list': return `List<${label(type.of)}>`;
          case 'dict': return `Dict<${label(type.key)}, ${label(type.value)}>`;
          case 'tuple': return `(${type.items.map(label).join(', ')})`;
          default: return refersTo(type);
        }
      };
      const check = (type: TypeRef, value: Expr, vars: Vars = new Map(), what = `${line.message}.${field.name}`): void => {
        if (value.k === 'if') { check(type, value.then, vars, what); check(type, value.else, vars, what); return; }
        if (value.k === 'let') { check(type, value.body, new Map([...vars, [value.name, valueType(model, value.value, vars)]]), what); return; }
        if (type.t === 'optional') { if (value.k !== 'none') check(type.of, value, vars, what); return; }
        const wanted = `${what} is ${label(type)}`;
        if (value.k === 'none') { report(where, `${wanted}; given none`); return; }
        // What is put into a list is checked one by one: `[lower, upper]`, `trades + [T2]`, `map(t in Trade: t)`.
        const item = listOf(model, type);
        if (item && value.k === 'list') { value.items.forEach((one) => check(item, one, vars, what)); return; }
        if (item && value.k === 'map' && !value.key) { check(item, value.body, itemVars(model, value, vars), what); return; }
        const isList = (e: Expr) => Boolean(listOf(model, valueType(model, e, vars)));
        if (item && value.k === 'binary' && value.op === '+' && isList(value)) {
          for (const side of [value.left, value.right]) check({ t: 'optional', of: isList(side) ? type : item }, side, vars, what);
          return;
        }
        // `{14:00: -1}`: each key and each value.
        const dict = behind(model, type);
        if (dict.t === 'dict' && value.k === 'dict') { value.keys.forEach((key, k) => { check(dict.key, key, vars, what); check(dict.value, value.values[k], vars, what); }); return; }
        if (dict.t === 'dict' && value.k === 'map' && value.key) { const inner = itemVars(model, value, vars); check(dict.key, value.key, inner, what); check(dict.value, value.body, inner, what); return; }
        if (dict.t === 'dict' && value.k === 'binary' && ['+', '-'].includes(value.op)) { check(type, value.left, vars, what); check(type, value.right, vars, what); return; }
        const choice = behind(model, type);
        const choices = choice.t === 'named' ? model.types.get(choice.name) : undefined;
        if (choices?.d === 'enum' && value.k === 'name' && !vars.has(value.name)) {
          if (!choices.values.includes(value.name)) report(where, `${what} is ${choices.values.join(', ')}; given ${value.name}`);
          return;
        }
        // `{ side: buy; power: 1; }`: each field. Which fields it has, and a record written with commas, are reported with the units.
        const record = behind(model, type);
        const decl = record.t === 'named' ? model.types.get(record.name) : undefined;
        if (decl?.d === 'type' && decl.fields && value.k === 'dict') return;
        if (decl?.d === 'type' && decl.fields && value.k === 'record') {
          for (const given of value.fields) {
            const own = decl.fields.find((f) => f.name === given.name);
            if (own && !isCalculated(own)) check(own.type, given.value, vars, `${decl.name}.${own.name}`);
          }
          return;
        }
        if (record.t === 'named' && model.kinds.has(record.name) && value.k === 'record') { report(where, `${wanted}, a thing that somebody makes (new ${record.name} … by …), not a record: name it`); return; }
        if (record.t === 'named' && model.kinds.get(record.name)?.list && listOf(model, valueType(model, value, vars))) { report(where, `${wanted}, a list that somebody makes and owns (new ${record.name} … by … = ${value.src};): name it`); return; }
        // From one quantity to another: its units are checked with the units.
        if (type.t === 'range' && value.k === 'range') return;
        const given = valueType(model, value, vars);
        if (isUnknown(given)) report(where, `${wanted}; cannot tell what ${value.src} is`);
        else if (!fits(model, type, given)) report(where, `${wanted}; given ${label(given)}`);
      };
      if (!skipped.has(line.values[k])) check(field.type, line.values[k]);
    });
  }
  // A module that lists its messages lists all of them.
  for (const module of model.modules.values()) for (const verb of ['receives', 'sends'] as const) {
    const listed = module.declared[verb];
    for (const name of listed) if (!model.messages.has(name)) report(module.name, `${verb} ${name}, which is not defined`);
    if (listed.length) for (const name of module[verb]) if (model.messages.has(name) && !listed.includes(name)) report(module.name, `${verb} ${name}, which its definition does not list`);
  }
  // A device that stands in the system, beside the modules, says what it knows, and is checked alike.
  for (const kind of model.kinds.values()) if (kind.tag === 'device') {
    reportMustKnow(model, kind.name, kind.knows ?? []);
  }
  for (const module of model.modules.values()) reportMustKnow(model, module.name, module.knows);
  // A message moves a status, so the status's owner must send or hear it.
  const keeps = (kind: string, field: string, message: string) => {
    const def = model.messages.get(message);
    const flows = model.flows.filter((flow) => flow.message === message);
    if (!def || !flows.length) return; // this scenario does not play it
    if (!isAbout(model, def, kind)) report(`${kind}.${field}`, `${message} does not say which ${kind} it is about`);
    const owner = itemFor(model, kind, field)?.owner;
    if (!owner) return; // a person's or a device's: theirs
    const heard = flows.map((flow) => flow.from === owner || flow.to.includes(owner));
    // Many devices say the same thing to different modules: the owner hears its own.
    const fine = flows.every((flow) => model.kinds.get(flow.from)?.tag === 'device') ? heard.some(Boolean) : heard.every(Boolean);
    if (!fine) report(`${kind}.${field}`, `${owner} writes it but does not send or hear ${message}`);
  };
  for (const lifecycle of model.lifecycles.values()) {
    for (const message of new Set(lifecycle.transitions.map((t) => t.on))) keeps(lifecycle.kind, lifecycle.field, message);
  }
}
