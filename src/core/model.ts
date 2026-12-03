// Resolves parsed system, layout and scenario files into one model, and runs the static checks.

import type {
  ActionDecl, Decl, Expr, Fact, FieldDecl, Instance, LayoutFile, PlaceDecl, Rule, Scenario, ScenarioFile,
  SystemFile, TypeRef,
} from '../language/ast.ts';

export type KindTag = 'material' | 'place' | 'device' | 'entity';

export interface Kind {
  name: string;
  tag: KindTag;
  doc: string;
  /** A material that is also a place (holds). */
  holds?: string[] | 'many';
  fields: FieldDecl[];
  places: PlaceDecl[];
  actions: Map<string, ActionDecl>;
  rules: Rule[];
}

export interface KnowledgeItem { name: string; owner: string; facts: Fact[]; doc: string }

export interface ModuleDef {
  name: string;
  doc: string;
  owns: string[];
  needs: string[];
  receives: string[];
  sends: string[];
  commands: { kind: string; action: string; area?: string }[];
}

export interface MessageDef { name: string; fields: FieldDecl[] }
export interface ConstraintDef { name: string; kind: string; formula: Expr; doc: string }

export interface Finding {
  kind: 'leak' | 'unknowable-send' | 'model';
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
  /** Layout and scenario instances, in declaration order (layout first). */
  instances: Instance[];
  areas: Map<string, Expr[]>;
  scenario: Scenario;
  findings: Finding[];
}

export const builtinTypes = new Set(['Number', 'Length', 'Duration', 'Bool', 'Point', 'Path', 'Text', 'Place', 'Material', 'Device']);
const supertypes: Record<KindTag, string> = { material: 'Material', place: 'Place', device: 'Device', entity: 'Entity' };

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
    instances: [...layout.instances, ...scenario.instances],
    areas: new Map(layout.areas.map((area) => [area.name, area.members])),
    scenario,
    findings: [],
  };
  for (const decl of system.decls) {
    switch (decl.d) {
      case 'type': case 'enum': model.types.set(decl.name, decl); break;
      case 'material': case 'place': case 'device': case 'entity':
        model.kinds.set(decl.name, {
          name: decl.name, tag: decl.d, doc: decl.doc, holds: decl.holds, fields: decl.fields, places: decl.places,
          actions: new Map(decl.actions.map((action) => [action.name, action])), rules: decl.rules,
        });
        break;
      case 'knowledge': model.knowledge.set(decl.name, { name: decl.name, owner: decl.owner, facts: decl.facts, doc: decl.doc }); break;
      case 'module': model.modules.set(decl.name, { name: decl.name, doc: decl.doc, owns: decl.owns, needs: decl.needs, receives: decl.receives, sends: decl.sends, commands: decl.commands }); break;
      case 'message': model.messages.set(decl.name, { name: decl.name, fields: decl.fields }); break;
      case 'constraint': model.constraints.push({ name: decl.name, kind: decl.kind, formula: decl.formula, doc: decl.doc }); break;
    }
  }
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
    return {
      ...scenario,
      until: scenario.until ?? parent.until,
      instances: [...parent.instances, ...scenario.instances],
      arrivals: [...parent.arrivals, ...scenario.arrivals],
      rules: [...parent.rules.filter((rule) => !rule.label || !dropped.has(rule.label)), ...scenario.rules],
    };
  };
  return resolve(chosen, new Set());
}

// ------------------------------------------------------------------ types and knowledge coverage

/** Is `kind` the same as, or a subtype of, `type`? */
export function isSubtype(model: Model, kind: string, type: string): boolean {
  if (kind === type) return true;
  const decl = model.kinds.get(kind);
  if (!decl) return false;
  if (supertypes[decl.tag] === type) return true;
  return type === 'Place' && Boolean(decl.holds);
}

function typeNames(model: Model, type: TypeRef, into: Set<string>, seen = new Set<string>()): Set<string> {
  switch (type.t) {
    case 'optional': case 'list': return typeNames(model, type.of, into, seen);
    case 'map': typeNames(model, type.key, into, seen); return typeNames(model, type.value, into, seen);
    case 'tuple': type.items.forEach((item) => typeNames(model, item, into, seen)); return into;
    case 'symbol': return into;
    case 'named': {
      if (builtinTypes.has(type.name) && type.name !== 'Place' && type.name !== 'Material') return into;
      into.add(type.name);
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
  if (field === 'place' && (isSubtype(model, kind, 'Material') || kind === 'Material')) return { t: 'named', name: 'Place' };
  return model.kinds.get(kind)?.fields.find((decl) => decl.name === field)?.type;
}

/** Type names a knowledge fact makes known: the kind itself and the types of the facts it names. */
export function factTypes(model: Model, fact: Fact): Set<string> {
  const into = new Set([fact.kind]);
  const kind = model.kinds.get(fact.kind);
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
