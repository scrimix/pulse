// Things known by a key (`entity StoredPart[part: id Part]`): what an entity can be known by, and `StoredPart[Right01]` in the scenario as
// the name it is. After this, a story, the makers and the copies treat it like any other name; formulas look it up.

import type { Expr, Instance, TypeRef } from '../language/ast.ts';
import { keysIn, keyText } from '../language/keys.ts';
import { isOn, writtenTime } from '../language/clock.ts';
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
  /** `StoredPart[Right01]` in a value becomes the name it is. */
  const settle = (node: unknown, where: string): void => {
    if (Array.isArray(node)) { node.forEach((part) => settle(part, where)); return; }
    if (typeof node !== 'object' || node === null) return;
    const e = node as Expr;
    if (e.k === 'index' && e.target.k === 'name' && model.kinds.get(e.target.name)?.per) {
      const kind = e.target.name;
      const keys = keysIn(e.index);
      keys.forEach((key) => settle(key, where));
      const name = keyText(e);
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
}
