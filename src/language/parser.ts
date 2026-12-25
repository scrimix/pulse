// Recursive-descent parser for .pulse model, layout and scenario files.

import type {
  ActionDecl, BinaryOp, Change, Decl, Edge, Expr, Fact, FieldDecl, Instance, KindTag, LayoutFile,
  DeviceNodeDecl, DeviceState, Handler, Scenario, ScenarioFile, StartChange, Step, Story, StoryLine, SystemFile, Transition, TypeRef,
} from './ast.ts';
import { isSign, lex, PulseSyntaxError, type SourceLocation, type Token } from './lexer.ts';
import { around, clockText, isOn, knownTime, type Split, writtenTime } from './clock.ts';
import { keyed, keyText, usesValue } from './keys.ts';
import { seenFrom } from './files.ts';
import { withValues } from './loops.ts';

export { PulseSyntaxError } from './lexer.ts';

export function parseSystem(source: string, sourceName = '<input>'): SystemFile {
  return new Parser(source, sourceName).system();
}

export function parseLayout(source: string, sourceName = '<input>'): LayoutFile {
  return new Parser(source, sourceName).layout();
}

/**
 * `splits`: the types of a system whose intervals follow each other, for `for q: Quarter in 12:00..13:00`. Without it such a
 * loop has one pass: enough to see what a file is about.
 * `others`: the other scenario files, for the scenes that are imported. Without them a scene of another file has no lines.
 */
export function parseScenarios(source: string, sourceName = '<input>', splits?: (system: string) => Map<string, Split>, others?: OtherFiles): ScenarioFile {
  return new Parser(source, sourceName, splits).scenarioFile(others);
}

/** `read` gives the text of a file, or says that it is missing. `played`: the file whose scenario is played. */
export interface OtherFiles { read: (name: string) => string; played: string }

/** The scenes of a file, without reading its stories. */
export const outlineOf = (source: string, name: string, others: OtherFiles): Outline => new Parser(source, name).outlined(others, new Map());

/** The scene that a file calls by this name, its own or an imported one. */
export const sceneIn = (outline: Outline, name: string): Scene | undefined => (outline.imported.has(name) ? new Parser([], outline.name).opened(outline, name) : outline).scenes.get(name);

/** `scene PrepareOrder(order, payment) { … }`: lines that stories play by name. */
export interface Scene { name: string; params: { name: string; type?: string }[]; body: Token[]; at: SourceLocation; outline: Outline }

/** What a scenario file has to offer, before any story is read. */
export interface Outline {
  name: string;
  system: string;
  scenes: Map<string, Scene>;
  scenarios: Set<string>;
  imported: Map<string, { from: string; at: SourceLocation }>;
  others?: OtherFiles;
  /** The files that were looked into, by name. */
  opened: Map<string, Outline>;
}

export function parseExpression(source: string, sourceName = '<input>'): Expr {
  const parser = new Parser(source, sourceName);
  const expr = parser.expr();
  parser.end();
  return expr;
}

/** Units of time, in seconds. A model declares the other units itself. */
export const timeUnits: Record<string, number> = { ms: 0.001, s: 1, min: 60, h: 3600, d: 86400 };
/** Words that can follow a number, so they are no units. */
const notUnits = new Set('and or not in is of where at to over along when on after for do move wait if then else from every until by outline replica story transition'.split(' '));
const comparisons = new Set(['==', '!=', '<', '<=', '>', '>=', '~=']);

class Parser {
  private readonly tokens: Token[];
  private readonly comments: Map<number, string[]> = new Map();
  private i = 0;
  private readonly splitsOf?: (system: string) => Map<string, Split>;
  /** The system that the scenarios are for. */
  private plays: string;
  private readonly name: string;
  private outline?: Outline;
  /** The scenes around these lines, the outermost first. */
  private within: Scene[] = [];
  /** A scene is read on its own to see that it is well written: its names stand for nothing yet. */
  private checking = false;

  /** `source`: the text, or the tokens of a part of it. */
  constructor(source: string | Token[], sourceName: string, splits?: (system: string) => Map<string, Split>, plays = '') {
    this.name = sourceName;
    this.splitsOf = splits;
    this.plays = plays;
    this.tokens = [];
    let pending: string[] = [];
    for (const token of typeof source === 'string' ? lex(source, sourceName) : source) {
      if (token.kind === 'comment') {
        // A doc comment is the block of comment lines right above a declaration: a blank line ends it.
        if (token.newlines >= 2) pending = [];
        if (token.newlines > 0 || this.tokens.length === 0) pending.push(token.text.replace(/^\/\/\s?/, ''));
        continue;
      }
      if (pending.length) this.comments.set(this.tokens.length, pending);
      pending = [];
      this.tokens.push(token);
    }
  }

  // ------------------------------------------------------------ token helpers

  private get current(): Token | undefined { return this.tokens[this.i]; }
  private peek(offset = 1): Token | undefined { return this.tokens[this.i + offset]; }
  private loc(): SourceLocation {
    const token = this.current ?? this.tokens[this.tokens.length - 1];
    return token ? { line: token.line, column: token.column, ...(token.scene && { scene: token.scene }) } : { line: 1, column: 1 };
  }
  private fail(message: string): never {
    throw new PulseSyntaxError(message, this.loc(), this.name);
  }
  private isP(text: string, offset = 0): boolean {
    const token = this.tokens[this.i + offset];
    return token?.kind === 'punct' && token.text === text;
  }
  private isW(text: string, offset = 0): boolean {
    const token = this.tokens[this.i + offset];
    return token?.kind === 'name' && token.text === text;
  }
  private punct(text: string): void {
    if (!this.isP(text)) this.fail(`expected "${text}", found ${this.describe()}`);
    this.i++;
  }
  private word(text: string): void {
    if (!this.isW(text)) this.fail(`expected "${text}", found ${this.describe()}`);
    this.i++;
  }
  private ident(): string {
    const token = this.current;
    if (token?.kind !== 'name') this.fail(`expected a name, found ${this.describe()}`);
    this.i++;
    return token.text;
  }
  private optP(text: string): boolean {
    if (!this.isP(text)) return false;
    this.i++;
    return true;
  }
  private optW(text: string): boolean {
    if (!this.isW(text)) return false;
    this.i++;
    return true;
  }
  private describe(): string {
    return this.current ? JSON.stringify(this.current.text) : 'end of input';
  }
  private doc(): string {
    return (this.comments.get(this.i) ?? []).join(' ').trim();
  }
  end(): void {
    if (this.current) this.fail(`unexpected ${this.describe()}`);
  }
  private src(start: number): string {
    let out = '';
    const seen = this.tokens.slice(start, this.i).filter((token) => !token.hidden);
    for (const [k, token] of seen.entries()) {
      const previous = seen[k - 1] as Token | undefined;
      const range = [token.text, previous?.text].includes('..');
      const tight = !previous || (range && !this.loose(seen))
        || (token.kind === 'punct' && ['.', ',', ')', ']', ';', ':'].includes(token.text))
        || (token.kind === 'punct' && ['(', '['].includes(token.text) && previous?.kind === 'name')
        || (previous?.kind === 'punct' && ['(', '[', '.', '$'].includes(previous.text))
        || (token.kind === 'name' && previous?.kind === 'number' && token.text in timeUnits)
        || isSign(previous, seen[k - 2]);
      out += (tight ? '' : ' ') + token.text;
    }
    return out;
  }
  /** `a + 8min .. b`: with more than a word on a side, the dots stand apart. */
  private loose(tokens: Token[]): boolean {
    return tokens.some((token) => token.kind === 'punct' && ['+', '-', '*', '/'].includes(token.text));
  }
  private list<T>(item: () => T, separator = ','): T[] {
    const items = [item()];
    while (this.optP(separator)) items.push(item());
    return items;
  }
  private names(): string[] {
    return this.list(() => this.ident());
  }

  /** Who sends, is told or makes: a name, one of a module for each (`Monitor[North]`), or a path (`site.battery`, `Monitor[call.site]`). */
  private party(): string {
    const start = this.i;
    const e = this.postfix();
    const plain = (x: Expr): boolean => x.k === 'name' || (x.k === 'member' && plain(x.target)) || (x.k === 'index' && x.target.k === 'name' && x.index.k !== 'tuple' && plain(x.index));
    if (!plain(e)) { this.i = start; this.fail(`say who: a name, Monitor[North], or a path like site.battery; not ${e.src}`); }
    return e.src;
  }

  /** Whether what follows a party at the start of a line (`Monitor[North].battery`) is so. */
  private afterParty(is: (offset: number) => boolean): boolean {
    let k = 0;
    if (this.tokens[this.i]?.kind !== 'name') return false;
    k++;
    while (true) {
      if (this.isP('.', k) && this.tokens[this.i + k + 1]?.kind === 'name') { k += 2; continue; }
      if (this.isP('[', k)) {
        let depth = 0;
        do {
          const t = this.tokens[this.i + k];
          if (!t) return false;
          if (t.kind === 'punct' && t.text === '[') depth++;
          if (t.kind === 'punct' && t.text === ']') depth--;
          k++;
        } while (depth > 0);
        continue;
      }
      return is(k);
    }
  }

  private parties(): string[] {
    return this.list(() => this.party());
  }

  // ------------------------------------------------------------ system file

  system(): SystemFile {
    this.word('system');
    const name = this.ident();
    this.punct('{');
    const decls: Decl[] = [];
    while (!this.isP('}')) {
      const decl = this.decl();
      decls.push(decl);
      // A module's own things are a block of their own, known by the module only.
      if (decl.d === 'module' && decl.own?.length) decls.push({ name: decl.name, doc: '', at: decl.at, d: 'domain', knows: decl.knows, body: decl.own, of: decl.name });
    }
    this.punct('}');
    this.end();
    return { name, decls };
  }

  private decl(): Decl {
    const doc = this.doc();
    const at = this.loc();
    const keyword = this.ident();
    const name = this.ident();
    const base = { name, doc, at };
    switch (keyword) {
      case 'type': {
        if (this.optP('=')) {
          const alias = this.type();
          if (!this.optW('every')) { this.punct(';'); return { ...base, d: 'type', alias }; }
          if (alias.t !== 'named' || alias.name !== 'Interval') this.fail('only an Interval comes every so long');
          const length = () => {
            const time = writtenTime(this.additive());
            return time ?? this.fail('a split is a written time: 15min, 6:00');
          };
          const every = length();
          if (every <= 0) this.fail('a split takes some time');
          const split: Split = { every, from: this.optW('from') ? length() : 0 };
          this.punct(';');
          return { ...base, d: 'type', alias, split };
        }
        return { ...base, d: 'type', fields: this.fieldBlock() };
      }
      case 'enum': {
        this.punct('{');
        const values = this.names();
        this.punct('}');
        return { ...base, d: 'enum', values };
      }
      case 'unit': {
        let of: TypeRef | undefined;
        let count = 1;
        if (this.optP('=')) {
          if (this.current?.kind === 'number') {
            count = Number(this.current.text);
            if (!count) this.fail('a unit cannot be 0 of another');
            this.i++;
          }
          of = this.type();
        }
        this.punct(';');
        return { ...base, d: 'unit', of, count };
      }
      case 'node': case 'device': case 'entity': case 'world':
        if (keyword === 'entity' && this.isP('=') && !this.isW('List', 1)) return this.union(base, false);
        return this.kindDecl(keyword, base);
      // `object RealPart { code: id Part; weight: kg; }`: a physical thing, the world's; it lies at a point or on a carrier.
      case 'object':
        if (this.isP('=')) return this.union(base, true);
        return this.kindDecl('entity', base, true);
      case 'knowledge': {
        const body: Decl[] = [];
        let knows: string[] = [];
        this.punct('{');
        if (this.optW('knows')) {
          this.punct(':');
          knows = this.known();
          this.punct(';');
        }
        while (!this.isP('}')) {
          if (this.isW('world')) this.fail('a world is nobody\'s knowledge: declare it in the system, outside the knowledge blocks');
          if (this.isW('object')) this.fail('an object is the world\'s, not knowledge: declare it in the system, outside the knowledge blocks');
          if (this.isW('device')) this.fail('a device is a party, like a module: declare it in the system, outside the knowledge blocks, and say what it knows (device Arm { knows: Arms; … })');
          if (!['entity', 'device', 'node', 'type', 'enum', 'unit', 'message', 'lifecycle', 'constraint'].some((word) => this.isW(word))) this.fail(`knowledge holds entities, nodes, types, units, messages, lifecycles and constraints, not ${this.describe()}`);
          body.push(this.decl());
        }
        this.punct('}');
        return { ...base, d: 'domain', knows, body };
      }
      case 'module': {
        // `module Monitor[site: id Site]`: one for each site.
        const per = this.isP('[') ? this.keyFields() : undefined;
        if (per && per.length !== 1) this.fail(`a module is one for each of one kind of thing: module ${name}[${per[0].name}: ${per[0].type.t === 'id' ? `id ${per[0].type.of}` : '…'}]`);
        if (per && per[0].type.t !== 'id') this.fail(`a module is one for each thing of a kind: module ${name}[${per[0].name}: id …]`);
        const module = { knows: [] as string[], writes: [] as string[], reads: [] as string[], receives: [] as string[], sends: [] as string[], ...(per ? { per: per[0] } : {}) };
        const own: Decl[] = [];
        this.entries({
          knows: () => { module.knows = this.known(); },
          writes: () => { module.writes = this.list(() => this.fact().src); },
          reads: () => { this.fail('a module does not read what is not its own: it asks the owner in a message, or is sent a copy'); },
          receives: () => { module.receives = this.names(); },
          sends: () => { module.sends = this.names(); },
        }, 'module', () => {
          // `entity Plan { … }`: its own; a message is said between parties, and is in knowledge.
          if (this.isW('message') && this.peek()?.kind === 'name') this.fail(`a message is said between parties: declare it in the knowledge both know`);
          if (!['entity', 'type', 'enum', 'lifecycle'].some((word) => this.isW(word)) || this.peek()?.kind !== 'name') return false;
          own.push(this.decl());
          return true;
        });
        return { ...base, d: 'module', ...module, ...(own.length ? { own } : {}) };
      }
      case 'issue': {
        const issue = { by: [] as string[], reads: [] as string[] };
        this.entries({
          by: () => { issue.by = this.names(); },
          reads: () => { issue.reads = this.list(() => this.fact().src); },
        });
        if (!issue.by.length || !issue.reads.length) this.fail(`issue ${name} says who reads what: by: …; reads: …;`);
        return { ...base, d: 'issue', ...issue };
      }
      case 'message':
        return { ...base, d: 'message', fields: this.fieldBlock() };
      case 'lifecycle': {
        this.punct('{');
        const transitions: Transition[] = [];
        while (!this.isP('}')) transitions.push(this.transition());
        if (!transitions.length) this.fail(`lifecycle ${name} needs transitions`);
        this.punct('}');
        return { ...base, d: 'lifecycle', transitions };
      }
      case 'constraint': {
        let kind = '';
        let formula: Expr | undefined;
        this.punct('{');
        while (!this.isP('}')) {
          const key = this.ident();
          if (key === 'kind') { this.punct(':'); kind = this.ident(); this.punct(';'); continue; }
          if (key === 'formula') { this.punct('{'); formula = this.expr(); this.punct('}'); continue; }
          this.fail(`unknown constraint entry "${key}"`);
        }
        this.punct('}');
        if (!formula) this.fail(`constraint ${name} needs a formula`);
        return { ...base, d: 'constraint', kind, formula };
      }
      default:
        this.i -= 2;
        return this.fail(`unknown declaration "${keyword}"`);
    }
  }

  /** A line of a story: `From -> Message(values) -> To, To`, or `Device -> action(values)` for what a device does unasked. */
  /** `A -> Message(…) -> B`, or `Olaf does takeAway(R2S1)`: a device or a person does one of its actions by itself. */
  private flow(): { from: string; message: string; given: { name?: string; value: Expr }[]; to: string[]; does?: true; state?: true } {
    const from = this.party();
    const does = this.optW('does');
    if (!does) this.punct('->');
    const message = this.ident();
    // `Arm1 does Picking`: a state it is in, without values.
    if (does && !this.isP('(')) {
      if (this.isP('->')) this.fail(`${from} does ${message}, and nobody is told: what it says is a line of its own (${from} -> ${message} -> Whom)`);
      this.optP(';');
      return { from, message, given: [], to: [], state: true };
    }
    let given: { name?: string; value: Expr }[] = [];
    if (this.optP('(')) {
      if (!this.isP(')')) given = this.nested(() => this.list(() => this.storyValue()));
      this.punct(')');
      const named = given.findIndex((g) => g.name !== undefined);
      if (named >= 0 && given.slice(named).some((g) => g.name === undefined)) this.fail(`after a named value (${given[named].name}: …), every value is named`);
    }
    if (does && this.isP('->')) this.fail(`${from} does it by itself, and nobody is told: what others learn of it is a line of its own (${from} -> Message(…) -> Whom)`);
    const to = this.optP('->') ? this.parties() : [];
    this.optP(';');
    return { from, message, given, to, ...(does ? { does } : {}) };
  }

  /** `behaviour`: what it is, if it is one that has none. */
  private entries(handlers: Record<string, () => void>, behaviour?: string, other?: () => boolean): void {
    this.punct('{');
    while (!this.isP('}')) {
      if (other?.()) continue;
      const key = this.ident();
      const handler = handlers[key];
      if (!handler && behaviour && ['on', 'every', 'let', 'if', 'action', 'when'].includes(key)) { this.i--; this.fail(`a ${behaviour} has no behaviour (\`${key}\`): what it decides is played by the stories, and only a device runs by itself`); }
      if (!handler) { this.i--; this.fail(`unknown entry "${key}"`); }
      this.punct(':');
      handler();
      this.punct(';');
    }
    this.punct('}');
  }

  /** `Orders, id Product, Order.total` */
  private known(): string[] {
    return this.list(() => (this.isW('id') && this.peek()?.kind === 'name' ? `${this.ident()} ${this.ident()}` : this.fact().src));
  }

  /** `From -> To on Message;` */
  private transition(): Transition {
    const start = this.i;
    const at = this.loc();
    const from = this.ident();
    this.punct('->');
    const to = this.ident();
    this.word('on');
    const on = this.ident();
    this.punct(';');
    return { from, to, on, src: this.src(start).replace(/;$/, ''), at };
  }

  private fact(): Fact {
    const start = this.i;
    const kind = this.ident();
    const field = this.optP('.') ? this.ident() : undefined;
    return { kind, field, src: this.src(start) };
  }

  /** `[battery: id Battery, slot: Number]`: the fields that say which one it is. */
  private keyFields(): FieldDecl[] {
    this.punct('[');
    const key = this.list(() => {
      const at = this.loc();
      const name = this.ident();
      this.punct(':');
      return { name, type: this.type(), state: false, key: true, at } as FieldDecl;
    });
    this.punct(']');
    return key;
  }

  /** `object Package = Part | Shield | Stack;`, or of records `entity …`: one of these, like an enum of kinds. */
  private union(base: { name: string; doc: string; at: SourceLocation }, object: boolean): Decl {
    this.punct('=');
    const union = [this.ident()];
    while (this.optP('|')) union.push(this.ident());
    this.punct(';');
    return { ...base, d: 'entity', located: object, ...(object ? { object } : {}), union, fields: [], nodes: [], actions: [], handlers: [], states: [] };
  }

  private kindDecl(tag: KindTag, base: { name: string; doc: string; at: SourceLocation }, object = false): Decl {
    // `entity Command[battery: id Battery, slot: Number]`: there is at most one for each combination of these.
    const key: FieldDecl[] = [];
    if (this.isP('[')) {
      if (tag !== 'entity' || object) this.fail('only an entity has a key');
      key.push(...this.keyFields());
    }
    // Traits: `located` (has a location and moves continuously), `carries …` (other entities can be
    // located on it; a device that carries says at which point: `carries Entity at tool`), `holds …`
    // (a node that takes several things).
    let located = false;
    let carries: string[] | 'many' | undefined;
    let carryAt: Expr | undefined;
    let holds: string[] | 'many' | undefined;
    while (true) {
      if (this.optW('located')) {
        if (object) { this.i--; this.fail('an object has a place already: object … { … }, without located'); }
        located = true;
      }
      else if (this.optW('carries')) {
        carries = this.optW('many') ? 'many' : this.names();
        if (this.optW('at')) carryAt = this.postfix();
      }
      else if (this.optW('holds')) holds = this.optW('many') ? 'many' : this.names();
      else break;
    }
    const decl = { ...base, d: tag, located: located || object, ...(object ? { object } : {}), carries, carryAt, holds, ...(key.length ? { per: key.map((field) => field.name) } : {}), fields: key, nodes: [] as DeviceNodeDecl[], actions: [] as ActionDecl[], handlers: [] as Handler[], states: [] as DeviceState[], list: undefined as boolean | undefined };
    // `entity Orders[run: Time] = List<Order>;`: the thing is a list, and can have other fields too.
    if (tag === 'entity' && !object && this.isP('=')) {
      const at = this.loc();
      this.i++;
      const type = this.type();
      if (type.t !== 'list') this.fail(`an entity is a list (entity ${base.name} = List<Order>;), one of others without a key (entity ${base.name} = Card | Cash;), or has its fields in braces`);
      decl.fields.push({ name: 'list', type, state: false, at });
      decl.list = true;
    }
    if (this.optP(';')) return decl;
    this.punct('{');
    while (!this.isP('}')) {
      if (tag === 'world' && ['node', 'action', 'on', 'every', 'when', 'mode', 'transition', 'in'].some((word) => this.isW(word))) this.fail(`a world has only its state: what it does is in the scenario (change ${base.name} { … }, ${base.name} -> Message(…) -> Device)`);
      if (this.isW('node') && this.peek()?.kind === 'name') {
        this.i++;
        const node: DeviceNodeDecl = { name: this.ident() };
        if (this.optW('at')) node.at = this.expr();
        if (this.optW('along')) node.along = this.expr();
        this.punct(';');
        decl.nodes.push(node);
      } else if (tag === 'device' && this.isW('knows') && this.isP(':', 1)) {
        // `knows: Storing, Arms;`: what it has to understand to work with the others, as a module.
        this.i += 2;
        (decl as { knows?: string[] }).knows = this.known();
        this.punct(';');
      } else if (this.isW('element') && this.peek()?.kind === 'name') {
        // `element gripper;`: a point of the device, relative to its base, that moves and that objects are attached to.
        if (tag !== 'device') this.fail('only a device has elements');
        const at = this.loc();
        this.i++;
        const name = this.ident();
        // `element deck carries Package;`: what is put down where it is lies on it.
        const carries = this.optW('carries') ? this.names() : undefined;
        this.punct(';');
        decl.fields.push({ name, type: { t: 'named', name: 'Point' }, state: true, element: true, ...(carries ? { carries } : {}), at });
      } else if (this.isW('fault') && this.peek()?.kind === 'name') {
        // `fault pipeCracks { … }`: what goes wrong with it; the scenario says when.
        if (tag !== 'device') this.fail('only a device has faults');
        this.i++;
        const name = this.ident();
        let params: ActionDecl['params'] = [];
        if (this.optP('(')) {
          if (!this.isP(')')) params = this.list(() => {
            const param = this.ident();
            this.punct(':');
            return { name: param, type: this.type() };
          });
          this.punct(')');
        }
        decl.actions.push({ name, params, body: this.block(), fault: true });
      } else if (this.isW('action')) {
        if (tag !== 'device') this.fail('only a device has actions');
        this.i++;
        const name = this.ident();
        this.punct('(');
        const params = this.isP(')') ? [] : this.list(() => {
          const param = this.ident();
          this.punct(':');
          return { name: param, type: this.type() };
        });
        this.punct(')');
        decl.actions.push({ name, params, body: this.block() });
      } else if (this.isW('on') && this.peek()?.kind === 'name') {
        if (tag !== 'device') this.fail('only a device is told what to do: a node has no `on`');
        decl.handlers.push(this.handler());
      } else if (this.isW('every')) {
        this.fail('nothing runs on a cycle of its own: how a device\'s values change over time is a state that does it until something holds (in Running { until charge <= 0 MWh { charge -= power * dt; } Empty; }), and what it says again and again is a story (story Readings at 0s every 15min { … })');
      } else if (this.isW('when')) {
        this.fail('a device does what it does in a state: one that waits for something to hold goes on when it does (in Waiting { wait until exists p in Part: p.location == entry; Carrying; })');
      } else if (this.isW('mode') && this.peek()?.kind === 'name') {
        this.fail(`a device's modes are its states, each with what it does there: in ${this.peek()!.text} { until … { x += r * dt; } Next; }`);
      } else if (this.isW('transition') && this.peek()?.kind === 'name') {
        this.fail('a state says itself where the device goes: the step that names a state goes into it (in Running { until charge <= 0 MWh { … } Empty; }), and so does an `on` (on Setpoint(p) => Running;)');
      } else if (this.isW('in') && this.peek()?.kind === 'name') {
        if (tag !== 'device') this.fail('only a device is in states');
        decl.states.push(this.deviceState());
      } else {
        const at = this.i;
        const field = this.field();
        if (decl.fields.some((other) => other.key && other.name === field.name)) { this.i = at; this.fail(`${field.name} is already in the key of ${base.name}`); }
        if (decl.list && field.name === 'list') { this.i = at; this.fail(`${base.name} is a list itself: give this field another name`); }
        decl.fields.push(field);
      }
    }
    this.punct('}');
    // A device with elements stands at its base, which the layout gives.
    if (decl.fields.some((f) => f.element) && !decl.fields.some((f) => f.name === 'base')) decl.fields.unshift({ name: 'base', type: { t: 'named', name: 'Point' }, state: false, at: base.at });
    return decl;
  }

  private fieldBlock(): FieldDecl[] {
    if (this.optP(';')) return [];
    this.punct('{');
    const fields: FieldDecl[] = [];
    while (!this.isP('}')) fields.push(this.field());
    this.punct('}');
    return fields;
  }

  private field(): FieldDecl {
    const at = this.loc();
    const key = this.optW('key');
    const state = this.optW('state');
    const name = this.ident();
    this.punct(':');
    if (this.isW('lifecycle')) {
      if (name !== 'status') this.fail(`only \`status\` is a lifecycle, not ${name}`);
      this.i++;
      this.punct(';');
      return { name, type: { t: 'word' }, state: true, lifecycle: true, at };
    }
    const type = this.type();
    const bounds = this.optW('in') ? this.expr() : undefined;
    if (bounds && bounds.k !== 'range') this.fail(`a field's bounds are written from one value to another: \`${name}: … in low..high\``);
    const init = this.optP('=') ? this.expr() : undefined;
    if (this.isW('until')) this.fail(`a calculated value is not fixed with until: whoever needs it as it was holds a copy`);
    if (this.isW('from')) this.fail(`a field does not say where its value comes from: the new or change line says it (\`new … from ${this.peek()?.text ?? 'Message'} { field; }\`)`);
    const replicaOf = this.optW('replica') ? (this.word('of'), this.expr()) : undefined;
    this.punct(';');
    return { name, type, state, key, init, replicaOf, bounds: bounds as FieldDecl['bounds'], at };
  }

  private type(): TypeRef {
    let type: TypeRef;
    const container = ['List', 'Dict', 'Range'].find((name) => this.isW(name) && this.peek()?.text === '<');
    const old = this.isW('list') && this.peek()?.text === 'of' ? 'List' : this.isW('map') ? 'Dict' : this.isW('range') && this.peek()?.text === 'of' ? 'Range' : undefined;
    if (old) this.fail(`a container is written with what is in it in brackets: ${old === 'Dict' ? 'Dict<Part, Location>' : `${old}<MWh>`}`);
    if (container) {
      this.i += 2;
      const of = this.type();
      if (container === 'Dict') {
        this.punct(',');
        type = { t: 'dict', key: of, value: this.type() };
      } else type = { t: container === 'List' ? 'list' : 'range', of };
      this.punct('>');
    } else if (this.isW('id') && this.peek()?.kind === 'name') {
      this.i++;
      type = { t: 'id', of: this.ident() };
    } else if (this.optP('(')) {
      const items = this.list(() => this.type());
      this.punct(')');
      type = { t: 'tuple', items };
    } else {
      const times = [this.ident()];
      const per: string[] = [];
      while (this.isP('*') || this.isP('/')) (this.optP('*') ? times : (this.punct('/'), per)).push(this.ident());
      type = times.length + per.length > 1 ? { t: 'unit', times, per } : { t: 'named', name: times[0] };
    }
    while (this.optP('?')) type = { t: 'optional', of: type };
    return type;
  }

  // ------------------------------------------------------------ steps and rules

  private block(): Step[] {
    this.punct('{');
    const steps: Step[] = [];
    while (!this.isP('}')) steps.push(...this.step(true));
    this.punct('}');
    return steps;
  }

  private step(terminated: boolean): Step[] {
    const start = this.i;
    const at = this.loc();
    const finish = <T extends object>(step: T): Step[] => {
      if (terminated) this.punct(';');
      return [{ ...step, at, src: this.src(start).replace(/;$/, '') } as unknown as Step];
    };
    if (this.optW('move')) {
      const target = this.expr();
      this.word('to');
      const to = this.expr();
      const along = this.optW('along') ? this.expr() : undefined;
      this.word('over');
      return finish({ s: 'move', target, to, along, over: this.expr() });
    }
    // `wait until c;`: it goes on when c holds.
    if (this.isW('wait') && this.isW('until', 1)) {
      this.i += 2;
      const cond = this.expr();
      if (terminated) this.punct(';');
      return [{ s: 'until', cond, body: [], at, src: this.src(start).replace(/;$/, '') }];
    }
    if (this.optW('wait')) return finish({ s: 'wait', over: this.expr() });
    if (this.optW('abort')) { this.i--; this.fail('a device stops what it does by going into another state: the step that names it (Aborted;)'); }
    if (this.optW('emit')) { this.i--; this.fail('a device says the state it is in: going into one says it (Arrived;), and the story writes the line (belt -> Arrived(belt.end) -> Whom)'); }
    if (this.optW('let')) {
      const name = this.ident();
      this.punct('=');
      return finish({ s: 'let', name, value: this.expr() });
    }
    if (this.optW('if')) {
      const cond = this.expr();
      this.word('then');
      const then = this.block();
      const otherwise = this.optW('else') ? (this.isW('if') ? this.step(true) : this.block()) : [];
      return [{ s: 'if', cond, then, else: otherwise, at, src: this.src(start).split('\n')[0].replace(/\s*\{.*$/, '') }];
    }
    if (this.optW('forall')) {
      const name = this.ident();
      this.word('in');
      const source = this.additive();
      const where = this.optW('where') ? this.expr() : undefined;
      this.punct(':');
      const body = this.isP('{') ? this.block() : this.step(terminated);
      return [{ s: 'forall', name, source, where, body, at, src: this.src(start) }];
    }
    // `until charge <= lowest { … }`: done every dt until it holds.
    if (this.optW('until')) {
      if (this.isW('false')) this.fail('steps done every dt for as long as the device is in the state are a loop: loop { register += power * dt; }');
      const cond = this.expr();
      const body = this.block();
      if (body.length === 0) this.fail(`an until with no steps only waits: wait until …;`);
      return [{ s: 'until', cond, body, at, src: this.src(start).split('\n')[0].replace(/\s*\{.*$/, '') }];
    }
    // `loop { … }`: done every dt for as long as the device is in the state; it ends only when the device goes into another.
    if (this.isW('loop') && this.isP('{', 1)) {
      this.i++;
      const cond = this.node(start, { k: 'bool', value: false }) as Expr;
      return [{ s: 'until', cond, loop: true, body: this.block(), at, src: 'loop' }];
    }
    // `attach part to gripper;`: the object follows the element. `detach part;`: it lies where the element is.
    if (this.isW('attach') && !['=', '+=', '-=', '.'].includes(this.peek()?.text ?? '')) {
      this.i++;
      const thing = this.postfix();
      this.word('to');
      return finish({ s: 'attach', thing, element: this.postfix() });
    }
    if (this.isW('detach') && !['=', '+=', '-=', '.'].includes(this.peek()?.text ?? '')) {
      this.i++;
      const thing = this.postfix();
      return finish({ s: 'detach', thing, ...(this.optW('into') ? { into: this.postfix() } : {}) });
    }
    // `run(setpoint);`: the steps of one of its actions.
    if (this.current?.kind === 'name' && this.isP('(', 1) && /^[a-z]/.test(this.current.text)) {
      const action = this.ident();
      this.punct('(');
      const args = this.isP(')') ? [] : this.list(() => this.expr());
      this.punct(')');
      return finish({ s: 'call', action, args });
    }
    // `Holding;`, `Picking(at);`: the device goes into that state.
    if (this.current?.kind === 'name' && (this.isP(';', 1) || (this.isP('(', 1) && /^[A-Z]/.test(this.current.text)))) {
      const state = this.ident();
      let args: Expr[] = [];
      if (this.optP('(')) {
        if (!this.isP(')')) args = this.list(() => this.expr());
        this.punct(')');
      }
      return finish({ s: 'go', state, args });
    }
    const target = this.postfix();
    // `charge -= power * dt`: what it was, and so much more or less.
    const by = this.optP('+=') ? '+' : this.optP('-=') ? '-' : undefined;
    if (!by) this.punct('=');
    const value = this.expr();
    return finish({ s: 'assign', target, value: by ? { k: 'binary', op: by, left: target, right: value, src: value.src } : value });
  }



  /** `on Message(field, …) => step;`, or `=> { steps }`. */
  private handler(): Handler {
    const start = this.i;
    const at = this.loc();
    this.word('on');
    const message = this.ident();
    this.punct('(');
    const params = this.isP(')') ? [] : this.list(() => this.ident());
    this.punct(')');
    this.punct('=>');
    // Any one step, or a block: `=> hold(power);`, `=> Picking(at);`, `=> { least = low; most = high; }`.
    const body = this.isP('{') ? this.block() : this.step(true);
    return { message, params, body, at, src: this.src(start).split('\n')[0].replace(/\s*\{.*$/, '').replace(/;$/, '') };
  }

  /** `in Name(param: Type, …) { steps; on Message(field) => State(value); }` */
  private deviceState(): DeviceState {
    const start = this.i;
    const at = this.loc();
    this.word('in');
    const name = this.ident();
    let params: DeviceState['params'] = [];
    if (this.optP('(')) {
      if (!this.isP(')')) params = this.list(() => {
        const param = this.ident();
        this.punct(':');
        return { name: param, type: this.type() };
      });
      this.punct(')');
    }
    const src = this.src(start);
    const body: Step[] = [];
    const handlers: Handler[] = [];
    this.punct('{');
    while (!this.isP('}')) {
      if (this.isW('on') && this.peek()?.kind === 'name') handlers.push(this.handler());
      else body.push(...this.step(true));
    }
    this.punct('}');
    return { name, params, body, handlers, src, at };
  }

  // ------------------------------------------------------------ layout and scenario files

  layout(): LayoutFile {
    this.word('layout');
    const name = this.ident();
    this.punct('{');
    const instances: Instance[] = [];
    const edges: Edge[] = [];
    const groups: LayoutFile['groups'] = [];
    const places: LayoutFile['places'] = [];
    while (!this.isP('}')) {
      if (this.isW('map') && this.isP('{', 1)) {
        this.i += 2;
        while (!this.isP('}')) {
          const start = this.i;
          if (this.isW('node') && this.isP(':', 2)) {
            this.i++;
            const name = this.ident();
            this.punct(':');
            const members = this.list(() => this.postfix());
            const outline = this.optW('outline') ? this.postfix() : undefined;
            this.punct(';');
            groups.push({ name, members, outline, src: this.src(start).replace(/;$/, '') });
            continue;
          }
          // A node instance: `Kind name [at point] [{ fields }]`.
          if (this.current?.kind === 'name' && this.peek()?.kind === 'name' && !this.isW('by', 1)) {
            instances.push({ ...this.instance(), inMap: true });
            continue;
          }
          const at = this.loc();
          const from = this.list(() => this.postfix());
          this.punct('->');
          const to = this.list(() => this.postfix());
          this.word('by');
          const by = this.postfix();
          this.punct(';');
          edges.push({ from, to, by, src: this.src(start).replace(/;$/, ''), at });
        }
        this.punct('}');
      } else if (this.isW('diagram') && this.isP('{', 1)) places.push(...this.diagram());
      else instances.push({ ...this.instance(), inMap: false });
    }
    this.punct('}');
    this.end();
    return { name, instances, edges, groups, places };
  }

  /** `diagram { Checkout at (50, 40); … }`, in a layout file */
  private diagram(): LayoutFile['places'] {
    this.word('diagram');
    this.punct('{');
    const places: LayoutFile['places'] = [];
    const percent = () => {
      const e = this.expr();
      if (e.k !== 'num' || e.value < 0 || e.value > 100) this.fail(`a place is two numbers from 0 to 100, found ${e.src}`);
      return (e as { value: number }).value;
    };
    while (!this.isP('}')) {
      const name = this.ident();
      this.word('at');
      this.punct('(');
      const x = percent();
      this.punct(',');
      const y = percent();
      this.punct(')');
      this.punct(';');
      places.push({ name, at: [x, y] });
    }
    this.punct('}');
    return places;
  }

  /** `made`: in a story, where somebody makes it. */
  private instance(made = false): Instance {
    const loc = this.loc();
    const start = this.i;
    const kind = this.ident();
    const known = this.isP('[') ? (this.i = start, this.byKey(made)) : undefined;
    const instance: Instance = { kind, name: known?.name ?? this.ident(), ...(known ? { keys: known.keys } : {}), fields: [], loc };
    if (made && this.optW('by')) instance.by = this.party();
    if (instance.by && this.optW('from')) instance.from = this.list(() => this.thing(true));
    if (this.optW('at')) instance.at = this.additive();
    // `Spot R2S4 at (120, 40) size (40, 30)`: in the map, the area the node names, around its point.
    if (this.optW('size')) instance.size = this.additive();
    if (this.optW('in')) instance.in = this.postfix();
    if (this.isList(instance)) return instance;
    if (this.optP(';')) return instance;
    instance.fields.push(...this.recordFields(instance.from));
    return instance;
  }

  /** `= [T1, T2];`, or `= self + [T3] { synced: false; }`: what a thing that is a list holds. True when nothing follows it. */
  private isList(thing: { fields: { name: string; value: Expr }[]; listed?: boolean }): boolean {
    if (!this.optP('=')) return false;
    thing.fields.push({ name: 'list', value: this.expr() });
    thing.listed = true;
    if (!this.isP('{')) { this.punct(';'); return true; }
    return false;
  }

  /** A thing by its key: `StoredPart[Right01]`. `told`: in a story, where a key can come from a message (`Energy[q, CheckSetpoint.direction]`). */
  private byKey(told = false): { name: string; keys: Expr[] } {
    const kind = this.ident();
    this.punct('[');
    // `q.next` in a loop is a time that is known before the run.
    const keys = this.nested(() => this.list(() => this.expr())).map((key): Expr => {
      const time = keyText(key) === undefined ? this.timeOf(key) : undefined;
      return time === undefined ? key : { k: 'num', value: time, time: true, src: clockText(time) };
    });
    const texts = keys.map((key) => {
      const text = keyText(key);
      // A scene that is only looked at has no values yet.
      if (text === undefined && !this.checking && !(told && usesValue(key))) this.fail(`a key is written out here, a thing, a choice, a number, a text or a time${told ? ', or comes from a message (CheckPower.side)' : ''}: not ${key.src}`);
      return text ?? key.src;
    });
    this.punct(']');
    return { name: keyed(kind, texts), keys };
  }

  /** A time that is known before the run. While the system is not read yet, any split will do: enough to see what a file is about. */
  private timeOf(e: Expr, loose = false): number | undefined {
    const splits = this.splitsOf?.(this.systemPath);
    return knownTime(e, (type) => (splits ? splits.get(type) : { every: 900, from: 0 }), loose);
  }

  /** The name of a thing, its own or by its key. */
  private thing(told = false): string { return this.isP('[', 1) ? this.byKey(told).name : this.ident(); }

  /** `change Lamp by Catalog from ChangeProduct { price: 60; }` */
  private change(): Change {
    const loc = this.loc();
    this.word('change');
    const name = this.thing(true);
    // A world changes by itself; the model says whether this is one.
    const byItself = !this.isW('by');
    if (!byItself) this.word('by');
    const change: Change = { name, by: byItself ? name : this.party(), fields: [], loc, ...(byItself ? { byItself } : {}) };
    if (this.optW('from')) change.from = this.list(() => this.thing(true));
    if (this.isList(change)) return change;
    if (this.optP(';')) {
      if (!change.from) this.fail(`say what changes: change ${name} by ${change.by} from a message or a thing, or { field: value; }`);
      return change;
    }
    change.fields.push(...this.recordFields(change.from, true));
    return change;
  }

  /** `from`: what a `new` or `change` line is made from; a name alone takes the field of that name from it. */
  private recordFields(from?: string[], changes = false): { name: string; value: Expr }[] {
    this.punct('{');
    const fields: { name: string; value: Expr }[] = [];
    while (!this.isP('}')) {
      if (this.isP('...')) this.fail('name what is taken: { price; description; }');
      const start = this.i;
      const name = this.ident();
      // `power[14:00]: -1;`: that entry, and the others stay.
      if (this.isP('[')) {
        if (!changes) this.fail(`one entry is changed in a story: change … { ${name}[…]: …; }. Here give the whole ${name}: { key: value, … }`);
        this.punct('[');
        const key = this.nested(() => this.expr());
        this.punct(']');
        this.punct(':');
        const value = this.expr();
        const before = fields.find((field) => field.name === name);
        if (before?.value.k === 'put') { before.value.keys.push(key); before.value.values.push(value); before.value.src += `; ${this.src(start)}`; }
        else {
          const target = { k: 'member', target: { k: 'name', name: 'self', src: 'self' }, field: name, src: `self.${name}` } as Expr;
          fields.push({ name, value: this.node(start, { k: 'put', target, keys: [key], values: [value] }) });
        }
        if (!this.optP(';')) break;
        continue;
      }
      // `price;` is `price: AddProduct.price;`: taken as it is from what the line is made from.
      if (this.isP(';') || this.isP('}')) {
        if (from?.length !== 1) this.fail(from ? `say which one it is taken from: ${name}: ${from[0]}.${name}` : `give ${name} a value: ${name}: …, or say what it is taken from: from a message or a thing`);
        const target = { k: 'name', name: from[0], src: from[0] } as Expr;
        fields.push({ name, value: { ...this.node(start, { k: 'member', target, field: name }), src: `${from[0]}.${name}` } as Expr });
      } else {
        this.punct(':');
        fields.push({ name, value: this.expr() });
      }
      if (this.isP(',')) this.fail(`fields end with ; and not with a comma: { ${fields.map((field) => `${field.name}: …;`).join(' ')} }`);
      if (!this.optP(';')) break;
    }
    this.punct('}');
    return fields;
  }

  scenarioFile(others?: OtherFiles): ScenarioFile {
    const outline = this.outlined(others, new Map());
    const scenarios: Scenario[] = [];
    while (!this.isP('}')) {
      if (this.isW('scene')) this.checkScene();
      else scenarios.push(this.scenario());
    }
    this.punct('}');
    this.end();
    if (others) for (const [name, { from, at }] of outline.imported) {
      const other = this.opened(outline, name);
      if (!other.scenes.has(name) && !other.scenarios.has(name)) throw new PulseSyntaxError(`${from} has no scene or scenario ${name}`, at, this.name);
    }
    return { system: outline.system, imports: [...new Set([...outline.imported.values()].map(({ from }) => from))], scenarios };
  }

  /** Reads the imports and finds the scenes and scenarios, and stops where the first of them begins. */
  outlined(others: OtherFiles | undefined, opened: Outline['opened']): Outline {
    const outline: Outline = { name: this.name, system: '', scenes: new Map(), scenarios: new Set(), imported: new Map(), others, opened };
    this.outline = outline;
    opened.set(this.name, outline);
    while (this.optW('import')) {
      const at = this.i;
      const names = this.list(() => ({ at: this.loc(), name: this.ident() }));
      if (!this.optW('from')) this.fail(`say which file: import ${names.map(({ name }) => name).join(', ')} from "….pulse";`);
      const from = this.string();
      this.punct(';');
      for (const { name, at: where } of names) {
        if (outline.imported.has(name)) { this.i = at; this.fail(`${name} is imported twice`); }
        outline.imported.set(name, { from, at: where });
      }
    }
    this.word('scenarios');
    this.word('for');
    outline.system = this.plays = this.string();
    this.punct('{');
    const first = this.i;
    while (this.current && !this.isP('}')) {
      const scene = this.isW('scene');
      if (!scene && !this.isW('scenario')) this.fail(`expected "scenario" or "scene", found ${this.describe()}`);
      this.i++;
      const at = this.loc();
      const name = this.ident();
      if (outline.scenes.has(name) || outline.scenarios.has(name) || outline.imported.has(name)) { this.i--; this.fail(`there are two ${name}: a scene or scenario has a name of its own, also beside what is imported`); }
      if (scene) {
        this.punct('(');
        const params = this.isP(')') ? [] : this.list(() => this.loopName());
        this.punct(')');
        const twice = params.find((param, k) => params.findIndex((p) => p.name === param.name) !== k);
        if (twice) this.fail(`${twice.name} is named twice`);
        const start = this.i;
        this.skipBlock();
        outline.scenes.set(name, { name, params, body: this.tokens.slice(start, this.i), at, outline });
      } else {
        outline.scenarios.add(name);
        while (this.current && !this.isP('{')) this.i++;
        this.skipBlock();
      }
    }
    this.i = first;
    return outline;
  }

  /** The file that a name is imported from. */
  opened(by: Outline, name: string): Outline {
    const path = seenFrom(by.name, by.imported.get(name)!.from);
    const known = by.opened.get(path);
    if (known) return known;
    const other = new Parser(by.others!.read(path), path, this.splitsOf).outlined(by.others, by.opened);
    if (seenFrom(path, other.system) !== seenFrom(by.name, by.system)) throw new Error(`${path} plays ${other.system}, another system than ${by.name}`);
    return other;
  }

  /** Reads the lines of a scene, played or not. */
  private checkScene(): void {
    this.word('scene');
    const scene = this.outline!.scenes.get(this.ident())!;
    while (!this.isP('{')) this.i++;
    this.skipBlock();
    const parser = this.inScene(scene.body, scene);
    parser.checking = true;
    parser.sceneLines();
  }

  /** The system file, as seen from the file that is played: this one can be in another folder. */
  private get systemPath(): string { return seenFrom(this.name, this.plays); }

  private inScene(tokens: Token[], scene: Scene): Parser {
    const parser = new Parser(tokens, scene.outline.name, this.splitsOf, scene.outline.system);
    parser.outline = scene.outline;
    parser.within = [...this.within, scene];
    return parser;
  }

  private sceneLines(): StoryLine[] {
    this.punct('{');
    const lines = this.storyLines();
    this.punct('}');
    return lines;
  }

  /** `play PrepareOrder(BenOrder, BenPayment)`: the lines of the scene, with these names in them. */
  private play(): StoryLine[] {
    const at = this.loc();
    const outline = this.outline!;
    this.word('play');
    const start = this.i;
    const refuse = (why: string): never => { this.i = start; return this.fail(why); };
    const name = this.ident();
    const imported = outline.imported.has(name);
    if (!imported && !outline.scenes.has(name)) refuse(`there is no scene ${name}: write one beside the scenarios (scene ${name}(…) { … }), or import it (import ${name} from "….pulse";)`);
    this.punct('(');
    const given = this.isP(')') ? [] : this.nested(() => this.list(() => {
      const said = this.current?.kind === 'name' && this.isP(':', 1) ? this.ident() : undefined;
      if (said !== undefined) this.punct(':');
      const from = this.i;
      const value = this.expr();
      return { name: said, value, tokens: this.tokens.slice(from, this.i) };
    }));
    this.punct(')');
    this.optP(';');
    if (imported && !outline.others) return [];
    const scene = (imported ? this.opened(outline, name) : outline).scenes.get(name);
    if (!scene) return refuse(`${name} is not a scene`);
    if (this.within.includes(scene)) refuse(`scene ${name} plays itself`);
    const asked = `scene ${name}(${scene.params.map((p) => p.name).join(', ')})`;
    const values = new Map<string, Token[]>();
    given.forEach(({ name: said, value, tokens }, k) => {
      if (said === undefined && given.slice(0, k).some((g) => g.name !== undefined)) refuse('after a named value, every value is named');
      const param = said === undefined ? scene.params[k] : scene.params.find((p) => p.name === said);
      if (!param) return refuse(said === undefined ? `${asked} is given ${given.length} values` : `${asked} has no ${said}`);
      if (values.has(param.name)) refuse(`${param.name} is given twice`);
      values.set(param.name, param.type ? this.ofType(param.type, tokens, value) : tokens);
    });
    const missing = scene.params.filter((p) => !values.has(p.name)).map((p) => p.name);
    if (missing.length) refuse(`${asked} is not given ${missing.join(', ')}`);
    if (this.checking) return [];
    const { others, name: file } = scene.outline;
    const played = { name, ...(file !== others?.played && { file }), at };
    const tokens = withValues(scene.body.map((token) => ({ ...token, scene: played })), values, (token) => {
      throw new PulseSyntaxError(`${token.text} is already what scene ${name} is given`, token, file);
    });
    return this.inScene(tokens, scene).sceneLines();
  }

  /** `12:15` for a `q: Quarter` is the quarter that starts then, so that `q.end` can be said. */
  private ofType(type: string, tokens: Token[], value: Expr): Token[] {
    if (tokens[0]?.hidden && tokens.at(-1)?.hidden) return tokens;
    const time = value.k === 'member' ? this.timeOf(value) : undefined;
    if (time !== undefined) tokens = lex(clockText(time));
    const put = (kind: Token['kind'], text: string): Token => ({ kind, text, line: 0, column: 0, newlines: 0, hidden: true });
    return [put('name', type), put('punct', '('), ...tokens, put('punct', ')')];
  }

  private string(): string {
    const token = this.current;
    if (token?.kind !== 'string') this.fail(`expected a string, found ${this.describe()}`);
    this.i++;
    return JSON.parse(token.text) as string;
  }

  private scenario(): Scenario {
    const doc = this.doc();
    this.word('scenario');
    const scenario: Scenario = { name: this.ident(), doc, instances: [], stories: [] };
    if (this.optW('extends')) {
      scenario.extends = this.ident();
      if (this.isW('from')) this.fail(`a scenario of another file is imported at the top: import ${scenario.extends} from "….pulse";`);
      scenario.from = this.outline!.imported.get(scenario.extends)?.from;
    }
    this.punct('{');
    while (!this.isP('}')) {
      if (this.isW('run') && (this.isW('until', 1) || this.isW('from', 1))) {
        this.i++;
        if (this.optW('from')) scenario.begins = this.expr();
        this.word('until');
        scenario.until = this.expr();
        this.punct(';');
      } else if (this.isW('story') && this.peek()?.kind === 'name' && (this.isW('at', 2) || this.isW('after', 2) || this.isW('for', 2))) {
        scenario.stories.push(...this.story());
      } else if (this.isW('start') && this.isP('{', 1)) {
        if (scenario.start) this.fail('there is one start { … } in a scenario');
        this.i++;
        scenario.start = this.startChanges();
      } else if (this.isW('change')) this.fail('what is different at the start is written start { change … { … } }, and what changes later in a story');
      else scenario.instances.push(...this.things());
    }
    this.punct('}');
    return scenario;
  }

  /** `{ change Bess { charge: 1.5; } }`, with `for` too. */
  private startChanges(): StartChange[] {
    const all: StartChange[] = [];
    this.punct('{');
    while (!this.isP('}')) {
      if (this.optW('for')) {
        const passes = this.passes();
        const start = this.i;
        this.skipBlock();
        for (const pass of passes) all.push(...this.inPass(start, pass, (parser) => parser.startChanges()));
        continue;
      }
      const loc = this.loc();
      if (!this.isW('change')) this.fail(`at the start something that is there is different: change Lamp { price: 60; }, not ${this.describe()}`);
      this.i++;
      const name = this.thing();
      if (this.isW('by') || this.isW('from')) this.fail(`nobody does it: ${name} is like that from the start`);
      const change: StartChange = { name, ...(this.optW('in') && { in: this.postfix() }), fields: [], loc };
      if (!this.isList(change) && !(change.in && this.optP(';'))) change.fields.push(...this.recordFields());
      if (!change.in && !change.fields.length) this.fail(`say what is different: change ${name} { field: value; }`);
      all.push(change);
    }
    this.punct('}');
    return all;
  }

  /** One thing that is there from the start, or with `for` one for each item of a list. */
  private things(): Instance[] {
    if (!this.optW('for')) return [this.instance()];
    const passes = this.passes();
    const start = this.i;
    this.skipBlock();
    return passes.flatMap((pass) => this.inPass(start, pass, (parser) => {
      const all: Instance[] = [];
      parser.punct('{');
      while (!parser.isP('}')) all.push(...parser.things());
      parser.punct('}');
      return all;
    }));
  }

  /** One story, or with `for` one for each item of its list: `Store[Left01]`, `Store[Right01]`. */
  private story(): Story[] {
    const doc = this.doc();
    const at = this.loc();
    this.word('story');
    const name = this.ident();
    if (!this.optW('for')) return [this.told({ name, doc, at })];
    const passes = this.passes();
    // By its first value, or by all of them where the first does not tell the passes apart.
    const first = passes.map((pass) => pass.labels[0]);
    const labels = new Set(first).size === first.length ? first : passes.map((pass) => pass.labels.join(', '));
    const twice = labels.find((label, k) => labels.indexOf(label) !== k);
    if (twice !== undefined) this.fail(`story ${name} is told twice for ${twice}`);
    const start = this.i;
    while (this.current && !this.isP('{')) this.i++;
    this.skipBlock();
    return passes.map((pass, k) => this.inPass(start, pass, (parser) => parser.told({ name: `${name}[${labels[k]}]`, of: name, doc, at })));
  }

  /** What follows a story's name: when it starts, and its lines. */
  private told(named: Pick<Story, 'name' | 'of' | 'doc' | 'at'>): Story {
    const after = this.optW('after') ? this.list(() => this.storyName()) : [];
    const start = after.length ? undefined : (this.word('at'), this.additive());
    const every = start && this.optW('every') ? this.additive() : undefined;
    const until = every && this.optW('until') ? this.additive() : undefined;
    this.punct('{');
    const lines = this.storyLines();
    this.punct('}');
    return { ...named, start, after, every, until, lines };
  }

  /** `Store`, or one of its passes: `Store[Left01]`. */
  private storyName(): string {
    const name = this.ident();
    if (!this.optP('[')) return name;
    const values = this.nested(() => this.list(() => this.expr().src));
    this.punct(']');
    return `${name}[${values.join(', ')}]`;
  }

  private storyLines(): StoryLine[] {
    const lines: StoryLine[] = [];
    while (this.current && !this.isP('}')) {
      if (this.afterParty((k) => this.isP('->', k) || this.isW('does', k))) {
        const at = this.loc();
        const first = this.i;
        const { from, message, given, to, does, state } = this.flow();
        if (state) lines.push({ l: 'does', device: from, state: message, src: this.src(first).replace(/;$/, ''), at });
        else lines.push({ l: 'message', from, message, values: given.map((g) => g.value), given, to, src: this.src(first).replace(/;$/, ''), at, ...(does ? { does } : {}) });
      } else if (this.optW('wait')) {
        lines.push({ l: 'wait', over: this.expr() });
        this.punct(';');
      } else if (this.optW('for')) {
        const passes = this.passes();
        const start = this.i;
        this.skipBlock();
        for (const pass of passes) lines.push(...this.inPass(start, pass, (parser) => {
          parser.punct('{');
          const each = parser.storyLines();
          parser.punct('}');
          return each;
        }));
      } else if (this.isW('play')) lines.push(...this.play());
      else if (this.optW('new')) {
        const orChange = this.isW('or') && this.isW('change', 1);
        if (orChange) this.i += 2;
        const instance = this.instance(true);
        if (orChange && !instance.by) this.fail(`say who makes or changes it: new or change ${instance.name} by …`);
        lines.push({ l: 'new', instance, ...(orChange ? { orChange } : {}) });
      }
      else if (this.isW('change')) lines.push({ l: 'change', change: this.change() });
      else if (this.current?.kind === 'name' && this.peek()?.kind === 'name') this.fail(`something new is written "new ${this.current.text} ${this.peek()!.text} …", and a change "change ${this.peek()!.text} by …"`);
      else this.fail(`a story has messages (A -> Message() -> B), "new", "change", "wait", "for" and "play", not ${this.describe()}`);
    }
    return lines;
  }

  /** `q: Quarter`: the type whose intervals a loop goes through. */
  private loopName(): { name: string; type?: string } {
    const name = this.ident();
    if (!this.optP(':')) return { name };
    const type = this.ident();
    if (this.splitsOf && !this.splitsOf(this.systemPath).has(type)) { this.i--; this.fail(`${type} is not a type with a split (type Quarter = Interval every 15min); say only the name: ${name}`); }
    return { name, type };
  }

  /** `12:15..14:30`: each Quarter in it, by its start. */
  private startsIn(type: string): string[] {
    const at = this.i;
    const range = this.expr();
    const [from, to] = range.k === 'range' ? [this.timeOf(range.from, true), this.timeOf(range.to, true)] : [];
    if (from === undefined || to === undefined) { this.i = at; this.fail(`say from when until when, written out: 12:00..13:00, or a list: [12:00, 12:15]`); }
    const split = this.splitsOf?.(this.systemPath).get(type);
    if (!split) return [clockText(from)];
    for (const end of [from, to]) if (!isOn(split, end)) { this.i = at; this.fail(`${clockText(end)} is not where a ${type} starts or ends`); }
    const starts: string[] = [];
    for (let time = from; time < to - 1e-6; [, time] = around(split, time)) starts.push(clockText(time));
    if (!starts.length) { this.i = at; this.fail(`there is no ${type} in ${range.src}`); }
    return starts;
  }

  /** `x in [a, b]`, or `(x, y) in [(a, 1), (b, 2)]`, or `q: Quarter in 12:15..14:30`: what each pass puts in the place of the variables, and how it reads. */
  private passes(): { values: Map<string, Token[]>; labels: string[] }[] {
    const several = this.optP('(');
    const said = several ? this.list(() => this.loopName()) : [this.loopName()];
    const names = said.map(({ name }) => name);
    if (several) this.punct(')');
    const twice = names.find((name, k) => names.indexOf(name) !== k);
    if (twice) this.fail(`${twice} is named twice`);
    this.word('in');
    const typed = (k: number, tokens: Token[], value: Expr): Token[] => {
      const { type } = said[k];
      return type ? this.ofType(type, tokens, value) : tokens;
    };
    if (this.checking && !this.isP('[')) { this.expr(); return [{ values: new Map(), labels: [] }]; }
    if (!several && said[0].type && !this.isP('[')) return this.startsIn(said[0].type).map((text) => ({ values: new Map([[names[0], typed(0, lex(text), { k: 'none', src: text })]]), labels: [text] }));
    if (!this.isP('[')) this.fail(`the list is written out: for ${several ? `(${names.join(', ')})` : names[0]} in [ … ], not ${this.describe()}`);
    this.punct('[');
    if (this.isP(']')) this.fail('the list is empty: there is nothing to tell');
    const value = () => {
      const start = this.i;
      const value = this.expr();
      return { value, tokens: this.tokens.slice(start, this.i) };
    };
    const passes = this.nested(() => this.list(() => {
      const at = this.i;
      if (several) this.punct('(');
      const given = several ? this.list(value) : [value()];
      if (several) this.punct(')');
      if (given.length !== names.length) {
        this.i = at;
        this.fail(`give a value for each of ${names.join(', ')}: this has ${given.length}`);
      }
      return { values: new Map(names.map((name, k) => [name, typed(k, given[k].tokens, given[k].value)])), labels: given.map((g) => g.value.src) };
    }));
    this.punct(']');
    return passes;
  }

  /** Goes past `{ … }` without reading what is in it. */
  private skipBlock(): void {
    if (!this.isP('{')) this.fail(`expected "{", found ${this.describe()}`);
    let depth = 0;
    do {
      if (!this.current) this.fail('expected "}", found end of input');
      if (this.isP('{')) depth++;
      if (this.isP('}')) depth--;
      this.i++;
    } while (depth);
  }

  /** Reads what is between `start` and here, with the values of one pass in it. */
  private inPass<T>(start: number, pass: { values: Map<string, Token[]> }, read: (parser: Parser) => T): T {
    const tokens = withValues(this.tokens.slice(start, this.i), pass.values, (token) => {
      throw new PulseSyntaxError(`${token.text} is already a variable of the loop around it`, token, this.name);
    });
    const parser = new Parser(tokens, this.name, this.splitsOf, this.plays);
    parser.outline = this.outline;
    parser.within = this.within;
    parser.checking = this.checking;
    return read(parser);
  }

  /** A value of a message, in the order of its fields or named: `Lamp` or `product: Lamp`. */
  private storyValue(): { name?: string; value: Expr } {
    if (this.current?.kind === 'name' && this.isP(':', 1)) {
      const name = this.ident();
      this.punct(':');
      return { name, value: this.expr() };
    }
    return { value: this.expr() };
  }


  // ------------------------------------------------------------ expressions

  expr(): Expr {
    return this.or();
  }

  /** Brackets reset the `in` / `=>` restrictions of the surrounding context. */
  private nested<T>(parse: () => T): T {
    const saved = this.noIn;
    this.noIn = 0;
    try {
      return parse();
    } finally {
      this.noIn = saved;
    }
  }

  private node<T extends object>(start: number, value: T): Expr {
    return { ...value, src: this.src(start) } as unknown as Expr;
  }

  private or(): Expr {
    const start = this.i;
    let left = this.and();
    while (this.optW('or')) left = this.node(start, { k: 'binary', op: 'or', left, right: this.and() });
    return left;
  }

  private and(): Expr {
    const start = this.i;
    let left = this.not();
    while (this.optW('and')) left = this.node(start, { k: 'binary', op: 'and', left, right: this.not() });
    return left;
  }

  private not(): Expr {
    const start = this.i;
    if (this.optW('not')) return this.node(start, { k: 'unary', op: 'not', e: this.not() });
    const e = this.comparison();
    return this.optW('for') ? this.node(start, { k: 'for', e, over: this.additive() }) : e;
  }

  private noIn = 0;

  /** `a..b`, or one value. */
  private range(): Expr {
    const start = this.i;
    const from = this.additive();
    return this.optP('..') ? this.node(start, { k: 'range', from, to: this.additive() }) : from;
  }

  private comparison(): Expr {
    const start = this.i;
    const left = this.range();
    const token = this.current;
    if (token?.kind === 'punct' && comparisons.has(token.text)) {
      this.i++;
      return this.node(start, { k: 'binary', op: token.text as BinaryOp, left, right: this.range() });
    }
    if (this.optW('is')) return this.node(start, { k: 'is', e: left, type: this.ident() });
    if (!this.noIn && this.optW('in')) return this.node(start, { k: 'binary', op: 'in', left, right: this.range() });
    return left;
  }

  private additive(): Expr {
    const start = this.i;
    let left = this.multiplicative();
    while (this.isP('+') || this.isP('-')) {
      const op = this.current!.text as BinaryOp;
      this.i++;
      left = this.node(start, { k: 'binary', op, left, right: this.multiplicative() });
    }
    return left;
  }

  private multiplicative(): Expr {
    const start = this.i;
    let left = this.unary();
    while (this.isP('*') || this.isP('/')) {
      const op = this.current!.text as BinaryOp;
      this.i++;
      left = this.node(start, { k: 'binary', op, left, right: this.unary() });
    }
    return left;
  }

  private unary(): Expr {
    const start = this.i;
    if (this.optP('-')) return this.node(start, { k: 'unary', op: '-', e: this.unary() });
    return this.postfix();
  }

  postfix(): Expr {
    const start = this.i;
    let e = this.primary();
    while (true) {
      if (this.isP('.') && this.peek()?.kind === 'name') {
        this.i++;
        e = this.node(start, { k: 'member', target: e, field: this.ident() });
      } else if (this.optP('[')) {
        const at = this.i;
        // `[a..b]`, `[a..]`, `[..b]`: a part of a list.
        const from = this.isP('..') ? undefined : this.nested(() => this.additive());
        if (this.optP('..')) {
          const to = this.isP(']') ? undefined : this.nested(() => this.additive());
          this.punct(']');
          e = this.node(start, { k: 'slice', target: e, from, to });
          continue;
        }
        this.i = at;
        const keys = this.nested(() => this.list(() => this.keyItem()));
        const index = keys.length > 1 ? this.node(at, { k: 'tuple', items: keys }) : keys[0];
        this.punct(']');
        e = this.node(start, { k: 'index', target: e, index });
      } else return e;
    }
  }

  /** In brackets: a value, a range with open ends (`14:36..`, `..15:00`), or a key by name (`minute: 14:40`). */
  private keyItem(): Expr {
    const start = this.i;
    if (this.current?.kind === 'name' && this.isP(':', 1) && !this.isBinder(this.i)) {
      const name = this.ident();
      this.punct(':');
      return this.node(start, { k: 'named', name, value: this.keyItem() });
    }
    const open = (): Expr => ({ k: 'none', src: '' });
    if (this.optP('..')) return this.node(start, { k: 'range', from: open(), to: this.additive() });
    const at = this.i;
    const from = this.additive();
    if (this.optP('..')) return this.node(start, { k: 'range', from, to: this.isP(']') || this.isP(',') ? open() : this.additive() });
    this.i = at;
    return this.expr();
  }

  /** Does `x in`, `x, i in`, `q: Quarter in` or `q: Quarter, i in` start here? */
  private isBinder(at: number): boolean {
    const typed = this.isP(':', at + 1) ? at + 2 : at;
    return this.isW('in', typed + 1) || (this.isP(',', typed + 1) && this.isW('in', typed + 3));
  }

  /** `x in S`, or `x, i in S`: each item, and its place in the list from 0. `q: Quarter in evening`: each quarter of an interval. */
  private binder(): { name: string; type?: string; place?: string; source: Expr } {
    const name = this.ident();
    const type = this.optP(':') ? this.ident() : undefined;
    const place = this.optP(',') ? this.ident() : undefined;
    this.word('in');
    return { name, ...(type ? { type } : {}), ...(place ? { place } : {}), source: this.range() };
  }

  /** `{14:00: 1}` and `{Left01: 1, Right01: 2}` are dicts, `{ a: 1; b: 2; }` is a record: its names are fields. */
  private isDict(): boolean {
    if (this.isP('}', 1) || this.isP('...', 1)) return false;
    if (this.peek()?.kind !== 'name' || !(this.isP(':', 2) || this.isP(';', 2) || this.isP('}', 2))) return true;
    for (let depth = 0, k = 0; this.peek(k); k++) {
      if (['(', '[', '{'].some((open) => this.isP(open, k))) depth++;
      if ([')', ']', '}'].some((close) => this.isP(close, k)) && --depth === 0) return false;
      if (depth === 1 && this.isP(',', k)) return true;
      if (depth === 1 && this.isP(';', k)) return false;
    }
    return false;
  }

  private dict(): Expr {
    const start = this.i;
    this.punct('{');
    const [keys, values]: [Expr[], Expr[]] = [[], []];
    this.nested(() => {
      while (!this.isP('}')) {
        keys.push(this.additive());
        this.punct(':');
        values.push(this.expr());
        if (!this.optP(',')) break;
      }
    });
    this.punct('}');
    return this.node(start, { k: 'dict', keys, values });
  }

  private primary(): Expr {
    const start = this.i;
    const token = this.current;
    if (!token) this.fail('expected an expression');
    if (token.kind === 'number') {
      const clock = /^(\d+):(\d+)$/.exec(token.text);
      if (clock) {
        const [hours, minutes] = [Number(clock[1]), Number(clock[2])];
        if (hours > 24 || minutes > 59 || (hours === 24 && minutes)) this.fail(`${token.text} is no time of day`);
        this.i++;
        return this.node(start, { k: 'num', value: hours * 3600 + minutes * 60, time: true, clock: true });
      }
      this.i++;
      let value = Number(token.text);
      const unit = this.current;
      if (unit?.kind === 'name' && unit.newlines === 0 && !this.isP('.', 1) && !this.isP('(', 1)) {
        if (unit.text in timeUnits) {
          this.i++;
          value *= timeUnits[unit.text];
          return this.node(start, { k: 'num', value, time: true });
        }
        if (!notUnits.has(unit.text)) {
          this.i++;
          return this.node(start, { k: 'num', value, unit: unit.text });
        }
      }
      return this.node(start, { k: 'num', value });
    }
    if (token.kind === 'string') {
      this.i++;
      return this.node(start, { k: 'str', value: JSON.parse(token.text) as string });
    }
    if (this.optP('$')) { this.i--; this.fail('a name with $ stood for whatever a rule matched; a state names it: let part = one(p in Part where p.location == entry);'); }
    if (this.optP('(')) {
      const items = this.nested(() => this.list(() => this.expr()));
      this.punct(')');
      return items.length === 1 ? items[0] : this.node(start, { k: 'tuple', items });
    }
    if (this.optP('[')) {
      const items = this.isP(']') ? [] : this.nested(() => this.list(() => this.expr()));
      this.punct(']');
      return this.node(start, { k: 'list', items });
    }
    if (this.isP('{') && this.isDict()) return this.dict();
    if (this.isP('{')) return this.node(start, { k: 'record', fields: this.nested(() => this.recordFields()) });
    if (token.kind !== 'name') this.fail(`unexpected ${this.describe()}`);
    switch (token.text) {
      case 'none': this.i++; return this.node(start, { k: 'none' });
      case 'true': case 'false': this.i++; return this.node(start, { k: 'bool', value: token.text === 'true' });
      case 'forall': case 'exists': {
        this.i++;
        const bound = this.binder();
        let where = this.optW('where') ? this.expr() : undefined;
        let body: Expr;
        if (this.optP(':')) body = this.expr();
        else if (where) { body = where; where = undefined; } // `exists x in S where c`
        else this.fail('expected ":" or "where"');
        return this.node(start, { k: 'quant', q: token.text, ...bound, where, body });
      }
      case 'let': {
        this.i++;
        const name = this.ident();
        this.punct('=');
        this.noIn++;
        const value = this.expr();
        this.noIn--;
        this.word('in');
        return this.node(start, { k: 'let', name, value, body: this.expr() });
      }
      case 'if': {
        this.i++;
        const cond = this.expr();
        this.word('then');
        const then = this.expr();
        // Without `else` it is a rule: it holds whenever the condition does not.
        if (!this.optW('else')) return this.node(start, { k: 'binary', op: '=>', left: cond, right: then });
        return this.node(start, { k: 'if', cond, then, else: this.expr() });
      }
      case 'one':
        // `one(p in Part where p.location == at)`: the one there is, none if there is none.
        if (this.isP('(', 1) && this.isBinder(2)) {
          this.i += 2;
          const bound = this.binder();
          const where = this.optW('where') ? this.expr() : undefined;
          this.punct(')');
          const each = this.node(start, { k: 'map', ...bound, where, body: { k: 'name', name: bound.name, src: bound.name } });
          return this.node(start, { k: 'call', fn: 'one', args: [each] });
        }
        break;
      case 'count': case 'map': case 'sum': case 'dict':
        if (this.isP('(', 1) && this.isBinder(2)) {
          this.i += 2;
          const bound = this.binder();
          let result: Expr;
          const where = this.optW('where') ? this.expr() : undefined;
          if (token.text === 'count') {
            result = this.node(start, { k: 'count', ...bound, where });
          } else {
            this.punct(':');
            const each = this.node(start, { k: 'map', ...bound, where, body: this.expr(), ...(token.text === 'dict' && { key: { k: 'name' as const, name: bound.name, src: bound.name } }) });
            // `sum(x in S: e)` is short for `sum(map(x in S: e))`.
            result = token.text === 'sum' ? this.node(start, { k: 'call', fn: 'sum', args: [each] }) : each;
          }
          this.punct(')');
          return { ...result, src: this.src(start) };
        }
        break;
    }
    this.i++;
    if (this.isP('(')) {
      this.i++;
      const args = this.isP(')') ? [] : this.nested(() => this.list(() => this.expr()));
      this.punct(')');
      return this.node(start, { k: 'call', fn: token.text, args });
    }
    // `RealPart at gripper`: the object of that kind that lies there (a point, a node's area, a carrier), none if none.
    if (/^[A-Z]/.test(token.text) && this.isW('at')) {
      const kind: Expr = { k: 'name', name: token.text, src: token.text };
      this.i++;
      return this.node(start, { k: 'call', fn: 'lyingAt', args: [kind, this.postfix()] });
    }
    return this.node(start, { k: 'name', name: token.text });
  }
}
