// Resolves parsed system, layout and scenario files into one model, and runs the static checks.

import type {
  ActionDecl, Decl, Edge, Expr, Fact, FieldDecl, Instance, LayoutFile, DeviceNodeDecl, Rule, Scenario, ScenarioFile, Step,
  SystemFile, Transition, TypeRef,
} from '../language/ast.ts';

export type KindTag = 'node' | 'device' | 'entity';

export interface Kind {
  name: string;
  tag: KindTag;
  doc: string;
  /** Has a `location` (a place or a carrier) and moves continuously. */
  located: boolean;
  /** Other entities can be located on it. A carrier is not a place. */
  carries?: string[] | 'many';
  /** A place that takes several things. */
  holds?: string[] | 'many';
  fields: FieldDecl[];
  /** Nodes a device brings with it (`node entry at first(path);`). */
  nodes: DeviceNodeDecl[];
  /** For a device that carries: the point where carried things are (`carries Entity at tool`). */
  carryAt?: Expr;
  actions: Map<string, ActionDecl>;
  rules: Rule[];
}

export interface KnowledgeItem { name: string; owner: string; facts: Fact[]; doc: string }

/** A part of the domain to understand: its kinds, types and messages. */
export interface DomainDef { name: string; doc: string; names: Set<string>; messages: Set<string> }

export interface ModuleDef {
  name: string;
  doc: string;
  /** The domains it understands. */
  knows: string[];
  /** The questions this module answers. Scenarios play them; the module never implements them. */
  decides: string[];
  writes: string[];
  reads: string[];
  receives: string[];
  /** Signals the module is wired to only from devices and nodes in an area. */
  receiveAreas: Record<string, string>;
  sends: string[];
  commands: { kind: string; action: string; area?: string }[];
}

/** The states of an entity (`Cargo.status`) and the allowed moves between them. The first state is initial. */
export interface LifecycleDef { kind: string; field: string; states: string[]; transitions: Transition[] }

/** A message between modules, or a signal: sent by the world, from a device or node (`emit`). `device`: an action of that kind of device, told to it in a story. */
export interface MessageDef { name: string; signal: boolean; device?: string; fields: FieldDecl[] }
/** Who tells whom, as the stories play it. An end is a module, or an entity kind for people (`Customer`). */
export interface FlowDef { from: string; message: string; to: string[]; line: number; story: string }
export interface ConstraintDef { name: string; kind: string; formula: Expr; doc: string }

export interface Finding {
  kind: 'must-know' | 'leak' | 'unknowable-send' | 'owned-twice' | 'model';
  subject: string;
  detail: string;
}

export interface Model {
  name: string;
  kinds: Map<string, Kind>;
  types: Map<string, Decl & ({ d: 'type' } | { d: 'enum' })>;
  domains: Map<string, DomainDef>;
  /** Data items: who writes what. */
  knowledge: Map<string, KnowledgeItem>;
  modules: Map<string, ModuleDef>;
  messages: Map<string, MessageDef>;
  flows: FlowDef[];
  constraints: ConstraintDef[];
  /** Keyed by `Kind.field`. */
  lifecycles: Map<string, LifecycleDef>;
  /** Fields marked `key` in record types: reports show such a record by its key. */
  keyFields: Set<string>;
  /** Entities the scenario's decisions create, by name → kind. Until created, the name is none. */
  created: Map<string, string>;
  /** Layout and scenario instances, in declaration order (layout first). */
  instances: Instance[];
  areas: Map<string, Expr[]>;
  /** The layout's logical map (unresolved; the runtime resolves names to nodes and devices). */
  edges: Edge[];
  /** Map nodes that stand for several nodes. */
  nodeGroups: LayoutFile['groups'];
  /** Where the player draws modules and kinds of people, if the layout has a diagram (percent across, down). */
  places: Map<string, [number, number]>;
  scenario: Scenario;
  findings: Finding[];
}

export const builtinTypes = new Set(['Number', 'Length', 'Duration', 'Bool', 'Point', 'Path', 'Text', 'Node', 'Location', 'Entity', 'Device']);
const supertypes: Record<KindTag, string> = { node: 'Node', device: 'Device', entity: 'Entity' };

export function buildModel(system: SystemFile, layout: LayoutFile, scenarios: ScenarioFile, scenarioName?: string): Model {
  const scenario = resolveScenario(scenarios, scenarioName);
  const model: Model = {
    name: system.name,
    kinds: new Map(),
    types: new Map(),
    domains: new Map(),
    knowledge: new Map(),
    modules: new Map(),
    messages: new Map(),
    flows: [],
    constraints: [],
    lifecycles: new Map(),
    keyFields: new Set(),
    created: new Map(),
    instances: [...layout.instances, ...scenario.instances],
    areas: new Map(layout.areas.map((area) => [area.name, area.members])),
    edges: layout.edges ?? [],
    nodeGroups: layout.groups ?? [],
    places: new Map(layout.places.map((p) => [p.name, p.at])),
    scenario,
    findings: [],
  };
  for (const decl of system.decls) if (decl.d === 'domain') {
    const names = (of: string[]) => new Set(decl.body.filter((inner) => of.includes(inner.d)).map((inner) => inner.name));
    model.domains.set(decl.name, { name: decl.name, doc: decl.doc, names: names(['entity', 'device', 'type', 'enum']), messages: names(['message']) });
  }
  for (const decl of system.decls.flatMap((d) => (d.d === 'domain' ? d.body : [d]))) {
    switch (decl.d) {
      case 'type': case 'enum':
        model.types.set(decl.name, decl);
        if (decl.d === 'type') for (const field of decl.fields ?? []) if (field.key) model.keyFields.add(field.name);
        break;
      case 'node': case 'device': case 'entity':
        model.kinds.set(decl.name, {
          name: decl.name, tag: decl.d, doc: decl.doc, located: Boolean(decl.located), carries: decl.carries, carryAt: decl.carryAt, holds: decl.holds, fields: decl.fields, nodes: decl.nodes,
          actions: new Map(decl.actions.map((action) => [action.name, action])), rules: decl.rules,
        });
        break;
      case 'knowledge': model.knowledge.set(decl.name, { name: decl.name, owner: decl.owner, facts: decl.facts, doc: decl.doc }); break;
      case 'module': model.modules.set(decl.name, { name: decl.name, doc: decl.doc, knows: decl.knows, decides: decl.decides, writes: decl.writes, reads: decl.reads, receives: decl.receives, receiveAreas: decl.receiveAreas, sends: decl.sends, commands: decl.commands }); break;
      case 'message': model.messages.set(decl.name, { name: decl.name, signal: decl.signal, fields: decl.fields }); break;
      case 'constraint': model.constraints.push({ name: decl.name, kind: decl.kind, formula: decl.formula, doc: decl.doc }); break;
    }
  }
  // A device that is part of the domain is told what to do like anyone else: each of its actions is a message to it.
  for (const decl of system.decls) if (decl.d === 'domain') for (const device of decl.body) if (device.d === 'device') for (const action of device.actions) {
    const other = model.messages.get(action.name);
    if (other) { model.findings.push({ kind: 'model', subject: `${device.name}.${action.name}`, detail: `${action.name} is already ${other.device ? `an action of ${other.device}` : 'a message'}` }); continue; }
    model.messages.set(action.name, { name: action.name, signal: false, device: device.name, fields: action.params.map((param) => ({ ...param, state: false, at: device.at })) });
    model.domains.get(decl.name)!.messages.add(action.name);
  }
  // `status: lifecycle;` starts in the first state of `lifecycle Order { … }`.
  for (const decl of system.decls.flatMap((d) => (d.d === 'domain' ? d.body : [d]))) if (decl.d === 'lifecycle') {
    const states = [...new Set(decl.transitions.flatMap((t) => [t.from, t.to]))];
    const status = model.kinds.get(decl.name)?.fields.find((f) => f.lifecycle);
    if (!status) { model.findings.push({ kind: 'model', subject: `lifecycle ${decl.name}`, detail: `${decl.name} has no \`status: lifecycle;\`` }); continue; }
    status.init = { k: 'name', name: states[0], src: states[0] };
    model.lifecycles.set(`${decl.name}.status`, { kind: decl.name, field: 'status', states, transitions: decl.transitions });
  }
  for (const kind of model.kinds.values()) if (kind.fields.some((f) => f.lifecycle) && !model.lifecycles.has(`${kind.name}.status`)) {
    model.findings.push({ kind: 'model', subject: `${kind.name}.status`, detail: `there is no \`lifecycle ${kind.name} { … }\`` });
  }
  const collect = (steps: Step[]) => {
    for (const step of steps) {
      if (step.s === 'create' && step.name) model.created.set(step.name, step.kind);
      if (step.s === 'forall') collect(step.body);
    }
  };
  for (const rule of scenario.rules) collect(rule.body);
  for (const story of scenario.stories) for (const line of story.lines) if (line.l === 'new') model.created.set(line.instance.name, line.instance.kind);
  // `writes: Order, Parcel.status;` names data directly: each is then an item of its own, owned by the writer.
  const direct = (name: string) => model.kinds.has(name.split('.')[0]) && !model.knowledge.has(name);
  for (const module of model.modules.values()) for (const name of module.writes.filter(direct)) {
    const [kind, field] = name.split('.');
    model.knowledge.set(name, { name, owner: module.name, facts: [{ kind, field, src: name }], doc: '' });
  }
  // What a device does is the world's: `reads: Battery` sees it live.
  for (const module of model.modules.values()) for (const name of module.reads.filter(direct)) {
    const [kind, field] = name.split('.');
    if (model.kinds.get(kind)!.tag === 'device' && !itemFor(model, kind, field ?? '')) model.knowledge.set(name, { name, owner: 'world', facts: [{ kind, field, src: name }], doc: '' });
  }
  // A read is of the item that holds it: `reads: Product.price` is part of Catalog's `Product`.
  for (const module of model.modules.values()) module.reads = [...new Set(module.reads.map((name) => {
    if (!direct(name)) return name;
    const [kind, field] = name.split('.');
    return (field ? itemFor(model, kind, field) : undefined)?.name ?? name;
  }))];
  playedFlows(model);
  check(model);
  return model;
}

/** Type of a value in a story: the kind of the thing it names, or what a number or text is. */
function valueType(model: Model, value: Expr): TypeRef {
  if (value.k === 'num') return { t: 'named', name: 'Number' };
  if (value.k === 'str') return { t: 'named', name: 'Text' };
  // `LampStock.availability`: what that thing's record says.
  if (value.k === 'member') {
    const of = valueType(model, value.target);
    const type = of.t === 'symbol' ? undefined : fieldType(model, refersTo(of), value.field);
    return type ?? { t: 'symbol' };
  }
  const kind = value.k === 'name' ? model.created.get(value.name) ?? model.instances.find((i) => i.name === value.name)?.kind : undefined;
  return kind ? { t: 'named', name: kind } : { t: 'symbol' };
}

/** Who tells whom, read from the stories. */
function playedFlows(model: Model): void {
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'message') {
    const from = partyOf(model, line.from);
    const to = line.to.map((party) => partyOf(model, party));
    model.flows.push({ from, message: line.message, to, line: line.at.line, story: story.name });
    const add = (list: string[] | undefined) => { if (list && !list.includes(line.message)) list.push(line.message); };
    add(model.modules.get(from)?.sends);
    to.forEach((party) => add(model.modules.get(party)?.receives));
  }
}

/** The domain that defines a kind, a type or a message. */
const domainOf = (model: Model, name: string, what: 'names' | 'messages') => [...model.domains.values()].find((domain) => domain[what].has(name))?.name;

/** The kinds and types one gets to see with a value of this type. An id shows nothing of what it stands for. */
function contents(model: Model, type: TypeRef, into = new Set<string>()): Set<string> {
  for (const name of typeNames(model, type, new Set())) {
    if (into.has(name)) continue;
    into.add(name);
    for (const field of model.kinds.get(name)?.fields ?? []) contents(model, field.type, into);
  }
  return into;
}

/**
 * What each module has to understand, and why: the domain of every message it sends or hears, the
 * domain of everything such a message carries in full, and the domain of the data it reads or writes.
 */
export function mustKnow(model: Model, module: string): Map<string, Set<string>> {
  const needed = new Map<string, Set<string>>();
  const because = (domain: string | undefined, why: string) => {
    if (domain) needed.set(domain, (needed.get(domain) ?? new Set()).add(why));
  };
  const def = model.modules.get(module)!;
  for (const name of new Set([...def.sends, ...def.receives])) {
    const own = domainOf(model, name, 'messages');
    because(own, name);
    for (const field of model.messages.get(name)?.fields ?? []) for (const type of contents(model, field.type)) {
      const domain = domainOf(model, type, 'names');
      if (domain !== own) because(domain, `${name} carries ${type}`);
    }
  }
  for (const [verb, items] of [['writes', def.writes], ['reads', def.reads]] as const) for (const item of items) {
    for (const fact of model.knowledge.get(item)?.facts ?? []) because(domainOf(model, fact.kind, 'names'), `${verb} ${item}`);
  }
  return needed;
}

/** Are these the same type, seen through aliases (`type Price = Number`)? */
function sameType(model: Model, a: TypeRef, b: TypeRef): boolean {
  const plain = (type: TypeRef): string => {
    if (type.t === 'id') return type.of;
    if (type.t !== 'named') return type.t;
    const decl = model.types.get(type.name);
    return decl?.d === 'type' && decl.alias ? plain(decl.alias) : type.name;
  };
  return plain(a) === plain(b);
}

/** The values of a message that a field kept `from` it could take: the one of the same name, else by type. */
export function carries(model: Model, message: MessageDef, field: FieldDecl): string[] {
  const type = field.type.t === 'list' ? field.type.of : field.type;
  const fits = message.fields.filter((f) => sameType(model, f.type, type)).map((f) => f.name);
  return fits.includes(field.name) ? [field.name] : fits;
}

function resolveScenario(file: ScenarioFile, name?: string): Scenario {
  const byName = new Map(file.scenarios.map((scenario) => [scenario.name, scenario]));
  const chosen = name ? byName.get(name) : file.scenarios[0];
  if (!chosen) throw new Error(`unknown scenario ${name}; known: ${[...byName.keys()].join(', ')}`);
  const resolve = (scenario: Scenario, seen: Set<string>): Scenario => {
    if (!scenario.extends) return scenario;
    if (seen.has(scenario.name)) throw new Error(`scenario ${scenario.name} extends itself`);
    const base = byName.get(scenario.extends);
    if (!base) throw new Error(`scenario ${scenario.name} extends unknown ${scenario.extends}`);
    const parent = resolve(base, new Set([...seen, scenario.name]));
    const dropped = new Set(scenario.without);
    for (const label of dropped) {
      if (!parent.rules.some((rule) => rule.label === label)) throw new Error(`scenario ${scenario.name}: no step labelled ${label} in ${parent.name}`);
    }
    // A variation can start from another state: an instance it declares under a name the base
    // already has replaces the base's (same kind), in the base's place.
    const own = new Map(scenario.instances.map((instance) => [instance.name, instance]));
    for (const instance of parent.instances) {
      const replacement = own.get(instance.name);
      if (replacement && replacement.kind !== instance.kind) {
        throw new Error(`scenario ${scenario.name}: ${instance.name} is a ${instance.kind} in ${parent.name}, not a ${replacement.kind}`);
      }
    }
    const replaced = parent.instances.map((instance) => own.get(instance.name) ?? instance);
    const added = scenario.instances.filter((instance) => !parent.instances.some((p) => p.name === instance.name));
    return {
      ...scenario,
      until: scenario.until ?? parent.until,
      instances: [...replaced, ...added],
      arrivals: [...parent.arrivals, ...scenario.arrivals],
      rules: [...parent.rules.filter((rule) => !rule.label || !dropped.has(rule.label)), ...scenario.rules],
      stories: [...parent.stories, ...scenario.stories],
    };
  };
  return resolve(chosen, new Set());
}

// ------------------------------------------------------------------ types and knowledge coverage

export function isLocated(model: Model, kind: string): boolean {
  return Boolean(model.kinds.get(kind)?.located);
}

/** Is `kind` the same as, or a subtype of, `type`? A `Location` is a place or a carrier. */
export function isSubtype(model: Model, kind: string, type: string): boolean {
  if (kind === type) return true;
  const decl = model.kinds.get(kind);
  if (!decl) return false;
  if (supertypes[decl.tag] === type) return true;
  return type === 'Location' && (decl.tag === 'node' || Boolean(decl.carries));
}

function typeNames(model: Model, type: TypeRef, into: Set<string>, seen = new Set<string>()): Set<string> {
  switch (type.t) {
    case 'optional': case 'list': return typeNames(model, type.of, into, seen);
    case 'map': typeNames(model, type.key, into, seen); return typeNames(model, type.value, into, seen);
    case 'tuple': type.items.forEach((item) => typeNames(model, item, into, seen)); return into;
    case 'symbol': case 'id': return into;
    case 'named': {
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
  return model.kinds.get(kind)?.fields.find((decl) => decl.name === field)?.type;
}

/**
 * Type names a knowledge fact makes known: the kind itself and the types of the facts it names. A
 * field fact on a supertype (`Entity.location`) makes known only the kinds that have that field.
 */
export function factTypes(model: Model, fact: Fact): Set<string> {
  const kind = model.kinds.get(fact.kind);
  const into = new Set(kind || !fact.field ? [fact.kind] : []);
  if (fact.field && !kind) {
    for (const k of model.kinds.values()) if (isSubtype(model, k.name, fact.kind) && fieldType(model, k.name, fact.field)) into.add(k.name);
  }
  if (fact.field) {
    const type = fieldType(model, fact.kind, fact.field);
    if (type) typeNames(model, type, into);
  } else if (kind) {
    kind.fields.forEach((field) => typeNames(model, field.type, into));
  }
  return into;
}

/** The knowledge item that holds a fact (`Order.status`), field-specific items first. */
export function itemFor(model: Model, kind: string, field: string): KnowledgeItem | undefined {
  const items = [...model.knowledge.values()];
  const match = (exact: boolean) => items.find((k) => k.facts.some((f) =>
    isSubtype(model, kind, f.kind) && (exact ? f.field === field : !f.field)));
  return match(true) ?? match(false);
}

/** The end of a flow a name stands for: the module itself, or a person's kind (Ann → Customer). */
export function partyOf(model: Model, name: string): string {
  if (model.modules.has(name)) return name;
  return model.instances.find((instance) => instance.name === name)?.kind ?? name;
}

/** `left: Number = e` without `state`: worked out from other things after every event, written by nobody. */
export const isCalculated = (field: FieldDecl): boolean => Boolean(field.init) && !field.state;

/** The kind a field refers to, in full or by id. */
export const refersTo = (type: TypeRef): string => (type.t === 'named' ? type.name : type.t === 'id' ? type.of : '');

/**
 * Can a message say which `kind` it is about? It names one, names something that refers to one (a
 * parcel: its order), or names what one refers to (an order: the payment for it).
 */
export function isAbout(model: Model, message: MessageDef, kind: string): boolean {
  const links = (name: string) => (model.kinds.get(name)?.fields ?? []).map((field) => refersTo(field.type)).filter((to) => model.kinds.has(to));
  const named = message.fields.map((field) => refersTo(field.type));
  const near = [...named, ...named.flatMap(links)];
  return near.includes(kind) || links(kind).some((to) => near.includes(to));
}

export function moduleItems(model: Model, module: string): string[] {
  const def = model.modules.get(module);
  if (!def) return [];
  return [...new Set([...def.writes, ...def.reads])];
}

export function knownTypes(model: Model, module: string): Set<string> {
  const known = new Set<string>();
  for (const item of moduleItems(model, module)) {
    for (const fact of model.knowledge.get(item)?.facts ?? []) factTypes(model, fact).forEach((type) => known.add(type));
  }
  // A module knows the kinds of the devices it may command.
  for (const right of model.modules.get(module)?.commands ?? []) known.add(right.kind);
  return known;
}

/** A type is known if it, or one of its supertypes, is known. */
export function typeKnown(model: Model, known: Set<string>, type: string): boolean {
  if (known.has(type)) return true;
  return [...known].some((name) => isSubtype(model, type, name));
}

// ------------------------------------------------------------------ static checks

function check(model: Model): void {
  const finding = (kind: Finding['kind'], subject: string, detail: string) => model.findings.push({ kind, subject, detail });
  for (const item of model.knowledge.values()) {
    if (item.owner !== 'world' && !model.modules.has(item.owner)) finding('model', item.name, `owner ${item.owner} is not a module`);
    for (const fact of item.facts) {
      if (!model.kinds.has(fact.kind) && !builtinTypes.has(fact.kind)) finding('model', item.name, `unknown kind ${fact.kind}`);
      else if (fact.field && !fieldType(model, fact.kind, fact.field)) finding('model', item.name, `unknown fact ${fact.src}`);
      if (fact.area && !model.areas.has(fact.area)) finding('model', item.name, `unknown area ${fact.area}`);
    }
  }
  // One owner per fact: two items with different owners must not name the same field of the same
  // kind (facts restricted to different areas are taken as disjoint).
  const items = [...model.knowledge.values()];
  items.forEach((a, k) => items.slice(k + 1).forEach((b) => {
    if (a.owner === b.owner) return;
    for (const fa of a.facts) for (const fb of b.facts) {
      const kind = isSubtype(model, fa.kind, fb.kind) ? fa.kind : isSubtype(model, fb.kind, fa.kind) ? fb.kind : undefined;
      if (!kind) continue;
      const field = fa.field ?? fb.field;
      const sameField = fa.field && fb.field ? fa.field === fb.field : !field || Boolean(fieldType(model, kind, field));
      const disjoint = fa.area && fb.area && fa.area !== fb.area;
      // `writes: Order` beside another module's `writes: Order.status`: everything but the field named on its own.
      if (a.name === fa.src && b.name === fb.src && !fa.field !== !fb.field) continue;
      if (sameField && !disjoint) finding('owned-twice', `${fa.src} / ${fb.src}`, `owned by ${a.owner} (${a.name}) and ${b.owner} (${b.name})`);
    }
  }));
  for (const module of model.modules.values()) {
    for (const item of [...module.writes, ...module.reads]) {
      if (!model.knowledge.has(item)) finding('model', module.name, `unknown knowledge ${item}`);
    }
    for (const item of module.writes) {
      const owner = model.knowledge.get(item)?.owner;
      if (owner && owner !== module.name) finding('model', module.name, `writes ${item}, but ${owner} already does`);
    }
    for (const command of module.commands) {
      if (!model.kinds.get(command.kind)?.actions.has(command.action)) finding('model', module.name, `unknown action ${command.kind}.${command.action}`);
    }
    for (const message of [...module.receives, ...module.sends]) {
      if (!model.messages.has(message)) finding('model', module.name, `unknown message ${message}`);
    }
    for (const message of module.sends) {
      if (model.messages.get(message)?.signal) finding('model', module.name, `sends signal ${message}; only the world emits signals`);
    }
    for (const [message, area] of Object.entries(module.receiveAreas)) {
      if (!model.messages.get(message)?.signal) finding('model', module.name, `receives ${message} within ${area}, but only signals are wired by area`);
      if (!model.areas.has(area)) finding('model', module.name, `receives ${message} within unknown area ${area}`);
    }
  }
  for (const [name, kind] of model.created) {
    if (!model.kinds.has(kind)) finding('model', name, `created as unknown kind ${kind}`);
    if (model.instances.some((instance) => instance.name === name)) finding('model', name, 'is created by a decision but also declared as an instance');
  }
  if (model.places.size) {
    for (const name of model.places.keys()) if (!model.modules.has(name) && !model.kinds.has(name)) finding('model', name, 'has a place in the diagram but does not exist');
    for (const name of model.modules.keys()) if (!model.places.has(name)) finding('model', name, 'has no place in the diagram');
  }
  // The layout's map is the logical view: every node instance is declared in it, nothing else is.
  for (const instance of model.instances) {
    const tag = model.kinds.get(instance.kind)?.tag;
    if (tag === 'node' && !instance.inMap) finding('model', instance.name, `node ${instance.kind} ${instance.name} is declared outside the layout's map`);
    if (tag && tag !== 'node' && instance.inMap) finding('model', instance.name, `${instance.kind} ${instance.name} is not a node; declare it outside the map`);
  }
  for (const [name, lifecycle] of model.lifecycles) {
    if (!model.kinds.has(lifecycle.kind)) finding('model', name, `unknown kind ${lifecycle.kind}`);
    for (const t of lifecycle.transitions) {
      if ('by' in t.cause) {
        const { module, decision } = t.cause.by;
        if (!model.modules.get(module)?.decides.includes(decision)) finding('model', name, `${t.src}: ${module} does not declare decision ${decision}`);
      }
      if ('on' in t.cause && !model.messages.has(t.cause.on)) finding('model', name, `${t.src}: unknown message ${t.cause.on}`);
    }
  }
  for (const rule of model.scenario.rules) {
    if (rule.decision && rule.module && !model.modules.get(rule.module)?.decides.includes(rule.decision)) {
      finding('model', `${rule.module}.${rule.decision}`, `a scenario step plays a decision ${rule.module} does not declare`);
    }
  }
  checkCalculated(model, (subject, detail) => finding('model', subject, detail));
  checkFlows(model, (subject, detail) => finding('model', subject, detail));
  // Messages: every field must be knowledge its receiver needs (otherwise a leak) and its sender has.
  for (const message of model.messages.values()) {
    if (domainOf(model, message.name, 'messages')) continue; // judged by what its domain and contents require: see mustKnow
    const fieldTypes = message.fields.map((field) => ({ field, types: [...typeNames(model, field.type, new Set())] }));
    for (const module of model.modules.values()) {
      const receives = module.receives.includes(message.name);
      const sends = module.sends.includes(message.name);
      if (!receives && !sends) continue;
      const known = knownTypes(model, module.name);
      for (const { field, types } of fieldTypes) {
        const unknown = types.filter((type) => !typeKnown(model, known, type));
        if (!unknown.length) continue;
        if (receives) finding('leak', `${message.name}.${field.name}`, `${module.name} receives ${unknown.join(', ')} but reads no knowledge about it`);
        if (sends) finding('unknowable-send', `${message.name}.${field.name}`, `${module.name} sends ${unknown.join(', ')} without knowledge about it`);
      }
    }
  }
}

/** A calculated field is worked out; nobody gives it a value. */
function checkCalculated(model: Model, finding: (subject: string, detail: string) => void): void {
  const born = model.scenario.stories.flatMap((story) => story.lines.flatMap((line) => (line.l === 'new' ? [line.instance] : [])));
  for (const instance of [...model.instances, ...born]) for (const given of instance.fields) {
    const field = model.kinds.get(instance.kind)?.fields.find((f) => f.name === given.name);
    if (field && isCalculated(field)) finding(`${instance.name}.${given.name}`, `is calculated (${field.init!.src}); it cannot be given`);
  }
}

/** Stories: who takes part, and whether the owner of a fact takes part in the messages that change it. */
function checkFlows(model: Model, finding: (subject: string, detail: string) => void): void {
  for (const flow of model.flows) for (const end of [flow.from, ...flow.to]) {
    if (!model.modules.has(end) && !model.kinds.has(end)) finding(`${flow.story}, line ${flow.line}`, `${end} is not a module or a person`);
  }
  for (const story of model.scenario.stories) if (story.every) for (const line of story.lines) if (line.l === 'new') {
    finding(`${story.name}, line ${line.instance.loc.line}`, `${line.instance.name} would come into being again each time the story repeats`);
  }
  // The lines against the message types.
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'message') {
    const where = `${story.name}, line ${line.at.line}`;
    const fields = model.messages.get(line.message)?.fields;
    if (!fields) { finding(where, `message ${line.message} is not defined`); continue; }
    const { device } = model.messages.get(line.message)!;
    if (device) for (const to of line.to) if (partyOf(model, to) !== device) finding(where, `${line.message} is an action of ${device}; ${to} is not one`);
    if (fields.length !== line.values.length) finding(where, `${line.message} carries ${fields.map((f) => f.name).join(', ') || 'nothing'}; given ${line.values.length} value${line.values.length === 1 ? '' : 's'}`);
    else fields.forEach((field, k) => {
      const value = line.values[k];
      const choices = field.type.t === 'named' ? model.types.get(field.type.name) : undefined;
      if (choices?.d === 'enum' && value.k === 'name') {
        if (!choices.values.includes(value.name)) finding(where, `${line.message}.${field.name} is ${choices.values.join(', ')}; given ${value.name}`);
        return;
      }
      const given = valueType(model, value);
      const label = (type: TypeRef) => (type.t === 'symbol' ? 'a word' : refersTo(type));
      if (!sameType(model, field.type, given)) finding(where, `${line.message}.${field.name} is ${label(field.type)}; given ${label(given)}`);
    });
  }
  for (const module of model.modules.values()) {
    for (const name of module.knows) if (!model.domains.has(name)) finding(module.name, `knows ${name}, which is not described`);
    for (const [domain, why] of mustKnow(model, module.name)) {
      if (!module.knows.includes(domain)) model.findings.push({ kind: 'must-know', subject: module.name, detail: `must know ${domain}: ${[...why].join(', ')}` });
    }
  }
  // What a message changes is kept by the fact's owner, so the owner must send or hear it. When several
  // modules each keep a copy of what it says, one of them is enough: who was not told is what a scenario shows.
  const keepers = (message: string) => [...model.kinds.values()].flatMap((kind) => kind.fields.filter((f) => f.from?.includes(message)).map((f) => itemFor(model, kind.name, f.name)?.owner));
  const keeps = (kind: string, field: string, message: string, copies: (string | undefined)[] = []) => {
    const def = model.messages.get(message);
    const flows = model.flows.filter((flow) => flow.message === message);
    if (!def || !flows.length) return; // this scenario does not play it
    if (!isAbout(model, def, kind)) finding(`${kind}.${field}`, `${message} does not say which ${kind} it is about`);
    const owner = itemFor(model, kind, field)?.owner;
    if (!owner) finding(`${kind}.${field}`, 'has no owner');
    else if (flows.some((flow) => ![owner, ...copies].some((party) => party && (flow.from === party || flow.to.includes(party))))) finding(`${kind}.${field}`, `${owner} writes it but does not send or hear ${message}`);
  };
  for (const lifecycle of model.lifecycles.values()) {
    for (const message of new Set(lifecycle.transitions.flatMap((t) => ('on' in t.cause ? [t.cause.on] : [])))) keeps(lifecycle.kind, lifecycle.field, message);
  }
  for (const kind of model.kinds.values()) for (const field of kind.fields) for (const message of field.from ?? []) {
    keeps(kind.name, field.name, message, keepers(message));
    const def = model.messages.get(message);
    const values = def ? carries(model, def, field).length : 1;
    if (values !== 1) finding(`${kind.name}.${field.name}`, `${message} carries ${values || 'no'} values it could keep; one is needed`);
  }
}
