// Recursive-descent parser for .pulse model, layout and scenario files.

import type {
  ActionDecl, Arrival, BinaryOp, CommandRight, Decl, Edge, Expr, Fact, FieldDecl, Instance, KindTag, LayoutFile,
  DeviceNodeDecl, Rule, Scenario, ScenarioFile, Step, Story, StoryLine, SystemFile, Transition, TransitionCause, Trigger, TypeRef,
} from './ast.ts';
import { lex, PulseSyntaxError, type SourceLocation, type Token } from './lexer.ts';

export { PulseSyntaxError } from './lexer.ts';

export function parseSystem(source: string, sourceName = '<input>'): SystemFile {
  return new Parser(source, sourceName).system();
}

export function parseLayout(source: string, sourceName = '<input>'): LayoutFile {
  return new Parser(source, sourceName).layout();
}

export function parseScenarios(source: string, sourceName = '<input>'): ScenarioFile {
  return new Parser(source, sourceName).scenarioFile();
}

export function parseExpression(source: string, sourceName = '<input>'): Expr {
  const parser = new Parser(source, sourceName);
  const expr = parser.expr();
  parser.end();
  return expr;
}

const units: Record<string, number> = { ms: 0.001, s: 1, min: 60, h: 3600, d: 86400 };
const comparisons = new Set(['==', '!=', '<', '<=', '>', '>=', '~=']);

class Parser {
  private readonly tokens: Token[];
  private readonly comments: Map<number, string[]> = new Map();
  private i = 0;
  private readonly name: string;

  constructor(source: string, sourceName: string) {
    this.name = sourceName;
    this.tokens = [];
    let pending: string[] = [];
    for (const token of lex(source, sourceName)) {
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
    return token ? { line: token.line, column: token.column } : { line: 1, column: 1 };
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
    for (let k = start; k < this.i; k++) {
      const token = this.tokens[k];
      const previous = this.tokens[k - 1];
      const tight = k === start
        || (token.kind === 'punct' && ['.', ',', ')', ']', ';', ':'].includes(token.text))
        || (token.kind === 'punct' && ['(', '['].includes(token.text) && previous?.kind === 'name')
        || (previous?.kind === 'punct' && ['(', '[', '.', '$'].includes(previous.text))
        || (token.kind === 'name' && previous?.kind === 'number' && token.text in units);
      out += (tight ? '' : ' ') + token.text;
    }
    return out;
  }
  private list<T>(item: () => T, separator = ','): T[] {
    const items = [item()];
    while (this.optP(separator)) items.push(item());
    return items;
  }
  private names(): string[] {
    return this.list(() => this.ident());
  }

  // ------------------------------------------------------------ system file

  system(): SystemFile {
    this.word('system');
    const name = this.ident();
    this.punct('{');
    const decls: Decl[] = [];
    while (!this.isP('}')) decls.push(this.decl());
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
          this.punct(';');
          return { ...base, d: 'type', alias };
        }
        return { ...base, d: 'type', fields: this.fieldBlock() };
      }
      case 'enum': {
        this.punct('{');
        const values = this.names();
        this.punct('}');
        return { ...base, d: 'enum', values };
      }
      case 'node': case 'device': case 'entity':
        return this.kindDecl(keyword, base);
      case 'knowledge': {
        if (!this.isP('{') || !['owner', 'facts'].includes(this.peek()?.text ?? '')) {
          const body: Decl[] = [];
          this.punct('{');
          while (!this.isP('}')) {
            if (!['entity', 'device', 'type', 'enum', 'message', 'lifecycle', 'constraint'].some((word) => this.isW(word))) this.fail(`knowledge holds entities, devices, types, messages, lifecycles and constraints, not ${this.describe()}`);
            body.push(this.decl());
          }
          this.punct('}');
          return { ...base, d: 'domain', body };
        }
        let owner = '';
        let facts: Fact[] = [];
        this.entries({
          owner: () => { owner = this.ident(); },
          facts: () => { facts = this.list(() => this.fact()); },
        });
        if (!owner) this.fail(`knowledge ${name} needs an owner`);
        return { ...base, d: 'knowledge', owner, facts };
      }
      case 'module': {
        const module = { knows: [] as string[], decides: [] as string[], writes: [] as string[], reads: [] as string[], receives: [] as string[], receiveAreas: {} as Record<string, string>, sends: [] as string[], commands: [] as CommandRight[] };
        this.entries({
          knows: () => { module.knows = this.names(); },
          decides: () => { module.decides = this.names(); },
          writes: () => { module.writes = this.list(() => this.fact().src); },
          reads: () => { module.reads = this.list(() => this.fact().src); },
          // `Signal within area`: the module is wired to that signal only from devices and nodes in the area.
          receives: () => {
            module.receives = this.list(() => {
              const message = this.ident();
              if (this.optW('within')) module.receiveAreas[message] = this.ident();
              return message;
            });
          },
          sends: () => { module.sends = this.names(); },
          commands: () => { module.commands = this.list(() => this.commandRight()); },
        });
        return { ...base, d: 'module', ...module };
      }
      case 'message': case 'signal':
        return { ...base, d: 'message', signal: keyword === 'signal', fields: this.fieldBlock() };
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

  /** A line of a story: `From -> Message(values) -> To, To`. */
  private flow(): { from: string; message: string; values: Expr[]; to: string[] } {
    const from = this.ident();
    this.punct('->');
    const message = this.ident();
    let values: Expr[] = [];
    if (this.optP('(')) {
      if (!this.isP(')')) values = this.nested(() => this.list(() => this.storyValue()).flat());
      this.punct(')');
    }
    this.punct('->');
    const to = this.names();
    this.optP(';');
    return { from, message, values, to };
  }

  private entries(handlers: Record<string, () => void>): void {
    this.punct('{');
    while (!this.isP('}')) {
      const key = this.ident();
      const handler = handlers[key];
      if (!handler) { this.i--; this.fail(`unknown entry "${key}"`); }
      this.punct(':');
      handler();
      this.punct(';');
    }
    this.punct('}');
  }

  /** `From -> To (by Module.decision | on Message | when condition) [guard condition];` */
  private transition(): Transition {
    const start = this.i;
    const at = this.loc();
    const from = this.ident();
    this.punct('->');
    const to = this.ident();
    let cause: TransitionCause;
    if (this.optW('by')) {
      const module = this.ident();
      this.punct('.');
      cause = { by: { module, decision: this.ident() } };
    } else if (this.optW('on')) cause = { on: this.ident() };
    else if (this.optW('when')) cause = { when: this.expr() };
    else this.fail('expected "by", "on" or "when" after a transition');
    const guard = this.optW('guard') ? this.expr() : undefined;
    this.punct(';');
    return { from, to, cause, guard, src: this.src(start).replace(/;$/, ''), at };
  }

  private fact(): Fact {
    const start = this.i;
    const kind = this.ident();
    const field = this.optP('.') ? this.ident() : undefined;
    const area = this.optW('within') ? this.ident() : undefined;
    return { kind, field, area, src: this.src(start) };
  }

  private commandRight(): CommandRight {
    const kind = this.ident();
    this.punct('.');
    const action = this.ident();
    const area = this.optW('within') ? this.ident() : undefined;
    return { kind, action, area };
  }

  private kindDecl(tag: KindTag, base: { name: string; doc: string; at: SourceLocation }): Decl {
    // Traits: `located` (has a location and moves continuously), `carries …` (other entities can be
    // located on it; a device that carries says at which point: `carries Entity at tool`), `holds …`
    // (a node that takes several things).
    let located = false;
    let carries: string[] | 'many' | undefined;
    let carryAt: Expr | undefined;
    let holds: string[] | 'many' | undefined;
    while (true) {
      if (this.optW('located')) located = true;
      else if (this.optW('carries')) {
        carries = this.optW('many') ? 'many' : this.names();
        if (this.optW('at')) carryAt = this.postfix();
      }
      else if (this.optW('holds')) holds = this.optW('many') ? 'many' : this.names();
      else break;
    }
    const decl = { ...base, d: tag, located, carries, carryAt, holds, fields: [] as FieldDecl[], nodes: [] as DeviceNodeDecl[], actions: [] as ActionDecl[], rules: [] as Rule[] };
    if (this.optP(';')) return decl;
    this.punct('{');
    while (!this.isP('}')) {
      if (this.isW('node') && this.peek()?.kind === 'name') {
        this.i++;
        const node: DeviceNodeDecl = { name: this.ident() };
        if (this.optW('at')) node.at = this.expr();
        if (this.optW('along')) node.along = this.expr();
        this.punct(';');
        decl.nodes.push(node);
      } else if (this.isW('action')) {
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
      } else if (this.isW('when')) {
        decl.rules.push(this.rule(undefined, undefined, this.i));
      } else {
        decl.fields.push(this.field());
      }
    }
    this.punct('}');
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
      return { name, type: { t: 'symbol' }, state: true, lifecycle: true, at };
    }
    const type = this.type();
    const init = this.optP('=') ? this.expr() : undefined;
    const from = this.optW('from') ? this.names() : undefined;
    const mirrors = this.optW('mirrors') ? this.expr() : undefined;
    this.punct(';');
    return { name, type, state: state || Boolean(from), key, init, mirrors, from, at };
  }

  private type(): TypeRef {
    let type: TypeRef;
    if (this.optW('list')) type = { t: 'list', of: this.type() };
    else if (this.optW('map')) {
      const key = this.type();
      this.word('to');
      type = { t: 'map', key, value: this.type() };
    } else if (this.isW('id') && this.peek()?.kind === 'name') {
      this.i++;
      type = { t: 'id', of: this.ident() };
    } else if (this.optW('symbol')) type = { t: 'symbol' };
    else if (this.optP('(')) {
      const items = this.list(() => this.type());
      this.punct(')');
      type = { t: 'tuple', items };
    } else type = { t: 'named', name: this.ident() };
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
    if (this.optW('wait')) return finish({ s: 'wait', over: this.expr() });
    // `create Kind Name …` or, unnamed, `create Kind { … }` / `create Kind in place …`.
    const third = this.peek(2);
    if (this.isW('create') && this.peek()?.kind === 'name' && (third?.kind === 'name' || (third?.kind === 'punct' && third.text === '{'))) {
      this.i++;
      const kind = this.ident();
      const name = this.isW('in') || this.isP('{') ? undefined : this.ident();
      const location = this.optW('in') ? this.postfix() : undefined;
      const fields = this.isP('{') ? this.recordFields() : [];
      return finish({ s: 'create', kind, name, in: location, fields });
    }
    if (this.optW('send')) {
      const module = this.ident();
      this.punct('.');
      const message = this.ident();
      return finish({ s: 'send', module, message, args: this.namedArgs() });
    }
    if (this.optW('emit')) {
      const message = this.ident();
      return finish({ s: 'emit', message, args: this.namedArgs() });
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
    const target = this.postfix();
    if (this.isP('(')) {
      if (target.k !== 'member') this.fail('a command needs the form device.action(…)');
      this.punct('(');
      const args = this.isP(')') ? [] : this.list(() => this.expr());
      this.punct(')');
      return finish({ s: 'command', device: target.target, action: target.field, args });
    }
    this.punct('=');
    return finish({ s: 'assign', target, value: this.expr() });
  }

  private namedArgs(): { name: string; value: Expr }[] {
    this.punct('(');
    const args = this.isP(')') ? [] : this.list(() => {
      const name = this.ident();
      this.punct(':');
      return { name, value: this.expr() };
    });
    this.punct(')');
    return args;
  }

  /** `[Module[.decision][label]:] trigger [after d] => body` */
  private rule(module: string | undefined, label: string | undefined, start: number): Rule {
    const at = this.loc();
    let trigger: Trigger;
    this.noImplies++;
    if (this.optW('at')) trigger = { t: 'at', time: this.expr(), every: this.optW('every') ? this.expr() : undefined };
    else if (this.optW('on')) {
      const message = this.ident();
      const fields = this.isP('(')
        ? this.namedArgs().map(({ name, value }) => ({ name, pattern: value }))
        : [];
      trigger = { t: 'on', message, fields, when: this.optW('when') ? this.expr() : undefined };
    } else {
      this.word('when');
      trigger = { t: 'when', cond: this.expr() };
    }
    const delay = this.optW('after') ? this.expr() : undefined;
    this.noImplies--;
    this.punct('=>');
    const body = this.isP('{') ? this.block() : this.step(false);
    this.optP(';');
    return { module, label, trigger, delay, body, at, src: this.src(start) };
  }

  // ------------------------------------------------------------ layout and scenario files

  layout(): LayoutFile {
    this.word('layout');
    const name = this.ident();
    this.punct('{');
    const instances: Instance[] = [];
    const areas: LayoutFile['areas'] = [];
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
      else if (this.isW('area') && this.peek()?.kind === 'name' && this.isP(':', 2)) {
        this.i++;
        const area = this.ident();
        this.punct(':');
        areas.push({ name: area, members: this.list(() => this.postfix()) });
        this.punct(';');
      } else instances.push({ ...this.instance(), inMap: false });
    }
    this.punct('}');
    this.end();
    return { name, instances, areas, edges, groups, places };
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

  private instance(): Instance {
    const loc = this.loc();
    const kind = this.ident();
    const name = this.ident();
    const instance: Instance = { kind, name, fields: [], loc };
    if (this.optW('at')) instance.at = this.additive();
    if (this.optW('in')) instance.in = this.postfix();
    if (this.optP(';')) return instance;
    instance.fields = this.recordFields();
    return instance;
  }

  private recordFields(): { name: string; value: Expr }[] {
    this.punct('{');
    const fields: { name: string; value: Expr }[] = [];
    while (!this.isP('}')) {
      const name = this.ident();
      this.punct(':');
      fields.push({ name, value: this.expr() });
      if (!this.optP(';')) break;
    }
    this.punct('}');
    return fields;
  }

  scenarioFile(): ScenarioFile {
    this.word('scenarios');
    this.word('for');
    const system = this.string();
    const layout = this.optW('layout') ? this.string() : undefined;
    this.punct('{');
    const scenarios: Scenario[] = [];
    while (!this.isP('}')) scenarios.push(this.scenario());
    this.punct('}');
    this.end();
    return { system, layout, scenarios };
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
    const scenario: Scenario = { name: this.ident(), doc, instances: [], arrivals: [], rules: [], stories: [], without: [] };
    if (this.optW('extends')) scenario.extends = this.ident();
    this.punct('{');
    while (!this.isP('}')) {
      const start = this.i;
      if (this.isW('run') && this.isW('until', 1)) {
        this.i += 2;
        scenario.until = this.expr();
        this.punct(';');
      } else if (this.isW('story') && this.peek()?.kind === 'name' && this.isW('at', 2)) {
        scenario.stories.push(this.story());
      } else if (this.optW('arrivals')) {
        scenario.arrivals.push(this.arrival());
      } else if (this.optW('without')) {
        scenario.without.push(...this.names());
        this.punct(';');
      } else if (this.current?.kind === 'name' && (this.isP(':', 1) || this.isP('[', 1) || (this.isP('.', 1) && (this.isP(':', 3) || this.isP('[', 3))))) {
        const module = this.ident();
        const decision = this.optP('.') ? this.ident() : undefined;
        let label: string | undefined;
        if (this.optP('[')) { label = this.ident(); this.punct(']'); }
        this.punct(':');
        scenario.rules.push({ ...this.rule(module, label, start), decision });
      } else scenario.instances.push(this.instance());
    }
    this.punct('}');
    return scenario;
  }

  private story(): Story {
    const doc = this.doc();
    this.word('story');
    const name = this.ident();
    this.word('at');
    const start = this.additive();
    const every = this.optW('every') ? this.additive() : undefined;
    this.punct('{');
    const lines: StoryLine[] = [];
    while (!this.isP('}')) {
      if (this.isP('->', 1)) {
        const at = this.loc();
        const first = this.i;
        const { from, message, values, to } = this.flow();
        lines.push({ l: 'message', from, message, values, to, src: this.src(first).replace(/;$/, ''), at });
      } else if (this.optW('wait')) {
        lines.push({ l: 'wait', over: this.expr() });
        this.punct(';');
      } else lines.push({ l: 'new', instance: this.instance() });
    }
    this.punct('}');
    return { name, doc, start, every, lines };
  }

  /** A value of a message; `10 Lamp` is two values, the thing and how many: Lamp, 10. */
  private storyValue(): Expr[] {
    const value = this.expr();
    if (value.k !== 'num' || this.current?.kind !== 'name') return [value];
    return [this.expr(), value];
  }

  private arrival(): Arrival {
    const parts = this.names();
    this.word('at');
    const place = this.postfix();
    this.word('from');
    const from = this.additive();
    this.word('every');
    const every = this.additive();
    this.word('seed');
    const token = this.current;
    if (token?.kind !== 'number') this.fail('expected a seed number');
    this.i++;
    this.punct(';');
    return { parts, place, from, every, seed: Number(token.text) };
  }

  // ------------------------------------------------------------ expressions

  expr(): Expr {
    const start = this.i;
    const left = this.atExpr();
    if (!this.noImplies && this.optP('=>')) return this.node(start, { k: 'binary', op: '=>', left, right: this.expr() });
    return left;
  }

  /** Brackets reset the `in` / `=>` restrictions of the surrounding context. */
  private nested<T>(parse: () => T): T {
    const saved = [this.noIn, this.noImplies];
    this.noIn = 0;
    this.noImplies = 0;
    try {
      return parse();
    } finally {
      [this.noIn, this.noImplies] = saved;
    }
  }

  private node<T extends object>(start: number, value: T): Expr {
    return { ...value, src: this.src(start) } as unknown as Expr;
  }

  private atExpr(): Expr {
    const start = this.i;
    const e = this.or();
    if (this.optW('at')) return this.node(start, { k: 'at', e, when: this.or() });
    return e;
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
    return this.comparison();
  }

  private noIn = 0;
  private noImplies = 0;

  private comparison(): Expr {
    const start = this.i;
    const left = this.additive();
    const token = this.current;
    if (token?.kind === 'punct' && comparisons.has(token.text)) {
      this.i++;
      return this.node(start, { k: 'binary', op: token.text as BinaryOp, left, right: this.additive() });
    }
    if (this.optW('is')) {
      if (this.optW('prefix')) {
        this.word('of');
        return this.node(start, { k: 'prefix', left, right: this.additive() });
      }
      return this.node(start, { k: 'is', e: left, type: this.ident() });
    }
    if (!this.noIn && this.optW('in')) return this.node(start, { k: 'binary', op: 'in', left, right: this.additive() });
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
        const index = this.nested(() => this.expr());
        this.punct(']');
        e = this.node(start, { k: 'index', target: e, index });
      } else return e;
    }
  }

  private binder(): { name: string; source: Expr } {
    const name = this.ident();
    this.word('in');
    return { name, source: this.additive() };
  }

  private primary(): Expr {
    const start = this.i;
    const token = this.current;
    if (!token) this.fail('expected an expression');
    if (token.kind === 'number') {
      this.i++;
      let value = Number(token.text);
      const unit = this.current;
      if (unit?.kind === 'name' && unit.text in units && unit.newlines === 0) {
        this.i++;
        value *= units[unit.text];
      }
      return this.node(start, { k: 'num', value });
    }
    if (token.kind === 'string') {
      this.i++;
      return this.node(start, { k: 'str', value: JSON.parse(token.text) as string });
    }
    if (this.optP('$')) return this.node(start, { k: 'var', name: this.ident() });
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
    if (this.isP('{')) return this.node(start, { k: 'record', fields: this.nested(() => this.recordFields()) });
    if (token.kind !== 'name') this.fail(`unexpected ${this.describe()}`);
    switch (token.text) {
      case 'none': this.i++; return this.node(start, { k: 'none' });
      case 'true': case 'false': this.i++; return this.node(start, { k: 'bool', value: token.text === 'true' });
      case 'forall': case 'exists': {
        this.i++;
        const { name, source } = this.binder();
        let where = this.optW('where') ? this.expr() : undefined;
        let body: Expr;
        if (this.optP(':')) body = this.expr();
        else if (where) { body = where; where = undefined; } // `exists x in S where c`
        else this.fail('expected ":" or "where"');
        return this.node(start, { k: 'quant', q: token.text, name, source, where, body });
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
        this.word('else');
        return this.node(start, { k: 'if', cond, then, else: this.expr() });
      }
      case 'first':
        if (this.isW('time', 1)) {
          this.i += 2;
          return this.node(start, { k: 'firstTime', e: this.not() });
        }
        break;
      case 'count': case 'map': case 'sum':
        if (this.isP('(', 1) && this.isW('in', 3)) {
          this.i += 2;
          const { name, source } = this.binder();
          let result: Expr;
          const where = this.optW('where') ? this.expr() : undefined;
          if (token.text === 'count') {
            result = this.node(start, { k: 'count', name, source, where });
          } else {
            this.punct(':');
            const each = this.node(start, { k: 'map', name, source, where, body: this.expr() });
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
    return this.node(start, { k: 'name', name: token.text });
  }
}
