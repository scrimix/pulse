// `new Energy[q, CheckSetpoint.direction] by Validator { … }`: a key that comes from a message of the story. It is worked out
// before the run, from the values the story gives its messages, so that every thing has a name the checks and views know.

import type { Expr, Instance, TypeRef } from '../language/ast.ts';
import { clockText, knownTime, writtenTime } from '../language/clock.ts';
import { keyed, keysIn, keyText } from '../language/keys.ts';
import { parseExpression } from '../language/parser.ts';
import { plainType } from './keys.ts';
import { behind, fieldType, lineOf, splitNamed, type Model } from './model.ts';

/** A value that is known before the run, with its type when a field says it. `record`: what is known of each of its fields. */
interface Known { value: Expr; type?: TypeRef; record?: Values }
type Values = Map<string, Known | string>;

/** Why a value is not known before the run. */
class Unknown extends Error {}

const bool = (value: boolean): Known => ({ value: { k: 'bool', value, src: String(value) } });
const number = (value: number): Known => ({ value: { k: 'num', value, src: String(value) } });

interface Field { name: string; value: Expr; type?: TypeRef }

/** Each field with its value, or why that is not known. */
const known = (fields: Field[], work: (value: Expr) => Known): Values => new Map(fields.map(({ name, value, type }): [string, Known | string] => {
  try { return [name, { ...work(value), ...(type ? { type } : {}) }]; } catch (error) {
    if (error instanceof Unknown) return [name, error.message];
    throw error;
  }
}));

export function workOutKeys(model: Model, report: (subject: string, detail: string) => void): void {
  const { stories } = model.scenario;
  const kindOf = new Map<string, string>(model.instances.map((thing) => [thing.name, thing.kind]));
  const valuesOf = new Map<string, Values>();
  const changed = new Map<string, string>();
  const madeAlready = new Set(kindOf.keys());
  const written = (name: string) => !name.includes('[') || keyText(parseExpression(name)) !== undefined;
  // Every change first. One whose key is not worked out yet can be of any thing of its kind.
  for (const story of stories) for (const line of story.lines) if (line.l === 'new' || line.l === 'change') {
    const thing = line.l === 'new' ? line.instance : line.change;
    const isKnown = written(thing.name);
    if (line.l === 'change' || madeAlready.has(thing.name) || (!isKnown && line.orChange)) {
      for (const f of thing.fields) changed.set(`${isKnown ? thing.name : thing.name.split('[')[0]}.${f.name}`, story.name);
    }
    if (line.l === 'new') madeAlready.add(thing.name);
  }

  /** What a message of the story, or a thing it carries, says. `used`: the messages it comes from. */
  const worker = (said: Map<string, Values>, used: Set<string>) => {
    const inThing = (name: string, field: string, src: string): Known => {
      const story = changed.get(`${name}.${field}`) ?? changed.get(`${kindOf.get(name)}.${field}`);
      if (story) throw new Unknown(`${src} changes in story ${story}`);
      const given = valuesOf.get(name)?.get(field);
      if (given === undefined) throw new Unknown(`${name} is not given ${field}`);
      if (typeof given === 'string') throw new Unknown(given);
      return given;
    };
    const time = (e: Expr): Known | undefined => {
      const at = knownTime(e, (type) => splitNamed(model, type));
      if (at === undefined) return undefined;
      const value: Expr = { k: 'num', value: at, time: true, clock: true, src: clockText(at) };
      // `Mtu(14:30)` and `q.next` are quarters again: `.next` of them is known too.
      const of = e.k === 'call' ? e.fn : e.k === 'member' && ['next', 'previous'].includes(e.field) && e.target.k === 'call' ? e.target.fn : undefined;
      return { value, ...(of ? { type: { t: 'named', name: of } } : {}) };
    };
    /** `14:30` in a field that is a quarter, as the quarter. */
    const whole = ({ value, type }: Known): Expr => {
      const name = type && plainType(model, type);
      return name && splitNamed(model, name) && writtenTime(value) !== undefined ? { k: 'call', fn: name, args: [value], src: value.src } : value;
    };
    const truth = (e: Expr): boolean => {
      const { value } = work(e);
      if (value.k !== 'bool') throw new Unknown(`${e.src} is not known before the run`);
      return value.value;
    };
    const count = (e: Expr): { value: number; unit: string } | undefined => {
      if (e.k === 'unary' && e.op === '-') { const n = count(e.e); return n && { ...n, value: -n.value }; }
      return e.k === 'num' ? { value: e.value, unit: e.time ? 's' : e.unit ?? '' } : undefined;
    };
    /** The record whose calculated field is worked out: a bare name is one of its fields. */
    let own: Known | undefined;
    const typeOf = ({ type }: Known) => {
      const of = type && behind(model, type);
      const decl = of?.t === 'named' ? model.types.get(of.name) : undefined;
      return decl?.d === 'type' && decl.fields ? { name: decl.name, fields: decl.fields } : undefined;
    };
    /** A field of a record: what it was given, or what its type works out from that. */
    const inRecord = (record: Known, name: string, src: string): Known => {
      const field = typeOf(record)?.fields.find((f) => f.name === name);
      const given = record.record!.get(name);
      if (typeof given === 'string') throw new Unknown(given);
      if (given) return { ...given, ...(field ? { type: field.type } : {}) };
      if (!field) throw new Unknown(`${typeOf(record)?.name ?? src} has no ${name}`);
      if (!field.init) throw new Unknown(`${src} is not given`);
      const before = own;
      own = record;
      try { return { ...work(field.init), type: field.type }; } finally { own = before; }
    };
    const work = (e: Expr): Known => {
      const unknown = () => new Unknown(`${e.src} is not known before the run`);
      if (e.k === 'member') {
        const message = e.target.k === 'name' && model.messages.has(e.target.name) && !kindOf.has(e.target.name) ? e.target.name : undefined;
        if (message) {
          used.add(message);
          if (!model.messages.get(message)!.fields.some((f) => f.name === e.field)) throw new Unknown(`${message} has no ${e.field}`);
          if (!said.has(message)) throw new Unknown(`nobody says ${message} before it in this story`);
          const given = said.get(message)!.get(e.field);
          if (given === undefined) throw new Unknown(`${message} is not given ${e.field}`);
          if (typeof given === 'string') throw new Unknown(given);
          return given;
        }
        const target = work(e.target);
        if (target.record) return inRecord(target, e.field, e.src);
        const name = keyText(target.value);
        if (name !== undefined && kindOf.has(name)) {
          const type = target.type?.t === 'optional' ? target.type.of : target.type;
          const per = model.kinds.get(kindOf.get(name)!)?.per;
          // Which one it is says its key too, and nothing else.
          if (type?.t === 'id' && !per?.includes(e.field)) throw new Unknown(`${e.target.src} says only which ${type.of} it is`);
          return inThing(name, e.field, e.src);
        }
        const at = time({ ...e, target: whole(target) });
        if (at) return at;
        throw unknown();
      }
      if (e.k === 'if') return work(truth(e.cond) ? e.then : e.else);
      if (e.k === 'binary' && (e.op === 'and' || e.op === 'or')) return bool(e.op === 'and' ? truth(e.left) && truth(e.right) : truth(e.left) || truth(e.right));
      if (e.k === 'unary' && e.op === 'not') return bool(!truth(e.e));
      if (e.k === 'binary') {
        const [left, right] = [work(e.left), work(e.right)];
        const at = time({ ...e, left: whole(left), right: whole(right) });
        if (at) return at;
        const [a, b] = [count(left.value), count(right.value)];
        if (a && b && (a.unit === b.unit || a.value === 0 || b.value === 0)) switch (e.op) {
          case '==': return bool(a.value === b.value);
          case '!=': return bool(a.value !== b.value);
          case '<': return bool(a.value < b.value);
          case '<=': return bool(a.value <= b.value);
          case '>': return bool(a.value > b.value);
          case '>=': return bool(a.value >= b.value);
          case '+': if (!a.unit && !b.unit) return number(a.value + b.value); break;
          case '-': if (!a.unit && !b.unit) return number(a.value - b.value); break;
        }
        const plain = (x: Expr) => (x.k === 'none' ? 'none' : x.k === 'bool' ? String(x.value) : count(x) ? undefined : keyText(x));
        const [x, y] = [plain(left.value), plain(right.value)];
        if ((e.op === '==' || e.op === '!=') && x !== undefined && y !== undefined) return bool((x === y) === (e.op === '=='));
        throw unknown();
      }
      if (e.k === 'call') {
        const at = e.args.length === 1 ? time({ ...e, args: [whole(work(e.args[0]))] }) : undefined;
        if (at) return at;
        throw unknown();
      }
      if (e.k === 'index' && e.target.k === 'name' && model.kinds.get(e.target.name)?.per) {
        const name = keyed(e.target.name, keysIn(e.index).map(text));
        return { value: { k: 'name', name, src: name } };
      }
      if (e.k === 'record') return { value: e, record: known(e.fields, work) };
      if (own && e.k === 'name') {
        if (e.name === 'self') return own;
        if (typeOf(own)?.fields.some((f) => f.name === e.name)) return inRecord(own, e.name, e.name);
      }
      if (keyText(e) !== undefined || ['num', 'none', 'bool'].includes(e.k) || count(e)) return { value: e };
      throw unknown();
    };
    const text = (key: Expr): string => {
      const found = keyText(written(key));
      if (found === undefined) throw new Unknown(`${key.src} is not known before the run`);
      return found;
    };
    const written = (key: Expr): Expr => {
      const { value } = work(key);
      if (value.k === 'none') throw new Unknown(`${key.src} is none`);
      return value;
    };
    return { work, written, text };
  };

  for (const thing of model.instances) valuesOf.set(thing.name, new Map(given(model, thing).map((f) => [f.name, f])));

  /** Twice: a thing can be made in a story that is written further down. */
  for (const last of [false, true]) for (const story of stories) {
    const said = new Map<string, Values>();
    const keep = (fields: Field[]): Values => known(fields, (value) => worker(said, new Set()).work(value));
    for (const line of story.lines) {
      if (line.l === 'message') {
        let place = 0;
        const fields = model.messages.get(line.message)?.fields ?? [];
        said.set(line.message, keep(line.given.flatMap(({ name, value }) => {
          const field = name === undefined ? fields[place++] : fields.find((f) => f.name === name);
          return field ? [{ name: field.name, value, type: field.type }] : [];
        })));
      }
      if (line.l !== 'new' && line.l !== 'change') continue;
      const thing = line.l === 'new' ? line.instance : line.change;
      const used = new Set<string>();
      const { written, text } = worker(said, used);
      const named = (name: string): string => {
        if (!name.includes('[')) return name;
        const e = parseExpression(name);
        return e.k === 'index' && e.target.k === 'name' && keyText(e) === undefined ? keyed(e.target.name, keysIn(e.index).map(text)) : name;
      };
      try {
        const keys = line.l === 'new' && line.instance.keys?.some((key) => keyText(key) === undefined) ? line.instance.keys.map((key) => (keyText(key) === undefined ? written(key) : key)) : undefined;
        const name = keys ? keyed(line.l === 'new' ? line.instance.kind : '', keys.map(text)) : line.l === 'change' ? named(thing.name) : thing.name;
        const from = thing.from?.map(named);
        if (keys && line.l === 'new') line.instance.keys = keys;
        if (line.l === 'change' && line.change.byItself) line.change.by = name;
        thing.name = name;
        if (from) thing.from = from;
        if (used.size) thing.keyFrom = [...used];
      } catch (error) {
        if (!(error instanceof Unknown)) throw error;
        if (last) report(lineOf(story, thing.loc), `${thing.name}: ${error.message}. Which one it is has to be known before the run: from what is written in this story`);
      }
      if (line.l === 'new' && !kindOf.has(thing.name)) {
        kindOf.set(thing.name, line.instance.kind);
        valuesOf.set(thing.name, keep(given(model, line.instance)));
      }
    }
  }
}

/** What a thing is given where it is made, its key too. */
function given(model: Model, { kind, keys = [], fields }: Instance): { name: string; value: Expr; type?: TypeRef }[] {
  const per = model.kinds.get(kind)?.per ?? [];
  return [...per.flatMap((name, k) => (keys[k] ? [{ name, value: keys[k] }] : [])), ...fields].map((f) => ({ ...f, type: fieldType(model, kind, f.name) }));
}
