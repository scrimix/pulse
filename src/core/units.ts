// Units: what a number measures. The checks follow every formula, and say where MW meets MWh or a moment meets a
// length of time. In a run a value carries its measure (`Amounts`, by the same rules): its number is in base units
// (seconds, and the units a model does not make of others), so 4 MW * 15min is 1 MWh without a factor.

import { clockText, isOn, type Split, writtenTime } from '../language/clock.ts';
import { keysIn, keyText } from '../language/keys.ts';
import { timeUnits } from '../language/parser.ts';
import { innerSteps, type Expr, type FieldDecl, type Instance, type Step, type TypeRef } from '../language/ast.ts';
import { fieldType, givenIn, instanceKind, isCalculated, isSubtype, lineOf, mustBeGiven, splitNamed, type Model } from './model.ts';
import { Amount, isAmount, isDict, isInterval, isMotion, isObject, isPoint, isRef, isSpan, show, showAmountsWith, type Value } from './values.ts';

/** Base unit → power: MWh is { MW: 1, s: 1 }. A plain number has none. */
type Powers = Record<string, number>;

export interface Quantity {
  powers: Powers;
  /**
   * The same with each unit that is a product kept whole (by what it is made of): `EUR / MWh` has one `MW^1 s^1` below
   * the line, `EUR / MW / h` a MW and a time. Equal in physics, but a price for energy is not one for power kept ready.
   */
  form: Powers;
  /** How many base units one of it is. */
  size: number;
  /** As the model writes it; none when it is worked out. */
  label?: string;
  /** A moment (`Time`), not a length of time (`Duration`). */
  moment?: boolean;
  /** Written out. `1d + 17h` is a length of time; put where a moment is wanted, it counts from the start of the scenario. */
  written?: boolean;
  /** A written 0: the same in every unit. */
  zero?: boolean;
}

/** What is known of a value; nothing when it is not a number, a thing or a list of them. */
export type Known = { quantity: Quantity } | { span: Quantity } | { interval: true; /** Of a type with a split: its name, and the split. */ of?: string; split?: Split } | { list: Known } | { map: Known; key?: Known } | { thing: string; /** Only which one: `id Order`. */ id?: boolean } | { kind: string } | undefined;

const number: Quantity = { powers: {}, form: {}, size: 1, label: 'Number' };
const duration: Quantity = { powers: { s: 1 }, form: { s: 1 }, size: 1, label: 'Duration' };
const moment: Quantity = { powers: { s: 1 }, form: { s: 1 }, size: 1, label: 'Time', moment: true };
const builtin: Record<string, Quantity> = { Number: number, Duration: duration, Time: moment, Length: { powers: { Length: 1 }, form: { Length: 1 }, size: 1, label: 'Length' } };

const keyOf = (powers: Powers) => Object.entries(powers).filter(([, n]) => n).sort(([a], [b]) => a.localeCompare(b)).map(([base, n]) => `${base}^${n}`).join(' ');
/** What a whole unit (`MW^1 s^1`) is made of; a base unit is made of nothing else. */
const partsOf = (unit: string): Powers | undefined => (unit.includes('^') ? Object.fromEntries(unit.split(' ').map((part) => { const [base, n] = part.split('^'); return [base, Number(n)]; })) : undefined);

function plus(a: Powers, b: Powers, n: number): Powers {
  const sum = { ...a };
  for (const [base, power] of Object.entries(b)) sum[base] = (sum[base] ?? 0) + n * power;
  return sum;
}

/** MWh / MW is a time, and EUR / MWh * MW is EUR / h: a whole unit comes apart when a part of it stands on the other side. */
function reduce(form: Powers): Powers {
  for (const [unit, n] of Object.entries(form)) {
    const parts = n ? partsOf(unit) : undefined;
    if (parts && Object.keys(parts).some((base) => (form[base] ?? 0) * n < 0)) return reduce(plus(plus(form, { [unit]: 1 }, -Math.sign(n)), parts, Math.sign(n)));
  }
  return form;
}

/** What is compared. Above the line MW * h is MWh; below it, per MWh is not per MW and per h. */
function measureOf(q: Quantity): string {
  let form = q.form;
  for (const [unit, n] of Object.entries(form)) {
    const parts = n > 0 ? partsOf(unit) : undefined;
    if (parts) form = plus(plus(form, { [unit]: 1 }, -n), parts, n);
  }
  return keyOf(form);
}
const sameMeasure = (a: Quantity, b: Quantity) => measureOf(a) === measureOf(b);
/** Has a whole unit (MWh) on this side of the line, and is `other` per its parts, or made of them, on the opposite one? */
const partsMeet = (q: Quantity, side: 1 | -1, other: Quantity, otherSide: 1 | -1) => Object.entries(q.form).some(([unit, n]) => {
  const parts = n * side > 0 ? partsOf(unit) : undefined;
  return parts && Object.entries(parts).every(([base, p]) => (other.form[base] ?? 0) * otherSide >= p);
});
const hasWhole = (q: Quantity) => Object.entries(q.form).some(([unit, n]) => n > 0 && partsOf(unit));
const isNumber = (q: Quantity) => keyOf(q.powers) === '';
const isTime = (q: Quantity) => keyOf(q.powers) === 's^1';
/** A number with nothing said about what it measures: `5`. */
const isBare = (q: Quantity) => Boolean(q.written) && isNumber(q);

function times(a: Quantity, b: Quantity, sign: 1 | -1): Quantity {
  const powers = plus(a.powers, b.powers, sign);
  const form = reduce(plus(a.form, b.form, sign));
  // Two of something is still that something; anything else has the unit it works out to.
  const kept = isNumber(b) ? a : isNumber(a) && sign === 1 ? b : undefined;
  return { powers, form, size: kept?.size ?? 1, label: kept?.label, written: a.written && b.written };
}

/** The units of a model, those of time included. `undefined`: it cannot be worked out, and the check says so. */
function unitOf(model: Model, name: string, seen: string[] = []): Quantity | undefined {
  if (Object.hasOwn(timeUnits, name)) return { ...duration, size: timeUnits[name], label: name };
  if (Object.hasOwn(builtin, name) && name !== 'Time') return builtin[name];
  if (!model.units.has(name) || seen.includes(name)) return undefined;
  const { of, count } = model.units.get(name)!;
  if (!of) return { powers: { [name]: 1 }, form: { [name]: 1 }, size: 1, label: name };
  const made = measure(model, of, [...seen, name]);
  // A product of units is a unit of its own (MWh); one divided by another is only written shorter.
  const parts = made ? Object.values(made.powers).filter(Boolean) : [];
  const whole = parts.every((n) => n > 0) && parts.reduce((a, b) => a + b, 0) > 1;
  return made && { ...made, form: whole ? { [keyOf(made.powers)]: 1 } : made.form, size: made.size * count, label: name };
}

/** What a type measures, if it is a kind of number. */
function measure(model: Model, type: TypeRef, seen: string[] = []): Quantity | undefined {
  if (type.t === 'named') {
    if (type.name === 'Time') return moment;
    const decl = model.types.get(type.name);
    if (decl?.d === 'type' && decl.alias && !seen.includes(type.name)) return measure(model, decl.alias, [...seen, type.name]);
    return unitOf(model, type.name, seen);
  }
  if (type.t !== 'unit') return undefined;
  let made: Quantity = { ...number };
  for (const [names, sign] of [[type.times, 1], [type.per, -1]] as const) for (const name of names) {
    const unit = unitOf(model, name, seen);
    if (!unit) return undefined;
    made = { ...times(made, unit, sign), size: sign === 1 ? made.size * unit.size : made.size / unit.size };
  }
  return { ...made, label: [type.times.join('*'), ...type.per].join('/') };
}

/** What a type says about its values. */
export function known(model: Model, type: TypeRef | undefined): Known {
  if (!type) return undefined;
  if (type.t === 'optional') return known(model, type.of);
  if (type.t === 'list') return { list: known(model, type.of) };
  if (type.t === 'dict') return { map: known(model, type.value), key: known(model, type.key) };
  if (type.t === 'id') return { thing: type.of, id: true };
  if (type.t === 'range') { const of = known(model, type.of); return of && 'quantity' in of ? { span: of.quantity } : undefined; }
  const quantity = measure(model, type);
  if (quantity) return { quantity };
  if (type.t !== 'named') return undefined;
  if (type.name === 'Interval') return { interval: true };
  const decl = model.types.get(type.name);
  if (decl?.d === 'type' && decl.split) return { interval: true, of: type.name, split: decl.split };
  if (decl?.d === 'type' && decl.alias) return decl.alias.t === 'named' && decl.alias.name === type.name ? undefined : known(model, decl.alias);
  return { thing: type.name };
}

/** Is this the type of a Dict's keys? A key with a unit cannot be gone through. */
function keyFits(type: Known, key: Known): boolean {
  if (!key) return true;
  if (!type) return false;
  if ('interval' in key) return 'interval' in type && type.of === key.of;
  if ('thing' in key) return 'thing' in type && type.thing === key.thing;
  return 'quantity' in key && 'quantity' in type && ((Boolean(key.quantity.moment) && Boolean(type.quantity.moment)) || (isNumber(key.quantity) && isNumber(type.quantity)));
}

export const knownField = (model: Model, kind: string | undefined, field: string): Known => (kind ? known(model, fieldType(model, kind, field)) : undefined);

/** What a number type measures, as text to compare: `MW^1 s^1`. Nothing for other types. */
export function measureKey(model: Model, type: TypeRef): string | undefined {
  const q = measure(model, type);
  return q && `${q.moment ? 'at ' : ''}${measureOf(q)}`;
}

// ------------------------------------------------------------------ as text

/** To a thousandth, or to more places: two values that differ do not show the same. */
const round = (n: number, places = 3) => Math.round(n * 10 ** places) / 10 ** places + 0;

/** 1d 17h 30min */
function timeText(t: number, places = 3): string {
  let rest = round(Math.abs(t), places);
  const parts: string[] = [];
  for (const [unit, size] of [['d', 86400], ['h', 3600], ['min', 60]] as const) {
    const n = Math.floor(rest / size);
    if (n) parts.push(`${n}${unit}`);
    rest = round(rest - n * size, places);
  }
  if (rest || !parts.length) parts.push(`${rest}s`);
  return (t < 0 && Number(round(t, places)) ? '-' : '') + parts.join(' ');
}

/** The unit to show a value in: its own, else one the model has for it, else its base units. */
function shownIn(model: Model, q: Quantity): { size: number; label: string } {
  if (q.label) return { size: q.size, label: q.label };
  for (const name of model.units.keys()) {
    const unit = unitOf(model, name);
    if (unit && sameMeasure(unit, q)) return { size: unit.size, label: name };
  }
  let size = 1;
  const part = (sign: number) => Object.entries(q.form).filter(([, n]) => n * sign > 0).flatMap(([base, n]) => {
    const whole = partsOf(base) && [...model.units.keys()].map((name) => unitOf(model, name)).find((unit) => unit?.form[base] === 1 && keyOf(unit.form) === `${base}^1`);
    if (whole) size *= whole.size ** n;
    return Array<string>(Math.abs(n)).fill(whole ? whole.label! : base);
  });
  const label = [part(1).join('*') || '1', ...part(-1)].join('/');
  return { size, label };
}

const nameOf = (model: Model, q: Quantity) => (isNumber(q) ? 'Number' : isTime(q) ? (q.moment ? 'Time' : 'Duration') : shownIn(model, q).label);

/**
 * A value with its unit: `6 MWh`, `[4, 4] MW`, `17h 30min`, and a moment as it is written: `1d + 17:00`. An amount
 * shows in the unit of where it is, else in its own; `places` after the point.
 */
export function showAs(model: Model, value: unknown, as: Known, places = 3): string {
  // A quarter is known by its start.
  if (isInterval(value) && as && 'interval' in as && as.of) return clockText(value.interval[0]);
  if (Array.isArray(value) && as && 'list' in as && as.list && 'interval' in as.list) return `[${value.map((x) => showAs(model, x, as.list, places)).join(', ')}]`;
  if (isSpan(value)) return `${showAs(model, value.span[0], as && 'span' in as ? { quantity: as.span } : undefined, places)} .. ${showAs(model, value.span[1], as && 'span' in as ? { quantity: as.span } : undefined, places)}`;
  const wanted = as && ('quantity' in as ? as.quantity : 'list' in as && as.list && 'quantity' in as.list ? as.list.quantity : undefined);
  const items = Array.isArray(value) && !isPoint(value) ? value : undefined;
  const own = isAmount(value) ? value : items?.find(isAmount);
  // Its own unit, unless where it is has another for the same measure (a field of MWh shows MW * h in MWh).
  const quantity = own && (!wanted || wanted.zero || measureKeyOf(wanted) !== own.measure) ? own.unit : wanted;
  if (quantity && !isNumber(quantity) && !quantity.zero) {
    const unit = shownIn(model, quantity);
    const one = (n: number) => (isTime(quantity) ? (quantity.moment ? clockText(n) : timeText(n, places)) : String(round(n / unit.size, places)));
    const suffix = isTime(quantity) ? '' : ` ${unit.label === 'Length' ? '' : unit.label}`.trimEnd();
    if (isAmount(value)) return one(value.n) + suffix;
    if (typeof value === 'number') return one(value) + suffix;
    if (isMotion(value) && value.motion.scalar) return `moving to ${one(value.motion.points.at(-1)![0])}${suffix}`;
    if (items?.length && items.every((x) => typeof x === 'number' || isAmount(x) || x === null)) return `[${items.map((x) => (x === null ? 'none' : one(isAmount(x) ? x.n : (x as number)))).join(', ')}]${suffix}`;
    if (isPoint(value) && 'list' in as!) return `[${value.map(one).join(', ')}]${suffix}`;
  }
  if (as && 'map' in as && isDict(value)) return `{${Object.entries(value).map(([k, x]) => `${k}: ${showAs(model, x, as.map, places)}`).join(', ')}}`;
  // A record shows each of its values in its own unit.
  const record = as && 'thing' in as ? model.types.get(as.thing) : undefined;
  if (record?.d === 'type' && record.fields && isObject(value) && !isRef(value) && !Object.keys(value).some((k) => model.keyFields.has(k))) {
    return `{ ${Object.entries(value).map(([k, x]) => `${k}: ${showAs(model, x, knownField(model, as && 'thing' in as ? as.thing : undefined, k), places)}`).join('; ')} }`;
  }
  return show(value, model.keyFields);
}

// ------------------------------------------------------------------ amounts in a run

const measureKeyOf = (q: Quantity) => `${q.moment ? 'at ' : ''}${measureOf(q)}`;

/**
 * What a run does with numbers that measure something: the same rules as the checks. A formula the checks let
 * through and that mixes MW with MWh stops the run (`fail`); a wrong number never goes on.
 */
export class Amounts {
  private units = new Map<string, Quantity>();
  private model: Model;
  private fail: (message: string) => never;
  constructor(model: Model, fail: (message: string) => never) {
    this.model = model;
    this.fail = fail;
  }

  /** `n` base units of `q`; a plain number stays a number. */
  of(n: number, q: Quantity): number | Amount {
    let made = this.made.get(q);
    if (!made) {
      const unit = isNumber(q) ? undefined : this.unit(q);
      made = unit && { unit, measure: measureKeyOf(unit) };
      this.made.set(q, made);
    }
    return made ? new Amount(n, made.unit, made.measure) : n;
  }

  /** Units worked out before: a run multiplies the same ones many times. */
  private made = new WeakMap<Quantity, { unit: Quantity; measure: string } | undefined>();
  private products = new Map<string, Quantity>();

  /** The unit an amount keeps: as the model writes it, or one of the model's for what it works out to. */
  private unit(q: Quantity): Quantity {
    const key = `${measureKeyOf(q)}|${q.label ?? ''}|${q.size}`;
    let unit = this.units.get(key);
    if (!unit) {
      const shown = q.label ? { size: q.size, label: q.label } : shownIn(this.model, q);
      unit = { powers: q.powers, form: q.form, size: shown.size, label: shown.label, ...(q.moment ? { moment: true } : {}) };
      this.units.set(key, unit);
    }
    return unit;
  }

  private name = (v: Value) => (isAmount(v) ? nameOf(this.model, v.unit) : typeof v === 'number' ? `${show(v)}, a number without a unit` : show(v));

  /** `a + b`, `a - b`: the same measure, or a moment and a length of time. A plain 0 goes with anything. */
  add(op: '+' | '-', a: Value, b: Value, src: string): Value {
    if (typeof a === 'number' && typeof b === 'number') return op === '+' ? a + b : a - b;
    if (a === 0) return op === '+' ? b : this.negate(b);
    if (b === 0) return a;
    if (!isAmount(a) || !isAmount(b)) this.fail(`${src}: ${op === '+' ? 'adds' : 'subtracts'} ${this.name(a)} and ${this.name(b)}`);
    const n = op === '+' ? a.n + b.n : a.n - b.n;
    const [x, y] = [a.unit, b.unit];
    if (isTime(x) && isTime(y) && (x.moment || y.moment)) {
      if (op === '+' && x.moment && y.moment) this.fail(`${src}: adds two moments`);
      if (op === '-' && y.moment && !x.moment) this.fail(`${src}: takes a moment from a Duration`);
      return this.of(n, (op === '+' ? x.moment || y.moment : x.moment && !y.moment) ? moment : duration);
    }
    if (a.measure !== b.measure) this.fail(`${src}: ${op === '+' ? 'adds' : 'subtracts'} ${this.name(a)} and ${this.name(b)}`);
    // Added to MWh, MW * h is MWh.
    return new Amount(n, hasWhole(y) && !hasWhole(x) ? y : x, a.measure);
  }

  /** `a * b`, `a / b`: MW * h is MWh, and MWh / h is MW. */
  times(op: '*' | '/', a: Value, b: Value, src: string): Value {
    if (typeof a === 'number' && typeof b === 'number') return op === '*' ? a * b : a / b;
    if (!(typeof a === 'number' || isAmount(a)) || !(typeof b === 'number' || isAmount(b))) this.fail(`${src}: ${show(a)} and ${show(b)} are not numbers`);
    const [x, y] = [isAmount(a) ? a.unit : number, isAmount(b) ? b.unit : number];
    const [p, q] = [isAmount(a) ? a.n : (a as number), isAmount(b) ? b.n : (b as number)];
    if ((op === '*' && (partsMeet(x, 1, y, -1) || partsMeet(y, 1, x, -1))) || (op === '/' && (partsMeet(x, -1, y, -1) || partsMeet(y, -1, x, -1)))) this.fail(`${src}: ${this.name(a)} does not go with ${this.name(b)}`);
    const key = `${isAmount(a) ? `${a.measure}|${x.label}|${x.size}` : ''}${op}${isAmount(b) ? `${b.measure}|${y.label}|${y.size}` : ''}`;
    let unit = this.products.get(key);
    if (!unit) {
      unit = times({ ...x, moment: false }, { ...y, moment: false }, op === '*' ? 1 : -1);
      this.products.set(key, unit);
    }
    return this.of(op === '*' ? p * q : p / q, unit);
  }

  negate(a: Value): Value {
    if (typeof a === 'number') return -a;
    if (isAmount(a)) return new Amount(-a.n, a.unit, a.measure);
    return this.fail(`-${show(a)} is not a number`);
  }

  /** The two numbers to compare, when they measure the same; a moment and a written length of time count from the start. */
  compare(a: Value, b: Value, src: string): [number, number] {
    if (typeof a === 'number' && typeof b === 'number') return [a, b];
    if (a === 0 && isAmount(b)) return [0, b.n];
    if (b === 0 && isAmount(a)) return [a.n, 0];
    if (isAmount(a) && isAmount(b) && (a.measure === b.measure || (isTime(a.unit) && isTime(b.unit)))) return [a.n, b.n];
    return this.fail(`${src}: compares ${this.name(a)} and ${this.name(b)}`);
  }

  /** How close is the same: a thousandth of the unit it is shown in. */
  near(a: Amount): number {
    return shownIn(this.model, a.unit).size;
  }

  /** A value put where its type is known (a field, a message, an action): it takes that unit, or it does not fit. */
  fit(v: Value, as: Known, what: string): Value {
    if (v === null || !as) return v;
    if ('quantity' in as) {
      const q = as.quantity;
      if (isNumber(q)) {
        if (isAmount(v)) this.fail(`${what} is a Number; given ${show(v)}`);
        return v;
      }
      if (typeof v === 'number') return this.of(v, q);
      if (!isAmount(v)) return v;
      const unit = this.unit(q);
      const measure = measureKeyOf(unit);
      if (v.measure === measure) return v.unit === unit ? v : new Amount(v.n, unit, measure);
      // `1d + 11:00` where a moment is wanted counts from the start of the scenario.
      if (q.moment && isTime(v.unit)) return new Amount(v.n, unit, measure);
      return this.fail(`${what} is ${nameOf(this.model, q)}; given ${show(v)}`);
    }
    if ('list' in as) return Array.isArray(v) && !isPoint(v) ? v.map((item) => this.fit(item, as.list, what)) : v;
    if ('span' in as) return isSpan(v) ? { span: [this.fit(v.span[0], { quantity: as.span }, what), this.fit(v.span[1], { quantity: as.span }, what)] } : v;
    if ('map' in as) return isObject(v) && !isRef(v) && !isMotion(v) && !isInterval(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.fit(x, as.map, what)])) : v;
    return v;
  }

  duration = (seconds: number) => this.of(seconds, duration);
  moment = (seconds: number) => this.of(seconds, moment);
  length = (metres: number) => this.of(metres, builtin.Length);
}

showAmountsWith((a) => (isTime(a.unit) ? (a.unit.moment ? clockText(a.n) : timeText(a.n)) : `${round(a.n / a.unit.size)}${a.unit.label === 'Length' ? '' : ` ${a.unit.label}`}`));

// ------------------------------------------------------------------ checks

/**
 * `told`: a value in a scenario. It can name things and what a message said (`PlaceOrder.cart`), and its own fields only as `self.items`.
 * A formula in the system file is the other way round: its own fields by their names, and no things of a scenario.
 */
interface Scope { vars: Map<string, Known>; self?: string; told?: boolean }

/**
 * Follows every formula of the model and the scenario: finds what does not fit, turns written numbers into base
 * units, and keeps what each expression measures (`model.measures`), for showing it.
 */
export function checkUnits(model: Model, report: (subject: string, detail: string) => void): void {
  new UnitCheck(model, report).all();
}

class UnitCheck {
  private where = '';
  /** Is this a value somebody works out? Then it cannot look through an `id`. */
  private reading = false;
  /** Is this a value of a message? */
  private telling = false;
  /** Every name has to mean something. A bare word in a message is checked in `model.ts`. */
  private naming = true;
  private readonly model: Model;
  private readonly report: (subject: string, detail: string) => void;

  constructor(model: Model, report: (subject: string, detail: string) => void) {
    this.model = model;
    this.report = report;
  }

  private say(detail: string): void { this.report(this.where, detail); }

  all(): void {
    const { model } = this;
    for (const [name, { of }] of model.units) {
      this.where = `unit ${name}`;
      if (Object.hasOwn(timeUnits, name) || Object.hasOwn(builtin, name)) this.say(`${name} is already a unit`);
      else if (model.kinds.has(name) || model.types.has(name)) this.say(`${name} is also a type`);
      else if (of && !unitOf(model, name)) this.say('is made of something that is not a unit');
      else if (of && unitOf(model, name)!.moment) this.say('is made of moments; use Duration');
    }
    for (const kind of model.kinds.values()) {
      for (const field of kind.fields) this.field(kind.name, field, kind.name);
      // An action done in an until's dt has the dt.
      const all = (steps: Step[]): Step[] => steps.flatMap((step) => [step, ...all(innerSteps(step))]);
      const bodies = [...kind.actions.values(), ...kind.states.values(), ...kind.handlers.values(), ...[...kind.states.values()].flatMap((state) => state.handlers)].map((b) => b.body);
      const inUntil = new Set(all(bodies.flat()).flatMap((step) => (step.s === 'until' ? all(step.body) : [])).flatMap((step) => (step.s === 'call' ? [step.action] : [])));
      for (const action of kind.actions.values()) {
        this.where = `${kind.name}.${action.name}`;
        const vars = new Map(action.params.map((param) => [param.name, this.declared(param.type)] as const));
        if (inUntil.has(action.name)) vars.set('dt', { quantity: duration });
        this.steps(action.body, { vars, self: kind.name });
      }
      for (const handler of kind.handlers.values()) {
        this.where = `${kind.name}: ${handler.src}`;
        const fields = this.model.messages.get(handler.message)?.fields ?? [];
        this.steps(handler.body, { vars: new Map(handler.params.map((param, k) => [param, fields[k] ? this.declared(fields[k].type) : undefined] as const)), self: kind.name });
      }
      for (const state of kind.states.values()) {
        this.where = `${kind.name}: ${state.src}`;
        const vars = new Map(state.params.map((param) => [param.name, this.declared(param.type)] as const));
        this.steps(state.body, { vars, self: kind.name });
        for (const handler of state.handlers) {
          const fields = this.model.messages.get(handler.message)?.fields ?? [];
          const told = new Map(handler.params.map((param, k) => [param, fields[k] ? this.declared(fields[k].type) : undefined] as const));
          this.steps(handler.body, { vars: told, self: kind.name });
        }
      }
    }
    for (const type of model.types.values()) if (type.d === 'type') for (const field of type.fields ?? []) this.field(type.name, field, type.name);
    for (const message of model.messages.values()) if (!message.actor) for (const field of message.fields) this.field(message.name, field);
    for (const constraint of model.constraints) {
      this.where = constraint.name;
      this.infer(constraint.formula, { vars: new Map() });
    }
    const instance = (thing: Instance) => {
      for (const given of thing.fields) {
        this.where = `${thing.name}.${given.name}`;
        // `model.ts` checks a status.
        if (given.value.k === 'name' && model.lifecycles.get(`${thing.kind}.status`)?.field === given.name) continue;
        this.give(given.value, knownField(model, thing.kind, given.name), { vars: new Map(), self: thing.kind, told: true });
      }
    };
    const nothing = (): Scope => ({ vars: new Map(), told: true });
    for (const name of new Set([...model.instances.map((thing) => thing.name), ...model.created.keys()])) if (this.words.has(name)) {
      this.where = name;
      this.say(`${name} is also a choice or a status: give the thing another name`);
    }
    model.instances.forEach(instance);
    this.reading = true; // the stories
    this.where = model.scenario.name;
    if (model.scenario.until) this.give(model.scenario.until, { quantity: moment }, nothing());
    if (model.scenario.begins) this.give(model.scenario.begins, { quantity: moment }, nothing());
    for (const story of model.scenario.stories) {
      this.where = lineOf(story);
      if (story.start) this.give(story.start, { quantity: moment }, nothing());
      if (story.every) this.give(story.every, { quantity: duration }, nothing());
      if (story.until) this.give(story.until, { quantity: moment }, nothing());
      for (const line of story.lines) {
        const given = givenIn(model, line);
        if (given) { instance(given); continue; }
        if (line.l !== 'message' && line.l !== 'wait') continue;
        if (line.l === 'wait') { this.where = story.name; this.give(line.over, { quantity: duration }, nothing()); continue; }
        this.where = lineOf(story, line.at);
        const fields = model.messages.get(line.message)?.fields;
        const fits = (fields?.length ?? 0) >= line.values.length;
        this.telling = true;
        line.values.forEach((value, k) => {
          this.naming = !['name', 'member', 'list', 'record', 'dict'].includes(value.k);
          this.give(value, fits ? known(model, fields![k].type) : undefined, nothing(), fits ? `${line.message}.${fields![k].name}` : undefined);
          this.naming = true;
        });
        this.telling = false;
      }
    }
  }

  private field(owner: string, field: FieldDecl, self?: string): void {
    this.where = `${owner}.${field.name}`;
    const type = this.declared(field.type);
    const scope: Scope = { vars: new Map(), self };
    this.reading = true;
    if (field.init) this.give(field.init, type, scope);
    this.reading = false;
    if (!field.replicaOf) return;
    if (type && 'map' in type) this.infer(field.replicaOf, scope);
    else this.give(field.replicaOf, type, scope);
  }

  /** A type that is written down: every name in it must mean something, or nothing about it is checked. */
  private declared(type: TypeRef): Known {
    const { model } = this;
    const visit = (t: TypeRef): void => {
      if (t.t === 'optional' || t.t === 'list') visit(t.of);
      if (t.t === 'dict') { visit(t.key); visit(t.value); }
      if (t.t === 'tuple') t.items.forEach(visit);
      if (t.t === 'unit') for (const name of [...t.times, ...t.per]) if (!unitOf(model, name)) this.say(`${name} is not a unit`);
      if (t.t === 'named' && !unitOf(model, t.name) && t.name !== 'Time' && !model.units.has(t.name) && !model.types.has(t.name) && !model.kinds.has(t.name) && !otherTypes.has(t.name)) this.say(`is ${t.name}, which is not defined`);
    };
    visit(type);
    return known(model, type);
  }

  private steps(steps: Step[], scope: Scope): void {
    for (const step of steps) switch (step.s) {
      case 'move': {
        this.give(step.to, this.infer(step.target, scope), scope);
        if (step.along) this.infer(step.along, scope);
        this.give(step.over, { quantity: duration }, scope);
        break;
      }
      case 'wait': this.give(step.over, { quantity: duration }, scope); break;
      case 'assign': this.give(step.value, this.infer(step.target, scope), scope, step.target.src); break;
      case 'attach': this.infer(step.thing, scope); this.infer(step.element, scope); break;
      case 'detach': this.infer(step.thing, scope); if (step.into) this.infer(step.into, scope); break;
      // dt is the time from one moment to the next.
      case 'until': {
        this.infer(step.cond, scope);
        this.steps(step.body, this.bind(scope, 'dt', { quantity: duration }));
        break;
      }
      case 'call': {
        const action = scope.self ? this.model.kinds.get(scope.self)?.actions.get(step.action) : undefined;
        step.args.forEach((arg, k) => { const param = action?.params[k]; if (param) this.give(arg, this.declared(param.type), scope); });
        break;
      }
      case 'forall': {
        const inner = this.bind(scope, step.name, this.item(this.asList(step.source, this.infer(step.source, scope), scope)));
        if (step.where) this.infer(step.where, inner);
        this.steps(step.body, inner);
        break;
      }
      case 'let': scope = this.bind(scope, step.name, this.infer(step.value, scope)); break;
      case 'if': {
        this.infer(step.cond, scope);
        this.steps(step.then, scope);
        this.steps(step.else, scope);
        break;
      }
      case 'go': {
        const target = scope.self ? this.model.kinds.get(scope.self)?.states.get(step.state) : undefined;
        step.args.forEach((arg, k) => { const param = target?.params[k]; if (param) this.give(arg, this.declared(param.type), scope); });
        break;
      }
    }
  }

  private bind = (scope: Scope, name: string, value: Known): Scope => ({ ...scope, vars: new Map([...scope.vars, [name, value]]) });
  /** What `x, i in S` names: an item, and its place. */
  /** In a formula of the system file, where a field goes by its name, a variable has another. */
  private unlikeField(name: string, scope: Scope): void {
    if (scope.self && !scope.told && fieldType(this.model, scope.self, name)) this.say(`${name} is a field of ${scope.self}: give the variable another name`);
  }

  private bound(scope: Scope, e: Expr & { k: 'quant' | 'count' | 'map' }): Scope {
    this.unlikeField(e.name, scope);
    if (e.place) this.unlikeField(e.place, scope);
    const source = this.asList(e.source, this.infer(e.source, scope), scope);
    const split = e.type === undefined ? undefined : splitNamed(this.model, e.type);
    // `q: Quarter in sold`: the keys of a Dict, by their type.
    if (e.type !== undefined && source && 'map' in source) {
      const key = known(this.model, { t: 'named', name: e.type });
      if (!keyFits(key, source.key)) this.say(`${e.name}: ${e.type} in ${e.source.src}: its keys are not ${e.type}`);
      const inner = this.bind(scope, e.name, source.key ?? key);
      return e.place ? this.bind(inner, e.place, { quantity: number }) : inner;
    }
    if (e.k === 'map' && e.key && !e.type && source && 'map' in source) this.say(`${e.name} in ${e.source.src} goes through its values: for its keys, say their type (${e.name}: ${source.key && 'interval' in source.key ? source.key.of : source.key && 'thing' in source.key ? source.key.thing : 'Quarter'} in ${e.source.src})`);
    if (e.type !== undefined) {
      if (!split) this.say(`${e.name}: ${e.type}: ${e.type} is not a type with a split (type Quarter = Interval every 15min;)`);
      if (source && !('interval' in source)) this.say(`${e.name}: ${e.type} in ${e.source.src}: ${e.source.src} is not an Interval`);
    } else if (source && 'interval' in source) this.say(`${e.name} in ${e.source.src}: say what of it: ${e.name}: Quarter in ${e.source.src}`);
    const inner = this.bind(scope, e.name, split ? { interval: true, of: e.type, split } : this.item(source));
    return e.place ? this.bind(inner, e.place, { quantity: number }) : inner;
  }
  /** A thing that is a list (`entity Orders = List<Order>;`), where a list goes: from here on the expression is its field `list`. */
  private asList(e: Expr, value: Known, scope: Scope): Known {
    if (e.k === 'if' && !value) {
      const [a, b] = [e.then, e.else].map((branch) => this.asList(branch, this.infer(branch, scope), scope));
      return a && 'list' in a ? this.keep(e, a) : b && 'list' in b ? this.keep(e, b) : value;
    }
    if (!this.isListThing(value)) return value;
    const target = { ...e };
    this.keep(target, value);
    for (const key of Object.keys(e)) if (key !== 'src') delete (e as unknown as Record<string, unknown>)[key];
    Object.assign(e, { k: 'member', target, field: 'list' });
    return this.infer(e, scope);
  }
  private isListThing = (value: Known): boolean => Boolean(value && 'thing' in value && this.model.kinds.get(value.thing)?.list);

  /** A record, written out where one goes: `{ side: buy; power: 1; }`. */
  private giveRecord(e: Expr & { k: 'record' }, thing: string, scope: Scope, what: string): void {
    const type = this.model.types.get(thing);
    const fields = type?.d === 'type' ? type.fields : undefined;
    const place = what ? `${what} ` : '';
    if (this.model.kinds.get(thing)?.tag === 'entity' && !this.telling) this.say(`${place}is ${thing}, a thing that somebody makes (new ${thing} … by …), not a record: name it`);
    e.fields.forEach(({ name, value }, k) => {
      const field = fields?.find((f) => f.name === name);
      if (fields && !field) this.say(`${place}is ${thing}, which has no ${name}; it has ${fields.filter((f) => !isCalculated(f)).map((f) => f.name).join(', ')}`);
      else if (field && isCalculated(field)) this.say(`${thing}.${name} is calculated (${field.init!.src}); it cannot be given`);
      if (e.fields.findIndex((f) => f.name === name) < k) this.say(`${place}is given ${name} twice`);
      this.give(value, knownField(this.model, thing, name), scope, `${thing}.${name}`);
    });
    for (const field of fields ?? []) if (mustBeGiven(field) && !e.fields.some((f) => f.name === field.name)) this.say(`${place}is ${thing}, and has no ${field.name}: give it one, or put a ? after its type if it can be missing`);
  }

  private item(source: Known): Known {
    if (!source) return undefined;
    return 'list' in source ? source.list : 'map' in source ? source.map : 'kind' in source ? { thing: source.kind } : undefined;
  }

  /** Puts a value where something is expected. Numbers written without a unit there are in the unit of the place. */
  private give(e: Expr, expected: Known, scope: Scope, what = ''): void {
    // A bare word for a text or a choice is checked in `model.ts` (`strayWords`).
    if (scope.told && e.k === 'name' && expected && 'thing' in expected && (expected.thing === 'Text' || this.model.types.get(expected.thing)?.d === 'enum') && this.isWord(e, scope)) return;
    if (this.naming && expected && this.isChoice(e, scope) && !('thing' in expected && (expected.thing === 'Text' || this.model.types.has(expected.thing)))) {
      this.say(this.notValue(e.name, scope));
      return;
    }
    if (!expected) { this.infer(e, scope); return; }
    this.keep(e, expected);
    if (e.k === 'if') {
      this.infer(e.cond, scope);
      this.give(e.then, expected, scope, what);
      this.give(e.else, expected, scope, what);
      return;
    }
    // `self + [{ side: buy; power: 1; }]`: what is added is of the list's type too.
    if ('list' in expected && e.k === 'binary' && e.op === '+') {
      const item = expected.list;
      for (const side of [e.left, e.right]) {
        const isWhole = side.k === 'list' || side.k === 'map' || (side.k === 'binary' && side.op === '+');
        const given = isWhole || side.k === 'record' ? undefined : this.infer(side, scope);
        const isOne = item && 'thing' in item && given && 'thing' in given && given.thing === item.thing;
        this.give(side, isWhole || (given && 'list' in given) || (this.isListThing(given) && !isOne) ? expected : item, scope, what);
      }
      return;
    }
    if ('list' in expected && e.k === 'list') { e.items.forEach((item) => this.give(item, expected.list, scope, what)); return; }
    if ('map' in expected && e.k === 'map' && e.key) {
      const inner = this.bound(scope, e);
      if (e.where) this.infer(e.where, inner);
      if (expected.key) this.give(e.key, expected.key, inner, `the key ${e.name}`); else this.infer(e.key, inner);
      this.give(e.body, expected.map, inner, what);
      return;
    }
    if ('list' in expected && e.k === 'map' && !e.key) {
      const inner = this.bound(scope, e);
      if (e.where) this.infer(e.where, inner);
      this.give(e.body, expected.list, inner, what);
      return;
    }
    if ('map' in expected && this.giveDict(e, expected, scope, what)) return;
    if ('interval' in expected) { this.giveInterval(e, expected, scope, what); return; }
    if ('thing' in expected && e.k === 'record') {
      this.giveRecord(e, expected.thing, scope, what);
      return;
    }
    // `{ side: buy, power: 1 }` reads as a Dict.
    const record = 'thing' in expected && e.k === 'dict' ? this.model.types.get(expected.thing) : undefined;
    if (record?.d === 'type' && record.fields && e.k === 'dict') {
      this.say(`${what ? `${what} ` : ''}is ${(expected as { thing: string }).thing}, a record: ${e.keys.every((key) => key.k === 'name') ? `its fields end with ; and not with a comma ({ ${e.keys.map((key, k) => `${key.src}: ${e.values[k].src};`).join(' ')} })` : 'given a Dict'}`);
      return;
    }
    if (this.naming && this.chosen(e, e, this.choices(e, expected, scope), scope)) return;
    if ('quantity' in expected && plain(e)) { scale(e, expected.quantity.size); return; }
    const found = this.infer(e, scope);
    const given = 'list' in expected ? this.asList(e, found, scope) : found;
    this.keep(e, expected);
    if ('quantity' in expected && given && 'interval' in given) this.say(`${what ? `${what} ` : ''}is ${this.name(expected.quantity)}; given ${given.of ?? 'Interval'}${what ? '' : ` (${e.src})`}: take its start, end or length`);
    // What a message carries is checked in `model.ts`.
    if ('map' in expected && given && !('map' in given) && !this.telling) this.say(`${what ? `${what} ` : ''}is a Dict, a value for each key ({ key: value, … }); given ${'list' in given ? 'a list, whose items have no key' : e.src}`);
    if ('list' in expected && given && !('list' in given) && !('map' in given) && !this.telling) this.say(`${what ? `${what} ` : ''}is a list ([ … ]); given ${e.src}`);
    if (!('map' in expected) && given && 'map' in given && !this.telling) this.say(`${what ? `${what} ` : ''}is no Dict; given ${e.src}`);
    const [want, got] = [inside(expected), inside(given)];
    if (want && got && ('list' in expected) === ('list' in given!) && !this.fits(want, got) && !(want.moment && got.written && isTime(got))) this.say(`${what ? `${what} ` : ''}is ${this.name(want)}; given ${this.name(got)}${what ? '' : ` (${e.src})`}`);
  }

  /** `{14:00: -1}`, `power[14:00]: -1;` and two dicts added: each key and each value has its type. False for any other value. */
  private giveDict(e: Expr, expected: Extract<Known, { map: Known; key?: Known }>, scope: Scope, what: string): boolean {
    if (e.k === 'record') {
      const keys = e.fields.map(({ name }): Expr => (expected.key && 'thing' in expected.key && expected.key.thing === 'Text' ? { k: 'str', value: name, src: name } : { k: 'name', name, src: name }));
      Object.assign(e, { k: 'dict', keys, values: e.fields.map((field) => field.value), fields: undefined });
    }
    if (e.k === 'binary' && (e.op === '+' || e.op === '-')) {
      this.give(e.left, expected, scope, what);
      this.give(e.right, expected, scope, what);
      return true;
    }
    if (e.k === 'put') this.infer(e.target, scope);
    if (e.k !== 'dict' && e.k !== 'put') return false;
    const seen = new Set<string>();
    e.keys.forEach((key, k) => {
      this.give(key, expected.key, scope);
      const text = keyText(key);
      if (text !== undefined && seen.has(text)) this.say(`${what ? `${what} ` : ''}has ${text} twice`);
      if (text !== undefined) seen.add(text);
      this.give(e.values[k], expected.map, scope);
    });
    return true;
  }

  /** `period: 12:53..13:20`, and `quarter: 12:45`: one of a split is written by its start. */
  private giveInterval(e: Expr, expected: Extract<Known, { interval: true }>, scope: Scope, what: string): void {
    const { of, split } = expected;
    const place = what ? `${what} ` : '';
    const written = writtenTime(e);
    if (written !== undefined) {
      if (!split || !of) this.say(`${place}is an Interval, written with both ends (12:45..13:00); given ${e.src}`);
      else if (!isOn(split, written)) this.say(`${place}is ${of}, and none starts at ${e.src}`);
      if (split && of) Object.assign(e, { k: 'call', fn: of, args: [{ ...e }] });
      if (split) this.keep(e, expected);
      return;
    }
    const given = this.infer(e, scope);
    this.keep(e, expected);
    if (!given || !(('quantity' in given) || ('interval' in given))) return;
    if ('quantity' in given) this.say(`${place}is ${of ?? 'an Interval'}; given ${this.name(given.quantity)} (${e.src})${of ? `: ${of}(…) is the one a moment falls in` : ''}`);
    else if (of && given.of !== of) this.say(`${place}is ${of}; given ${given.of ?? 'an Interval'} (${e.src})${given.of ? '' : `: write only where it starts, or ${of}(…)`}`);
  }

  private name = (q: Quantity) => nameOf(this.model, q);
  private fits = (a: Quantity, b: Quantity) => Boolean(a.zero || b.zero) || (sameMeasure(a, b) && Boolean(a.moment) === Boolean(b.moment));

  private keep(e: Expr, value: Known): Known {
    if (value) this.model.measures.set(e, value);
    return value;
  }

  private infer(e: Expr, scope: Scope): Known { return this.keep(e, this.work(e, scope)); }

  /** Two values that stand for the same kind of thing: compared, added, or one instead of the other. */
  private alike(e: Expr, a: Known, b: Known, verb: string): Known {
    if (!a || !b || !('quantity' in a) || !('quantity' in b)) return a && b && (('list' in a && 'list' in b) || ('map' in a && 'map' in b)) ? a : undefined;
    const [x, y] = [a.quantity, b.quantity];
    if (x.zero) return b;
    if (y.zero) return a;
    if (!sameMeasure(x, y) || !this.fits(x, y)) {
      if (isBare(x) || isBare(y)) this.say(`${e.src}: the number has no unit; the other is ${this.name(isBare(x) ? y : x)}`);
      else this.say(`${e.src}: ${verb} ${this.name(x)} and ${this.name(y)}`);
      return undefined;
    }
    // Added to MWh, MW * h is MWh.
    return x.written || (hasWhole(y) && !hasWhole(x)) ? b : a;
  }

  private work(e: Expr, scope: Scope): Known {
    const { model } = this;
    const one = (x: Expr) => this.infer(x, scope);
    switch (e.k) {
      case 'num': {
        if (e.time) return { quantity: { ...(e.clock ? moment : duration), written: true } };
        if (!e.unit) return { quantity: { ...number, written: true, zero: e.value === 0 } };
        const unit = unitOf(model, e.unit);
        if (!unit) { this.say(`${e.src}: ${e.unit} is not a unit`); return undefined; }
        e.value *= unit.size;
        delete e.unit;
        return { quantity: { ...unit, written: true } };
      }
      case 'name':
        if (e.name === 'self' && !scope.self) this.unknown('self is the thing that is made, changed or described: there is none here');
        if (this.isWord(e, scope) && !this.words.has(e.name)) this.unknown(this.stray(e.name, scope));
        return this.named(e.name, scope);
      case 'member': {
        const target = one(e.target);
        // A constraint sees the whole system from outside, and a device the world; what somebody works out, they read.
        if (this.reading && target && 'thing' in target && target.id) this.say(`${e.src}: ${e.target.src} says only which ${target.thing} it is (id), not its ${e.field}: hold a copy, or ask its owner`);
        if (target && 'span' in target) {
          if (e.field === 'min' || e.field === 'max') return { quantity: target.span };
          this.say(`${e.src}: ${e.target.src} is a range, from min to max; it has no ${e.field}`);
          return undefined;
        }
        if (target && 'interval' in target) {
          if (e.field === 'start' || e.field === 'end') return { quantity: moment };
          if (e.field === 'length') return { quantity: duration };
          if (e.field === 'previous' || e.field === 'next') {
            if (!target.of) this.say(`${e.src}: only one of a split has a ${e.field} one (type Quarter = Interval every 15min;)`);
            return target.of ? target : undefined;
          }
          this.say(`${e.src}: ${target.of ?? 'an Interval'} has no ${e.field}; it has start, end, length${target.of ? ', previous, next' : ''}`);
          return undefined;
        }
        if (target && 'quantity' in target) {
          const a = target.quantity.moment ? 'a moment' : isNumber(target.quantity) ? 'a Number' : this.name(target.quantity);
          this.say(`${e.src}: ${e.target.src} is ${a}, which has no ${e.field}${target.quantity.moment && ['previous', 'next', 'start', 'end', 'length'].includes(e.field) ? `. Say what starts then: Quarter(${e.target.src}).${e.field}, and in a scene its type: scene S(q: Quarter)` : ''}`);
          return undefined;
        }
        if (this.isListThing(target) && e.field === 'list' && e.src !== e.target.src) this.say(`${e.src}: ${e.target.src} is the list itself: write ${e.target.src}`);
        if (target && 'thing' in target && !this.hasField(target.thing, e.field)) this.unknown(`${e.src}: ${target.thing} has no ${e.field}`);
        if (target && 'kind' in target) this.unknown(`${e.src}: ${target.kind} is a kind, not one thing`);
        return target && 'thing' in target ? knownField(model, target.thing, e.field) : undefined;
      }
      case 'named': this.say(`${e.src}: a key by name is for a thing known by its key`); return undefined;
      case 'lookup': {
        const kind = model.kinds.get(e.kind)!;
        e.keys.forEach((key, k) => {
          if (key.k === 'none') return;
          const wanted = knownField(model, kind.name, kind.per![k]);
          const what = `${kind.name}.${kind.per![k]}`;
          // A range of minutes is from one moment to another.
          const end = wanted && 'interval' in wanted ? undefined : wanted;
          if (key.k === 'range') { for (const side of [key.from, key.to]) if (side.k !== 'none') this.give(side, end, scope, what); }
          else this.give(key, wanted, scope, what);
        });
        return { list: { thing: kind.name } };
      }
      case 'index': {
        const kind = e.target.k === 'name' && !scope.vars.has(e.target.name) ? model.kinds.get(e.target.name) : undefined;
        if (kind?.per) {
          const keys = keysIn(e.index);
          if (keys.length !== kind.per.length) this.say(`${e.src}: the key of ${kind.name} is ${kind.per.join(', ')}`);
          else keys.forEach((key, k) => {
            const wanted = knownField(model, kind.name, kind.per![k]);
            this.give(key, wanted, scope, `${kind.name}.${kind.per![k]}`);
            const given = this.infer(key, scope);
            if (wanted && given && 'thing' in wanted && 'thing' in given && !isSubtype(model, given.thing, wanted.thing)) this.say(`${e.src}: ${kind.name}.${kind.per![k]} is a ${wanted.thing}; ${key.src} is a ${given.thing}`);
          });
          return { thing: kind.name };
        }
        const target = this.asList(e.target, one(e.target), scope);
        if (target && 'map' in target) { this.give(e.index, target.key, scope); return target.map; }
        const index = one(e.index);
        if (!target || !('list' in target)) return undefined;
        if (index && 'quantity' in index && !isNumber(index.quantity)) this.say(`${e.src}: a place in a list is a Number, not ${this.name(index.quantity)}`);
        return target.list;
      }
      case 'slice': {
        for (const side of [e.from, e.to]) {
          const place = side && one(side);
          if (place && 'quantity' in place && !isNumber(place.quantity)) this.say(`${e.src}: a place in a list is a Number, not ${this.name(place.quantity)}`);
        }
        const target = this.asList(e.target, one(e.target), scope);
        return target && 'list' in target ? target : undefined;
      }
      case 'unary': {
        const value = one(e.e);
        return e.op === '-' ? value : undefined;
      }
      case 'binary': return this.binary(e, scope);
      case 'quant': case 'count': case 'map': {
        const inner = this.bound(scope, e);
        if (e.where) this.infer(e.where, inner);
        if (e.k === 'count') return { quantity: number };
        const body = this.infer(e.body, inner);
        if (e.k === 'map' && e.key) return { map: body, key: this.infer(e.key, inner) };
        return e.k === 'map' ? { list: body } : undefined;
      }
      case 'let':
        this.unlikeField(e.name, scope);
        return this.infer(e.body, this.bind(scope, e.name, one(e.value)));
      case 'if': {
        one(e.cond);
        const [a, b] = [one(e.then), one(e.else)];
        if (e.then.k === 'none') return b;
        if (e.else.k === 'none') return a;
        return this.alike(e, a, b, 'is either');
      }
      case 'is':
        if (!model.kinds.has(e.type) && !otherTypes.has(e.type)) this.unknown(`${e.src}: ${e.type} is not defined`);
        one(e.e);
        return undefined;
      case 'for': {
        one(e.e);
        const over = one(e.over);
        if (over && 'quantity' in over && (!isTime(over.quantity) || over.quantity.moment)) this.say(`${e.src}: for how long? ${e.over.src} is no length of time`);
        return undefined;
      }
      case 'range': {
        // `1 MWh .. 6 MWh`: from one value to another, not a time.
        const low = this.infer(e.from, scope);
        if (low && 'quantity' in low && !isTime(low.quantity)) {
          this.give(e.to, low, scope);
          Object.assign(e, { span: true });
          return { span: low.quantity };
        }
        this.give(e.from, { quantity: moment }, scope);
        this.give(e.to, { quantity: moment }, scope);
        const [from, to] = [writtenTime(e.from), writtenTime(e.to)];
        if (from !== undefined && to !== undefined && to <= from) this.say(`${e.src} ends before it starts`);
        return { interval: true };
      }
      case 'tuple': e.items.forEach(one); return undefined;
      case 'list': {
        const items = e.items.map(one);
        return { list: items.length ? items.reduce((a, b) => this.alike(e, a, b, 'holds')) : undefined };
      }
      case 'record': e.fields.forEach((f) => one(f.value)); return undefined;
      case 'dict': {
        const [keys, values] = [e.keys.map(one), e.values.map(one)];
        return { map: values.length ? values.reduce((a, b) => this.alike(e, a, b, 'holds')) : undefined, key: keys[0] };
      }
      case 'put': {
        const target = one(e.target);
        if (target && !('map' in target)) this.say(`${e.src}: ${e.target.src} is no Dict, so it has no entry to change`);
        this.giveDict(e, target && 'map' in target ? target : { map: undefined }, scope, '');
        return target;
      }
      case 'call': return this.call(e, scope);
      default: return undefined;
    }
  }

  private binary(e: Extract<Expr, { k: 'binary' }>, scope: Scope): Known {
    if (e.op === '*' || e.op === '/') for (const side of [e.left, e.right]) this.unitAlone(side, scope);
    const choosing = e.op === '==' || e.op === '!=' || e.op === 'in';
    // `x.status == Shipped`: the word is one of the choices of the other side, which is worked out first.
    if (choosing && !scope.told && scope.self) for (const [one, other] of [[e.left, e.right], [e.right, e.left]]) {
      if (one.k !== 'name' || scope.vars.has(one.name) || !fieldType(this.model, scope.self, one.name)) continue;
      const choices = this.choices(other, this.infer(other, scope), scope);
      if (choices?.includes(one.name)) this.say(`${e.src}: ${one.name} is a field of ${scope.self}, and also one of ${choices.join(', ')}: rename one`);
    }
    if (choosing && this.naming && this.isWord(e.left, scope) && !this.isWord(e.right, scope)) {
      const b = this.infer(e.right, scope);
      if (!this.chosen(e, e.left, this.choices(e.right, b, scope), scope)) this.infer(e.left, scope);
      return undefined;
    }
    // A dict that is written out takes the types of the one beside it: `power == {14:00: 5}`.
    for (const [written, other] of [[e.left, e.right], [e.right, e.left]]) if (written.k === 'dict' || written.k === 'record') {
      const type = this.infer(other, scope);
      if (type && 'map' in type) this.give(written, type, scope);
    }
    let a = this.infer(e.left, scope);
    if (['+', '-', '*', '/', '<', '<=', '>', '>='].includes(e.op)) for (const side of [e.left, e.right]) if (this.naming && this.isChoice(side, scope)) this.say(`${e.src}: ${this.notValue(side.name, scope)}`);
    if (e.op === '==' || e.op === '!=') for (const [word, other] of [[e.left, e.right], [e.right, e.left]]) {
      const value = this.isChoice(word, scope) ? this.infer(other, scope) : undefined;
      if (value && ('quantity' in value || 'interval' in value)) this.say(`${e.src}: ${(word as { name: string }).name} is a choice or a status, and ${other.src} is not`);
    }
    if (choosing && this.naming && this.chosen(e, e.right, this.choices(e.left, a, scope), scope)) return undefined;
    // `d.quarter == 12:45`: the time is one of the split of the other side.
    if ((e.op === '==' || e.op === '!=') && a && 'interval' in a && writtenTime(e.right) !== undefined) { this.giveInterval(e.right, a, scope, e.src); return undefined; }
    let b = this.infer(e.right, scope);
    [a, b] = this.lists(e, a, b, scope);
    if ((e.op === '==' || e.op === '!=') && b && 'interval' in b && writtenTime(e.left) !== undefined) { this.giveInterval(e.left, b, scope, e.src); return undefined; }
    if (e.op === 'in' && b && 'span' in b) {
      if (a && 'quantity' in a) this.alike(e, a, { quantity: b.span }, 'compares');
      return undefined;
    }
    if (e.op === 'in' && b && 'interval' in b) {
      if (a && 'quantity' in a && !isTime(a.quantity)) this.say(`${e.src}: ${this.name(a.quantity)} is no moment in an Interval`);
      return undefined;
    }
    if (['+', '-', '*', '/', '<', '<=', '>', '>=', '==', '!=', '~='].includes(e.op) && ((a && 'interval' in a && b && !('interval' in b)) || (b && 'interval' in b && a && !('interval' in a)) || (!['==', '!='].includes(e.op) && ((a && 'interval' in a) || (b && 'interval' in b))))) {
      const side = a && 'interval' in a ? a : b as Extract<Known, { interval: true }>;
      this.say(`${e.src}: ${side.of ?? 'an Interval'} is no moment: take its start, end or length${side.of ? ', or its previous or next' : ''}`);
      return undefined;
    }
    if (e.op === 'and' || e.op === 'or' || e.op === '=>' || e.op === 'in') return undefined;
    if (a && b && ('map' in a || 'map' in b)) {
      if (!('map' in a && 'map' in b)) this.say(`${e.src}: a Dict goes with another Dict; ${'map' in a ? e.right.src : e.left.src} is none`);
      else if (!['+', '-', '==', '!='].includes(e.op)) this.say(`${e.src}: two Dicts can be added, subtracted, and compared with == and !=`);
      else { this.alike(e, a.map, b.map, e.op === '+' ? 'adds' : e.op === '-' ? 'subtracts' : 'compares'); return e.op === '+' || e.op === '-' ? a : undefined; }
      return undefined;
    }
    if (!a || !b || !('quantity' in a) || !('quantity' in b)) return undefined;
    const [x, y] = [a.quantity, b.quantity];
    const written = x.written && y.written;
    // EUR / MW / h times MWh would come out as EUR, and is wrong.
    if ((e.op === '*' && (partsMeet(x, 1, y, -1) || partsMeet(y, 1, x, -1))) || (e.op === '/' && (partsMeet(x, -1, y, -1) || partsMeet(y, -1, x, -1)))) {
      this.say(`${e.src}: ${this.name(x)} does not go with ${this.name(y)}`);
      return undefined;
    }
    switch (e.op) {
      case '*': return { quantity: times({ ...x, moment: false }, { ...y, moment: false }, 1) };
      case '/': return { quantity: times({ ...x, moment: false }, { ...y, moment: false }, -1) };
      case '+': case '-': {
        if (x.zero || y.zero || !sameMeasure(x, y) || !isTime(x)) {
          const sum = this.alike(e, a, b, e.op === '+' ? 'adds' : 'subtracts');
          return sum && 'quantity' in sum ? { quantity: { ...sum.quantity, written, zero: false } } : undefined;
        }
        if (e.op === '+' && x.moment && y.moment) { this.say(`${e.src}: adds two moments`); return undefined; }
        if (e.op === '-' && y.moment && !x.moment) { this.say(`${e.src}: takes a moment from a Duration`); return undefined; }
        return { quantity: (e.op === '+' ? x.moment || y.moment : x.moment && !y.moment) ? { ...moment, written } : { ...duration, written } };
      }
      default: this.alike(e, a, b, 'compares'); return undefined;
    }
  }

  /** `Orders[13:02] + [T3]`, `T1 in Orders[13:02]`, `Orders[13:02] == []`: a thing that is a list, worked with as one. Two of them compared are the same thing or not. */
  private lists(e: Extract<Expr, { k: 'binary' }>, a: Known, b: Known, scope: Scope): [Known, Known] {
    if (e.op === 'in') return [a, this.asList(e.right, b, scope)];
    if (!['+', '==', '!='].includes(e.op)) return [a, b];
    // Beside a list of such things it is one of them.
    const beside = (value: Known, other: Known) => {
      if (!this.isListThing(value)) return false;
      if (other && 'list' in other) return !(other.list && 'thing' in other.list && value && 'thing' in value && other.list.thing === value.thing);
      return e.op === '+';
    };
    const [left, right] = [beside(a, b), beside(b, a)];
    return [left ? this.asList(e.left, a, scope) : a, right ? this.asList(e.right, b, scope) : b];
  }

  private call(e: Extract<Expr, { k: 'call' }>, scope: Scope): Known {
    const split = splitNamed(this.model, e.fn);
    if (split) {
      if (e.args.length !== 1) this.say(`${e.src}: ${e.fn}(…) is the one that a moment falls in`);
      else {
        // `Quarter(q)` of a quarter is that quarter.
        const given = this.infer(e.args[0], scope);
        if (!given || !('interval' in given) || given.of !== e.fn) this.give(e.args[0], { quantity: moment }, scope);
      }
      return { interval: true, of: e.fn, split };
    }
    const ofList = ['length', 'sum', 'first', 'last', 'one'].includes(e.fn) || (['min', 'max'].includes(e.fn) && e.args.length === 1);
    const args = e.args.map((arg) => { const given = this.infer(arg, scope); return ofList ? this.asList(arg, given, scope) : given; });
    if (e.fn === 'overlap') {
      args.forEach((arg, k) => { if (arg && !('interval' in arg)) this.say(`${e.src}: ${e.args[k].src} is not an Interval`); });
      if (args.length !== 2) this.say(`${e.src}: how long two intervals overlap; given ${args.length}`);
      return { quantity: duration };
    }
    if (!functions.has(e.fn)) this.unknown(`${e.src}: there is no function ${e.fn}`);
    switch (e.fn) {
      case 'now': return { quantity: moment };
      case 'length': return { quantity: number };
      case 'distance': case 'pathLength': return { quantity: builtin.Length };
      case 'abs': return args[0];
      case 'floor': {
        // 1.5h is 90min: what is left of it depends on the unit.
        if (args[0] && 'quantity' in args[0] && !isNumber(args[0].quantity)) this.say(`${e.src}: whole what? Divide ${this.name(args[0].quantity)} by a unit first`);
        return { quantity: number };
      }
      case 'first': case 'last': case 'one': return this.item(args[0]);
      // `RealPart at gripper`: one object of that kind, or none.
      case 'lyingAt': {
        const of = e.args[0].k === 'name' ? this.model.kinds.get(e.args[0].name) : undefined;
        if (!of?.object) { this.say(`${e.src}: ${e.args[0].src} is no object; only an object lies somewhere`); return undefined; }
        return { thing: of.name };
      }
      case 'sum': {
        const item = this.item(args[0]);
        // Dicts are added key by key, as with +.
        if (item && 'map' in item) return item;
        if (!item || !('quantity' in item)) return undefined;
        if (item.quantity.moment) this.say(`${e.src}: adds moments`);
        return item;
      }
      case 'min': case 'max': return args.length === 1 ? this.item(args[0]) : args.reduce((a, b) => this.alike(e, a, b, 'compares'));
      case 'clamp': {
        if (args.length !== 3) this.say(`${e.src}: clamp(value, lowest, highest); given ${args.length}`);
        return args.reduce((a, b) => this.alike(e, a, b, 'compares'));
      }
      default: return undefined;
    }
  }

  /** `25 EUR / MWh`: a unit in a formula is one of it. A thing or a field of that name comes first. */
  private unitAlone(e: Expr, scope: Scope): void {
    if (e.k !== 'name' || this.named(e.name, scope) || scope.vars.has(e.name)) return;
    if (!this.model.units.has(e.name) && !Object.hasOwn(timeUnits, e.name)) return;
    const unit = e.name;
    Object.assign(e, { k: 'num', value: 1, unit });
  }

  private unknown(detail: string): void { if (this.naming) this.say(detail); }

  /** Every choice of an enum and every status: what a name that stands for no thing can be. */
  private get words(): Set<string> {
    const { types, lifecycles } = this.model;
    return this.allWords ??= new Set([...[...types.values()].flatMap((type) => (type.d === 'enum' ? type.values : [])), ...[...lifecycles.values()].flatMap((lifecycle) => lifecycle.states), ...[...this.model.kinds.values()].flatMap((kind) => [...kind.states.keys()])]);
  }
  private allWords?: Set<string>;

  /** A name that stands for no thing, field or kind. */
  private isWord(e: Expr, scope: Scope): e is Extract<Expr, { k: 'name' }> {
    if (e.k !== 'name' || e.name === 'self' || scope.vars.has(e.name) || this.named(e.name, scope)) return false;
    if (scope.told ? this.model.messages.has(e.name) : scope.self && this.hasField(scope.self, e.name)) return false;
    return !otherTypes.has(e.name);
  }

  private hasField(thing: string, field: string): boolean {
    const kind = this.model.kinds.get(thing);
    const type = this.model.types.get(thing);
    if (!kind && !(type?.d === 'type' && type.fields)) return true; // not known well enough to say
    return Boolean(fieldType(this.model, thing, field) || kind?.nodes.some((node) => node.name === field));
  }

  /** What a value can be, when it is a status or of an enum. */
  private choices(e: Expr, value: Known, scope: Scope): string[] | undefined {
    const type = value && 'thing' in value ? this.model.types.get(value.thing) : undefined;
    if (type?.d === 'enum') return type.values;
    const of = e.k === 'member' ? this.model.measures.get(e.target) : e.k === 'name' && scope.self && !scope.vars.has(e.name) ? { thing: scope.self } : undefined;
    const field = e.k === 'member' ? e.field : e.k === 'name' ? e.name : '';
    if (of && 'thing' in of && field === 'mode' && this.model.kinds.get(of.thing)?.states.size) return [...this.model.kinds.get(of.thing)!.states.keys()];
    return of && 'thing' in of ? this.model.lifecycles.get(`${of.thing}.${field}`)?.states : undefined;
  }

  /** Checks the words in `given` against the choices; true when there was nothing else in it. */
  private chosen(e: Expr, given: Expr, choices: string[] | undefined, scope: Scope): boolean {
    const items = given.k === 'list' ? given.items : [given];
    if (!choices || !items.length || !items.every((item) => this.isWord(item, scope))) return false;
    for (const item of items) if (item.k === 'name' && !choices.includes(item.name)) this.say(`${e.src}: ${item.name} is not one of ${choices.join(', ')}`);
    return true;
  }

  /** A choice of an enum, or a status. */
  private isChoice(e: Expr, scope: Scope): e is Extract<Expr, { k: 'name' }> { return this.isWord(e, scope) && this.words.has(e.name); }

  private notValue(name: string, scope: Scope): string {
    return scope.told && scope.self && fieldType(this.model, scope.self, name) ? this.stray(name, scope) : `${name} is a choice or a status, not a value to work with`;
  }

  /** Why a name means nothing here. */
  private stray(name: string, scope: Scope): string {
    if (scope.told && scope.self && fieldType(this.model, scope.self, name)) return `${name} is a field of ${scope.self}: write self.${name}`;
    const kind = scope.told ? undefined : instanceKind(this.model, name);
    return kind ? `${name} is a thing of the scenario, which the system file does not know: go through a field, or through every ${kind}` : `${name} is not defined`;
  }

  /** In the order in which the runtime looks for a name. */
  private named(name: string, scope: Scope): Known {
    const { model } = this;
    if (scope.vars.has(name)) return scope.vars.get(name);
    if (name === 'self') return scope.self ? { thing: scope.self } : undefined;
    const own = scope.self && !scope.told ? fieldType(model, scope.self, name) : undefined;
    if (own) return known(model, own);
    const kind = scope.told ? instanceKind(model, name) : undefined;
    if (kind) return { thing: kind };
    // What a message said, in the lines after it (`ChangeProduct.price`).
    if (scope.told && model.messages.has(name)) return { thing: name };
    // A world is one, under its own name.
    if (model.kinds.get(name)?.tag === 'world') return { thing: name };
    return model.kinds.has(name) ? { kind: name } : undefined;
  }
}

/** What a formula can call (`call` in `runtime.ts`). */
const functions = new Set(['point', 'now', 'distance', 'abs', 'floor', 'min', 'max', 'clamp', 'sum', 'length', 'pathLength', 'first', 'last', 'one', 'became', 'lyingAt']);

/** Types that are no numbers, and that the language has. */
const otherTypes = new Set(['Interval', 'Bool', 'Point', 'Path', 'Text', 'Node', 'Location', 'Entity', 'Device']);

const inside = (value: Known): Quantity | undefined => (value && 'quantity' in value ? value.quantity : value && 'list' in value ? inside(value.list) : undefined);

/** Only written numbers without units: `-2.5`, `2 * 3`. */
function plain(e: Expr): boolean {
  if (e.k === 'num') return !e.time && !e.unit;
  if (e.k === 'unary') return e.op === '-' && plain(e.e);
  return e.k === 'binary' && ['+', '-', '*', '/'].includes(e.op) && plain(e.left) && plain(e.right);
}

function scale(e: Expr, size: number): void {
  if (e.k === 'num') e.value *= size;
  else if (e.k === 'unary') scale(e.e, size);
  else if (e.k === 'binary') {
    scale(e.left, size);
    if (e.op === '+' || e.op === '-') scale(e.right, size);
  }
}

/** A value kept in a field of a thing, as text. */
export const showField = (model: Model, kind: string | undefined, field: string, value: Value, places?: number): string => showAs(model, value, knownField(model, kind, field), places);
