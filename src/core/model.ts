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

export interface ModuleDef {
  name: string;
  doc: string;
  /** The questions this module answers. Scenarios play them; the module never implements them. */
  decides: string[];
  owns: string[];
  needs: string[];
  receives: string[];
  /** Signals the module is wired to only from devices and nodes in an area. */
  receiveAreas: Record<string, string>;
  sends: string[];
  commands: { kind: string; action: string; area?: string }[];
}

/** States and allowed transitions of one state field (`Cargo.status`). The first state is initial. */
export interface LifecycleDef { kind: string; field: string; doc: string; states: string[]; transitions: Transition[] }

/** A message between modules, or a signal: sent by the world, from a device or node (`emit`). */
export interface MessageDef { name: string; signal: boolean; fields: FieldDecl[] }
export interface ConstraintDef { name: string; kind: string; formula: Expr; doc: string }

export interface Finding {
  kind: 'leak' | 'unknowable-send' | 'owned-twice' | 'model';
  subject: string;
  detail: string;
}

export interface Model {
  name: string;
  kinds: Map<string, Kind>;
  types: Map<string, Decl & ({ d: 'type' } | { d: 'enum' })>;
  knowledge: Map<string, KnowledgeItem>;
  modules: Map<string, ModuleDef>;
  messages: Map<string, MessageDef>;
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
    knowledge: new Map(),
    modules: new Map(),
    messages: new Map(),
    constraints: [],
    lifecycles: new Map(),
    keyFields: new Set(),
    created: new Map(),
    instances: [...layout.instances, ...scenario.instances],
    areas: new Map(layout.areas.map((area) => [area.name, area.members])),
    edges: layout.edges ?? [],
    nodeGroups: layout.groups ?? [],
    scenario,
    findings: [],
  };
  for (const decl of system.decls) {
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
      case 'module': model.modules.set(decl.name, { name: decl.name, doc: decl.doc, decides: decl.decides, owns: decl.owns, needs: decl.needs, receives: decl.receives, receiveAreas: decl.receiveAreas, sends: decl.sends, commands: decl.commands }); break;
      case 'message': model.messages.set(decl.name, { name: decl.name, signal: decl.signal, fields: decl.fields }); break;
      case 'constraint': model.constraints.push({ name: decl.name, kind: decl.kind, formula: decl.formula, doc: decl.doc }); break;
      case 'lifecycle': {
        const states: string[] = [];
        for (const t of decl.transitions) for (const state of [t.from, t.to]) if (!states.includes(state)) states.push(state);
        model.lifecycles.set(`${decl.name}.${decl.field}`, { kind: decl.name, field: decl.field, doc: decl.doc, states, transitions: decl.transitions });
        break;
      }
    }
  }
  // A lifecycle declares its state field, starting in the first state, unless the kind declares it.
  for (const lifecycle of model.lifecycles.values()) {
    const kind = model.kinds.get(lifecycle.kind);
    if (kind && !kind.fields.some((field) => field.name === lifecycle.field)) {
      const at = lifecycle.transitions[0].at;
      kind.fields.push({ name: lifecycle.field, type: { t: 'symbol' }, state: true, init: { k: 'name', name: lifecycle.states[0], src: lifecycle.states[0] }, at });
    }
  }
  const collect = (steps: Step[]) => {
    for (const step of steps) {
      if (step.s === 'create' && step.name) model.created.set(step.name, step.kind);
      if (step.s === 'forall') collect(step.body);
    }
  };
  for (const rule of scenario.rules) collect(rule.body);
  check(model);
  return model;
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
    case 'symbol': return into;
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

export function moduleItems(model: Model, module: string): string[] {
  const def = model.modules.get(module);
  if (!def) return [];
  return [...new Set([...def.owns, ...def.needs])];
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
      if (sameField && !disjoint) finding('owned-twice', `${fa.src} / ${fb.src}`, `owned by ${a.owner} (${a.name}) and ${b.owner} (${b.name})`);
    }
  }));
  for (const module of model.modules.values()) {
    for (const item of [...module.owns, ...module.needs]) {
      if (!model.knowledge.has(item)) finding('model', module.name, `unknown knowledge ${item}`);
    }
    for (const item of module.owns) {
      const owner = model.knowledge.get(item)?.owner;
      if (owner && owner !== module.name) finding('model', module.name, `owns ${item}, but its owner is ${owner}`);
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
  // Messages: every field must be knowledge its receiver needs (otherwise a leak) and its sender has.
  for (const message of model.messages.values()) {
    const fieldTypes = message.fields.map((field) => ({ field, types: [...typeNames(model, field.type, new Set())] }));
    for (const module of model.modules.values()) {
      const receives = module.receives.includes(message.name);
      const sends = module.sends.includes(message.name);
      if (!receives && !sends) continue;
      const known = knownTypes(model, module.name);
      for (const { field, types } of fieldTypes) {
        const unknown = types.filter((type) => !typeKnown(model, known, type));
        if (!unknown.length) continue;
        if (receives) finding('leak', `${message.name}.${field.name}`, `${module.name} receives ${unknown.join(', ')} but needs no knowledge about it`);
        if (sends) finding('unknowable-send', `${message.name}.${field.name}`, `${module.name} sends ${unknown.join(', ')} without knowledge about it`);
      }
    }
  }
}
