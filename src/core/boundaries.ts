// Knowledge blocks and what they rest on. A block speaks of its own things, and of those of the blocks it `knows`.
// Nothing is passed on: who knows Orders does not know Products through it, and has to say so to use a product.

import type { Decl, Expr, Step, SystemFile, TypeRef } from '../language/ast.ts';
import { innerSteps } from '../language/ast.ts';
import { contents, domainOf, idsIn, isKnowable, type Model } from './model.ts';

type Block = Decl & { d: 'domain' };

/** What a block uses of others without saying that it knows them: `Orders` or `id Order` → where. */
function unsaid(model: Model, block: Block): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const knows = new Set(block.knows);
  const need = (what: string, where: string) => { found.set(what, (found.get(what) ?? new Set()).add(where)); };
  /** A thing, type or message of another block. */
  const uses = (name: string, where: string, field?: string) => {
    const of = domainOf(model, name, 'names') ?? domainOf(model, name, 'messages');
    if (of && of !== block.name && !knows.has(of) && !(field && knows.has(`${name}.${field}`))) need(of, where);
  };
  const type = (t: TypeRef, where: string) => {
    for (const kind of idsIn(t)) {
      const of = domainOf(model, kind, 'names');
      if (of && of !== block.name && !knows.has(of) && !knows.has(`id ${kind}`)) need(`id ${kind}`, where);
    }
    // Holding a whole thing is holding what is in it.
    const direct = contents(model, t, new Set(), false);
    for (const name of contents(model, t)) uses(name, direct.has(name) ? `${where} is ${name}` : `${where} has ${name} in it`);
  };
  const visit = (node: unknown, where: string): void => {
    if (Array.isArray(node)) { node.forEach((part) => visit(part, where)); return; }
    if (typeof node !== 'object' || node === null) return;
    const e = node as Expr;
    if (e.k === 'member') {
      const target = model.measures.get(e.target);
      if (target && 'thing' in target) uses(target.thing, `${where} reads ${target.thing}.${e.field}`, e.field);
    }
    if (e.k === 'name') {
      const named = model.measures.get(e);
      if (named && 'kind' in named) uses(named.kind, `${where} looks through every ${named.kind}`);
    }
    if (e.k === 'index') {
      const looked = model.measures.get(e);
      if (e.target.k === 'name' && model.kinds.get(e.target.name)?.per && looked && 'thing' in looked) uses(looked.thing, `${where} looks up ${looked.thing}`);
    }
    if (e.k === 'is') uses(e.type, `${where} asks for ${e.type}`);
    Object.values(e).forEach((part) => visit(part, where));
  };
  const steps = (body: Step[], where: string) => {
    visit(body, where);
    for (const step of body) steps(innerSteps(step), where);
  };
  for (const decl of block.body) switch (decl.d) {
    case 'node': case 'device': case 'entity':
      for (const held of [decl.carries, decl.holds]) if (Array.isArray(held)) held.forEach((name) => uses(name, `${decl.name} holds ${name}`));
      for (const member of decl.union ?? []) uses(member, `${decl.name} is one of ${member}`);
      visit(decl.carryAt, decl.name);
      visit(decl.nodes, decl.name);
      fields(decl.name, decl.fields);
      for (const action of decl.actions) {
        for (const param of action.params) type(param.type, `${decl.name}.${action.name}.${param.name}`);
        steps(action.body, `${decl.name}.${action.name}`);
      }
      for (const handler of decl.handlers ?? []) {
        uses(handler.message, `${decl.name} is told ${handler.message}`);
        steps(handler.body, decl.name);
      }
      for (const state of decl.states ?? []) {
        // Going into it says it.
        uses(state.name, `${decl.name} says ${state.name}`);
        for (const param of state.params) type(param.type, `${decl.name}: ${state.src}.${param.name}`);
        steps(state.body, `${decl.name}: ${state.src}`);
        for (const handler of state.handlers) {
          uses(handler.message, `${decl.name} is told ${handler.message}`);
          steps(handler.body, decl.name);
        }
      }
      break;
    case 'type':
      if (decl.alias) type(decl.alias, decl.name);
      fields(decl.name, decl.fields ?? []);
      break;
    case 'message': fields(decl.name, decl.fields); break;
    case 'lifecycle':
      uses(decl.name, `lifecycle ${decl.name}`);
      for (const move of decl.transitions) uses(move.on, `${decl.name} becomes ${move.to} on ${move.on}`);
      break;
    case 'constraint': visit(decl.formula, decl.name); break;
  }
  function fields(owner: string, list: (Decl & { d: 'message' })['fields']): void {
    for (const field of list) {
      const where = `${owner}.${field.name}`;
      type(field.type, where);
      visit([field.init, field.replicaOf, field.bounds], where);
    }
  }
  // Who has to know all of Orders has no use for being told of `id Order` too.
  for (const what of [...found.keys()]) if (what.startsWith('id ') && found.has(domainOf(model, what.slice(3), 'names')!)) found.delete(what);
  return found;
}

/** Needs the formulas to be worked out (`checkUnits`). */
export function checkBoundaries(model: Model, system: SystemFile): void {
  for (const block of system.decls) if (block.d === 'domain') {
    for (const name of block.knows) {
      if (!isKnowable(model, name)) model.problems.push({ kind: 'error', subject: block.name, detail: `knows ${name}, which is not described` });
      else if (name === block.name) model.problems.push({ kind: 'error', subject: block.name, detail: 'says that it knows itself' });
      else if (model.domains.get(name)?.of) model.problems.push({ kind: 'error', subject: block.name, detail: `knows ${name}, which is ${name}'s own: knowledge speaks of its things by id, or they are shared in knowledge` });
    }
    // A module's own things are known by the module only.
    for (const [what, where] of unsaid(model, block)) {
      const of = model.domains.get(what)?.of;
      model.problems.push({ kind: 'indirect', subject: block.name, detail: of ? `uses what is ${of}'s own: ${[...where].join(', ')}` : `does not know ${what}, but uses it: ${[...where].join(', ')}` });
    }
  }
}
