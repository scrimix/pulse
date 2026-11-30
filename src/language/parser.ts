const declarationKinds = [
  'type', 'entity', 'topology', 'world', 'module', 'device', 'message',
  'knowledge', 'constraint', 'recipe',
] as const;

type DeclarationKind = typeof declarationKinds[number];
const allowedKinds: ReadonlySet<string> = new Set(declarationKinds);

export interface SourceLocation {
  line: number;
  column: number;
}

export type PulseValue =
  | { kind: 'reference'; path: string[]; at: SourceLocation }
  | { kind: 'string'; value: string; at: SourceLocation }
  | { kind: 'number'; value: number; at: SourceLocation };

export interface PulseEntry {
  key: string;
  name?: string;
  values: PulseValue[];
  at: SourceLocation;
}

export interface PulseDeclaration {
  kind: DeclarationKind;
  name: string;
  entries: PulseEntry[];
  at: SourceLocation;
}

export type RouteValue = PulseValue | { kind: 'binding'; name: string; at: SourceLocation };

export interface MessageRoute {
  from: string;
  to: string;
  message: string;
  fields: { name: string; value: RouteValue }[];
}

export type ScenarioStatement = (
  | { kind: 'until'; time: number }
  | { kind: 'send'; time: number; route: MessageRoute }
  | { kind: 'on'; match: MessageRoute; delay: number; route: MessageRoute }
  | { kind: 'join'; matches: MessageRoute[]; delay: number; route: MessageRoute }
  | { kind: 'arrivals'; time: number; batch: string; seed: number; every: number }
) & { at: SourceLocation };

export interface PulseScenario {
  name: string;
  entries: PulseEntry[];
  script: ScenarioStatement[];
}

export interface PulseScenarioFile {
  system: string;
  data: string;
  scenarios: PulseScenario[];
}

export interface PulseSystem {
  name: string;
  declarations: PulseDeclaration[];
}

export class PulseSyntaxError extends SyntaxError {
  readonly at: SourceLocation;
  readonly sourceName: string;

  constructor(message: string, at: SourceLocation, sourceName: string) {
    super(`${sourceName}:${at.line}:${at.column}: ${message}`);
    this.name = 'PulseSyntaxError';
    this.at = at;
    this.sourceName = sourceName;
  }
}

type TokenKind = 'name' | 'string' | 'number' | '{' | '}' | '(' | ')' | ':' | ',' | ';' | '.' | '->' | '$' | 'end';
interface Token {
  kind: TokenKind;
  text: string;
  at: SourceLocation;
}

export function parsePulse(source: string, sourceName = '<input>'): PulseSystem {
  return parseDocument(source, sourceName, 'system');
}

export function parseScenarios(source: string, sourceName = '<input>'): PulseScenarioFile {
  return parseDocument(source, sourceName, 'scenarios');
}

function parseDocument(source: string, sourceName: string, root: 'system'): PulseSystem;
function parseDocument(source: string, sourceName: string, root: 'scenarios'): PulseScenarioFile;
function parseDocument(source: string, sourceName: string, root: 'system' | 'scenarios'): PulseSystem | PulseScenarioFile {
  let offset = 0;
  let line = 1;
  let column = 1;
  const lexical = /\s+|\/\/[^\r\n]*|"(?:[^"\\\r\n]|\\[^\r\n])*"|[A-Za-z_][A-Za-z0-9_]*|-?\d+(?:\.\d+)?|->|[{}():,;.$]/y;

  function scan(): Token {
    while (offset < source.length) {
      const at = { line, column };
      lexical.lastIndex = offset;
      const match = lexical.exec(source);
      if (!match) throw new PulseSyntaxError(`unexpected character ${JSON.stringify(source[offset])}`, at, sourceName);
      const [text] = match;
      offset += text.length;
      const lines = text.split(/\r\n|\r|\n/);
      line += lines.length - 1;
      column = lines.length > 1 ? lines[lines.length - 1].length + 1 : column + text.length;
      if (/^\s|^\/\//.test(text)) continue;
      if (text.startsWith('"')) return { kind: 'string', text, at };
      if (/^-?\d/.test(text)) return { kind: 'number', text, at };
      if (/^[A-Za-z_]/.test(text)) return { kind: 'name', text, at };
      return { kind: text as TokenKind, text, at };
    }
    return { kind: 'end', text: '', at: { line, column } };
  }

  let current = scan();

  function take(kind: TokenKind): Token {
    const token = current;
    if (token.kind !== kind) {
      const expected = kind === 'name' ? 'a name' : kind === 'end' ? 'end of input' : JSON.stringify(kind);
      const actual = token.kind === 'end' ? 'end of input' : JSON.stringify(token.text);
      throw new PulseSyntaxError(`expected ${expected}, found ${actual}`, token.at, sourceName);
    }
    current = scan();
    return token;
  }

  function value(): PulseValue {
    const token = current;
    if (token.kind === 'string') {
      return { kind: 'string', value: string(), at: token.at };
    }
    if (token.kind === 'number') {
      return { kind: 'number', value: number(), at: token.at };
    }
    const path = [take('name').text];
    while (current.kind === '.') {
      take('.');
      path.push(take('name').text);
    }
    return { kind: 'reference', path, at: token.at };
  }

  function string(): string {
    const token = take('string');
    try {
      return JSON.parse(token.text) as string;
    } catch {
      throw new PulseSyntaxError('invalid string escape', token.at, sourceName);
    }
  }

  function number(): number {
    const token = take('number');
    const result = Number(token.text);
    if (!Number.isFinite(result)) throw new PulseSyntaxError('number is out of range', token.at, sourceName);
    return result;
  }

  function keyword(word: string): Token {
    const token = take('name');
    if (token.text !== word) throw new PulseSyntaxError(`expected "${word}"`, token.at, sourceName);
    return token;
  }

  function duration(): number {
    const amount = number();
    const unit = take('name');
    if (amount < 0) throw new PulseSyntaxError('time must be nonnegative', unit.at, sourceName);
    if (unit.text === 's') return amount;
    if (unit.text === 'ms') return amount / 1000;
    throw new PulseSyntaxError('expected time unit "s" or "ms"', unit.at, sourceName);
  }

  function messageRoute(from: string): MessageRoute {
    take('->');
    const message = take('name').text;
    take('(');
    const fields: MessageRoute['fields'] = [];
    if (current.kind !== ')') {
      while (true) {
        const name = take('name');
        if (fields.some((field) => field.name === name.text)) {
          throw new PulseSyntaxError(`duplicate payload field "${name.text}"`, name.at, sourceName);
        }
        take(':');
        fields.push({ name: name.text, value: routeValue() });
        if (current.kind !== ',') break;
        take(',');
      }
    }
    take(')');
    take('->');
    return { from, to: take('name').text, message, fields };
  }

  function routeValue(): RouteValue {
    if (current.kind !== '$') return value();
    const { at } = take('$');
    return { kind: 'binding', name: take('name').text, at };
  }

  function scenarioStatement(): ScenarioStatement {
    const start = take('name');
    const at = start.at;
    if (start.text === 'run') {
      keyword('until');
      const time = duration();
      take(';');
      return { kind: 'until', time, at };
    }
    if (start.text === 'on') {
      const from = take('name').text;
      if (from === 'all') {
        take('{');
        const matches = [messageRoute(take('name').text)];
        take(';');
        while (current.kind !== '}') {
          matches.push(messageRoute(take('name').text));
          take(';');
        }
        take('}');
        keyword('after');
        const delay = duration();
        take(':');
        const route = messageRoute(take('name').text);
        take(';');
        return { kind: 'join', matches, delay, route, at };
      }
      const match = messageRoute(from);
      keyword('after');
      const delay = duration();
      take(':');
      const route = messageRoute(take('name').text);
      take(';');
      return { kind: 'on', match, delay, route, at };
    }
    if (start.text !== 'at') throw new PulseSyntaxError('expected a scenario statement', at, sourceName);
    const time = duration();
    const from = take('name').text;
    if (from === 'arrivals') {
      const batch = take('name').text;
      keyword('seed');
      const seed = number();
      keyword('every');
      const every = duration();
      take(';');
      return { kind: 'arrivals', time, batch, seed, every, at };
    }
    const route = messageRoute(from);
    take(';');
    return { kind: 'send', time, route, at };
  }

  function entry(): PulseEntry {
    const key = take('name');
    const name = current.kind === 'name' ? take('name').text : undefined;
    take(':');
    const values = [value()];
    while (current.kind === ',') {
      take(',');
      values.push(value());
    }
    take(';');
    return { key: key.text, name, values, at: key.at };
  }

  function declaration(): PulseDeclaration {
    const kind = take('name');
    if (!allowedKinds.has(kind.text)) {
      throw new PulseSyntaxError(`unknown declaration ${JSON.stringify(kind.text)}`, kind.at, sourceName);
    }
    const name = take('name').text;
    take('{');
    const entries: PulseEntry[] = [];
    while (current.kind !== '}') entries.push(entry());
    take('}');
    return { kind: kind.text as DeclarationKind, name, entries, at: kind.at };
  }

  function scenario(): PulseScenario {
    keyword('scenario');
    const name = take('name').text;
    take('{');
    const entries: PulseEntry[] = [];
    const script: ScenarioStatement[] = [];
    while (current.kind !== '}') {
      if (current.kind === 'name' && current.text === 'start') entries.push(entry());
      else script.push(scenarioStatement());
    }
    take('}');
    return { name, entries, script };
  }

  keyword(root);
  if (root === 'scenarios') {
    keyword('for');
    const system = string();
    take('{');
    keyword('data');
    take(':');
    const data = string();
    take(';');
    const scenarios: PulseScenario[] = [];
    while (current.kind !== '}') scenarios.push(scenario());
    take('}');
    take('end');
    return { system, data, scenarios };
  }
  const name = take('name').text;
  take('{');
  const declarations: PulseDeclaration[] = [];
  while (current.kind !== '}') declarations.push(declaration());
  take('}');
  take('end');
  return { name, declarations };
}
