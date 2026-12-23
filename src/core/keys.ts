// Things known by a key (`entity StoredPart[part: id Part]`): what an entity can be known by, and `StoredPart[Right01]` in the scenario as
// the name it is. After this, a story, the makers and the copies treat it like any other name; formulas look it up.

import type { Expr, Instance, TypeRef } from '../language/ast.ts';
import { keyed, keysIn, keyText } from '../language/keys.ts';
import { clockText, isOn, knownTime, writtenTime } from '../language/clock.ts';
import { fieldType, isSubtype, lineOf, splitNamed, type Kind, type Model } from './model.ts';

/** The number, text, choice, time or thing that a field of this type holds, through its aliases. */
export function plainType(model: Model, type: TypeRef): string | undefined {
  if (type.t === 'id') return type.of;
  if (type.t !== 'named') return undefined;
  const decl = model.types.get(type.name);
  if (decl?.d === 'type' && decl.split) return type.name;
  if (decl?.d === 'type') return decl.alias && plainType(model, decl.alias);
  return decl || model.kinds.has(type.name) || ['Number', 'Text', 'Time'].includes(type.name) ? type.name : undefined;
}

function checkKind(model: Model, kind: Kind, say: (detail: string) => void): void {
  for (const name of kind.per ?? []) {
    if (!plainType(model, kind.fields.find((f) => f.name === name)!.type)) say(`${name} cannot be in a key: a key is a thing, a choice, a Number, a Text, a Time or a type with a split`);
  }
}

export function placeKeys(model: Model, report: (subject: string, detail: string) => void): void {
  for (const kind of model.kinds.values()) checkKind(model, kind, (detail) => report(kind.name, detail));
  const { stories } = model.scenario;
  const lines = stories.flatMap((story) => story.lines.map((line) => ({ story, line })));
  const made = new Map<string, string>(model.instances.map((thing) => [thing.name, thing.kind]));
  for (const { line } of lines) if (line.l === 'new') made.set(line.instance.name, line.instance.kind);

  const fits = (where: string, kind: string, keys: Expr[]) => {
    const per = model.kinds.get(kind)!.per!;
    if (keys.length !== per.length) { report(where, `the key of ${kind} is ${per.join(', ')}; given ${keys.length} value${keys.length === 1 ? '' : 's'}`); return false; }
    keys.forEach((key, k) => {
      const text = keyText(key);
      const type = fieldType(model, kind, per[k]);
      const wanted = type && plainType(model, type);
      if (text === undefined || !wanted) return;
      const choices = model.types.get(wanted);
      const split = splitNamed(model, wanted);
      const time = writtenTime(key.k === 'call' ? key.args[0] : key);
      if (split || wanted === 'Time' || time !== undefined) {
        if (time === undefined || !(split || wanted === 'Time')) report(where, `${kind}.${per[k]} is a ${wanted}; given ${key.src}`);
        else if (split && !isOn(split, time)) report(where, `${kind}.${per[k]} is a ${wanted}, and none starts at ${key.src}`);
        return;
      }
      const is = key.k === 'str' ? 'Text' : key.k === 'num' || key.k === 'unary' ? 'Number' : made.get(text);
      if (choices?.d === 'enum') { if (!choices.values.includes(text)) report(where, `${kind}.${per[k]} is ${choices.values.join(', ')}; given ${text}`); }
      else if (is === undefined) report(where, `${kind}.${per[k]} is a ${wanted}; there is no ${text}`);
      else if (is !== wanted && !isSubtype(model, is, wanted)) report(where, `${kind}.${per[k]} is a ${wanted}; ${text} is a ${is}`);
    });
    return true;
  };
  /**
   * `Telemetry[North]`, `Telemetry[minute: 14:40]`, `Telemetry[North, 14:36..15:00]`, `Telemetry[14:36..]`: not the whole key
   * written out, so the things that have those values. Each key field in its place, `none` where any will do.
   */
  const lookup = (e: Expr, where: string): boolean => {
    if ((e.k !== 'index' && e.k !== 'slice') || e.target.k !== 'name' || !model.kinds.get(e.target.name)?.per) return false;
    const kind = e.target.name;
    const per = model.kinds.get(kind)!.per!;
    const given = e.k === 'slice' ? [{ k: 'range', from: e.from ?? { k: 'none', src: '' }, to: e.to ?? { k: 'none', src: '' }, src: e.src } as Expr] : keysIn(e.index);
    if (e.k === 'index' && given.length === per.length && given.every((key) => key.k !== 'named' && key.k !== 'range')) return false;
    const keys: Expr[] = per.map(() => ({ k: 'none', src: '' }));
    let named = false;
    given.forEach((key, k) => {
      if (key.k === 'named') {
        named = true;
        const place = per.indexOf(key.name);
        if (place < 0) report(where, `${e.src}: ${kind} is known by ${per.join(', ')}; ${key.name} is not one of them`);
        else keys[place] = key.value;
      } else if (named) report(where, `${e.src}: after a key by name (${given.map((g) => (g.k === 'named' ? g.name : undefined)).find(Boolean)}: …), every key is named`);
      else if (k >= per.length) report(where, `${e.src}: the key of ${kind} is ${per.join(', ')}; given ${given.length} values`);
      else keys[k] = key;
    });
    keys.forEach((key) => settle(key, where));
    Object.assign(e, { k: 'lookup', kind, keys, target: undefined, index: undefined, from: undefined, to: undefined });
    return true;
  };
  /** `StoredPart[Right01]` in a value becomes the name it is. */
  const settle = (node: unknown, where: string): void => {
    if (Array.isArray(node)) { node.forEach((part) => settle(part, where)); return; }
    if (typeof node !== 'object' || node === null) return;
    const e = node as Expr;
    if (lookup(e, where)) return;
    if (e.k === 'index' && e.target.k === 'name' && model.kinds.get(e.target.name)?.per) {
      const kind = e.target.name;
      const keys = keysIn(e.index);
      keys.forEach((key) => settle(key, where));
      // `Command[q.next]` in a loop, where it is there; where it isn't, it reads as none.
      const known = keys.map((key) => { const time = keyText(key) === undefined ? knownTime(key, (type) => splitNamed(model, type)) : undefined; return time === undefined ? keyText(key) : clockText(time); });
      const later = keyText(e) === undefined && known.every((key) => key !== undefined) ? keyed(kind, known as string[]) : undefined;
      const name = later !== undefined && made.has(later) ? later : keyText(e);
      if (!fits(where, kind, keys) || name === undefined) return;
      if (!made.has(name)) report(where, `${name} never comes into being`);
      Object.assign(e, { k: 'name', name, target: undefined, index: undefined });
      return;
    }
    Object.values(e).forEach((part) => settle(part, where));
  };
  const thing = (where: string, instance: Instance) => {
    const { kind, name, keys } = instance;
    const per = model.kinds.get(kind)?.per;
    settle(instance.fields, where);
    if (!per) { if (keys) report(where, `${name}: ${kind} has no key. Give it a name, or the entity a key: entity ${kind}[…]`); return; }
    if (!keys) { report(where, `${kind} is known by its key: write ${kind}[${per.join(', ')}] with the values, not the name ${name}`); return; }
    if (!fits(where, kind, keys)) return;
    settle(keys, where);
    for (const field of instance.fields) if (per.includes(field.name)) report(where, `${name} is given ${field.name} twice: it is in the brackets`);
    instance.fields = [...per.map((field, k) => ({ name: field, value: keys[k] })), ...instance.fields.filter((field) => !per.includes(field.name))];
  };
  for (const instance of model.instances) thing(instance.name, instance);
  for (const { story, line } of lines) {
    if (line.l === 'message') settle(line.values, lineOf(story, line.at));
    if (line.l === 'wait') settle(line.over, story.name);
    if (line.l === 'new') thing(lineOf(story, line.instance.loc), line.instance);
    if (line.l === 'change') {
      const { name, fields, loc } = line.change;
      settle(fields, lineOf(story, loc));
      const per = model.kinds.get(made.get(name) ?? '')?.per;
      for (const field of fields) if (per?.includes(field.name)) report(lineOf(story, loc), `${name}.${field.name} says which one it is: it does not change`);
    }
  }
  // In the system's formulas only the lookups: a whole key there is looked up as the run goes.
  const lookups = (node: unknown, where: string): void => {
    if (Array.isArray(node)) { node.forEach((part) => lookups(part, where)); return; }
    if (typeof node !== 'object' || node === null) return;
    if (lookup(node as Expr, where)) return;
    Object.values(node).forEach((part) => lookups(part, where));
  };
  for (const kind of model.kinds.values()) for (const field of kind.fields) lookups([field.init, field.replicaOf], `${kind.name}.${field.name}`);
  for (const constraint of model.constraints) lookups(constraint.formula, constraint.name);
}
