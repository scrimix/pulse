// Who says, is told or makes something in a story: a name, one of a module for each (`Monitor[North]`), or a path
// (`North.battery`, `Monitor[Call.site]`). Paths are worked out before the run, from what the scenario gives where a
// thing is declared or made, so that every party is known to the checks and the views.

import type { Expr } from '../language/ast.ts';
import { keyText } from '../language/keys.ts';
import { parseExpression } from '../language/parser.ts';
import { instanceKind, isSubtype, lineOf, type Model, type ModuleDef } from './model.ts';

const keyed = /^([A-Za-z_]\w*)\[(.+)\]$/;

/** The module a party is, or one of: `Monitor[North]` is a Monitor. */
export function moduleOf(model: Model, party: string | undefined): ModuleDef | undefined {
  if (party === undefined) return undefined;
  const own = model.modules.get(party);
  if (own) return own.per ? undefined : own;
  const m = keyed.exec(party);
  const module = m ? model.modules.get(m[1]) : undefined;
  return module?.per ? module : undefined;
}

/** The thing a module's key names, for one of a module for each: `North` for `Monitor[North]`. */
export function keyOfParty(model: Model, party: string): string | undefined {
  const m = keyed.exec(party);
  return m && model.modules.get(m[1])?.per ? m[2] : undefined;
}

export const isModule = (model: Model, party: string | undefined): boolean => moduleOf(model, party) !== undefined;

export function placeParties(model: Model, report: (subject: string, detail: string) => void): void {
  const { stories } = model.scenario;
  const fieldsOf = new Map<string, { name: string; value: Expr }[]>(model.instances.map((thing) => [thing.name, thing.fields]));
  const changed = new Map<string, string>();
  for (const story of stories) for (const line of story.lines) {
    if (line.l === 'new') {
      if (fieldsOf.has(line.instance.name)) for (const f of line.instance.fields) changed.set(`${line.instance.name}.${f.name}`, story.name);
      else fieldsOf.set(line.instance.name, line.instance.fields);
    }
    if (line.l === 'change') for (const f of line.change.fields) changed.set(`${line.change.name}.${f.name}`, story.name);
  }

  const resolve = (text: string, where: string): string => {
    if (/^[A-Za-z_]\w*$/.test(text)) {
      const module = model.modules.get(text);
      if (module?.per) report(where, `${text} is one for each ${refOf(module)}: say which, ${text}[…]`);
      return text;
    }
    let e: Expr;
    try { e = parseExpression(text); } catch { report(where, `${text} is not somebody`); return text; }
    return named(e, where) ?? text;
  };

  const refOf = (module: ModuleDef) => (module.per!.type.t === 'id' ? module.per!.type.of : '');

  /** What a name or a path stands for, as a name. */
  const named = (e: Expr, where: string): string | undefined => {
    if (e.k === 'name') return e.name;
    if (e.k === 'member') {
      const root = named(e.target, where);
      if (root === undefined) return undefined;
      const given = fieldsOf.get(root)?.find((f) => f.name === e.field);
      if (!given) { report(where, `${e.src}: ${root} is not given ${e.field}`); return undefined; }
      const story = changed.get(`${root}.${e.field}`);
      if (story) { report(where, `${e.src} changes in story ${story}: who it is has to be known before the run, so name them`); return undefined; }
      const value = keyText(given.value);
      if (value === undefined) report(where, `${e.src} is ${given.value.src}, which is worked out only in the run: name who it is`);
      return value;
    }
    if (e.k === 'index' && e.target.k === 'name') {
      const module = model.modules.get(e.target.name);
      if (!module) {
        const text = keyText(e);
        if (text === undefined || !model.kinds.get(e.target.name)?.per) report(where, `${e.target.name} is not a module that is one for each of something`);
        return text;
      }
      if (!module.per) { report(where, `${e.target.name} is one module, not one for each of something: write ${e.target.name}`); return undefined; }
      const key = named(e.index, where);
      if (key === undefined) return undefined;
      const kind = instanceKind(model, key);
      const wanted = refOf(module);
      if (!kind) report(where, `there is no ${key} for ${e.target.name}[${key}]`);
      else if (!isSubtype(model, kind, wanted)) report(where, `${e.target.name} is one for each ${wanted}; ${key} is a ${kind}`);
      return `${e.target.name}[${key}]`;
    }
    report(where, `${e.src} is not somebody`);
    return undefined;
  };

  for (const story of stories) for (const line of story.lines) {
    if (line.l === 'message') {
      const where = lineOf(story, line.at);
      line.from = resolve(line.from, where);
      line.to = line.to.map((to) => resolve(to, where));
    }
    if (line.l === 'new' && line.instance.by) line.instance.by = resolve(line.instance.by, lineOf(story, line.instance.loc));
    if (line.l === 'change' && !line.change.byItself) line.change.by = resolve(line.change.by, lineOf(story, line.change.loc));
  }
}

/** One of a module for each makes and changes only its own things: Monitor[North] does not make South's Telemetry. */
export function checkOwnParts(model: Model, report: (subject: string, detail: string) => void): void {
  const fieldsOf = new Map<string, { name: string; value: Expr }[]>(model.instances.map((thing) => [thing.name, thing.fields]));
  for (const story of model.scenario.stories) for (const line of story.lines) if (line.l === 'new' && !fieldsOf.has(line.instance.name)) fieldsOf.set(line.instance.name, line.instance.fields);
  for (const story of model.scenario.stories) for (const line of story.lines) {
    const thing = line.l === 'new' ? { name: line.instance.name, by: line.instance.by, loc: line.instance.loc } : line.l === 'change' && !line.change.byItself ? line.change : undefined;
    const module = thing && moduleOf(model, thing.by);
    const key = thing?.by && keyOfParty(model, thing.by);
    if (!thing || !module?.per || !key) continue;
    const kind = instanceKind(model, thing.name);
    const of = belongsTo(model, kind, fieldsOf.get(thing.name) ?? [], module.per.type.t === 'id' ? module.per.type.of : '');
    if (of !== undefined && of !== key) report(lineOf(story, thing.loc), `${thing.by} ${line.l === 'new' ? 'makes' : 'changes'} ${thing.name}, which is ${of}'s: it is ${module.name}[${of}]'s to ${line.l === 'new' ? 'make' : 'change'}`);
  }
}

/** The thing of this kind (a site) that a thing belongs to, by what it is given: its one field of that kind, a key's first. */
function belongsTo(model: Model, kind: string | undefined, given: { name: string; value: Expr }[], of: string): string | undefined {
  const def = kind ? model.kinds.get(kind) : undefined;
  if (!def) return undefined;
  const refers = (f: { type: { t: string; of?: unknown; name?: string } }) => (f.type.t === 'id' ? f.type.of : f.type.t === 'named' ? f.type.name : undefined) as string | undefined;
  const fields = def.fields.filter((f) => { const to = refers(f); return to !== undefined && isSubtype(model, to, of); });
  const keys = fields.filter((f) => def.per?.includes(f.name));
  const field = keys.length === 1 ? keys[0] : !keys.length && fields.length === 1 ? fields[0] : undefined;
  const value = field && given.find((g) => g.name === field.name)?.value;
  return value ? keyText(value) : undefined;
}
