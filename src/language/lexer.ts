// Shared lexer for .pulse model, layout and scenario files (parser and formatter).

export interface SourceLocation {
  line: number;
  column: number;
  /** The line is in a scene that a story plays. */
  scene?: PlayedScene;
}

/** `file`: the one the scene is in, none for the file that is played. `at`: the `play` line, itself perhaps in a scene. */
export interface PlayedScene { name: string; file?: string; at: SourceLocation }

export interface Token extends SourceLocation {
  kind: 'name' | 'string' | 'number' | 'comment' | 'punct';
  text: string;
  /** Line breaks between this token and the previous one. */
  newlines: number;
  /** Put there by a loop, and left out of the text of a line (`Quarter(12:15)` for a `q: Quarter` reads `12:15`). */
  hidden?: boolean;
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

const lexical = /\s+|\/\/[^\r\n]*|"(?:[^"\\\r\n]|\\[^\r\n])*"|[A-Za-z_][A-Za-z0-9_]*|\d{1,2}:\d{2}(?!\d)|\d+(?:\.\d+)?|\.\.\.?|=>|->|==|!=|<=|>=|~=|\+=|-=|[{}()[\]:,;.$=<>+\-*/?|]/y;

/** All tokens including comments; whitespace is folded into `newlines`. */
export function lex(source: string, sourceName = '<input>'): Token[] {
  const tokens: Token[] = [];
  let offset = 0;
  let line = 1;
  let column = 1;
  let newlines = 0;
  while (offset < source.length) {
    lexical.lastIndex = offset;
    const match = lexical.exec(source);
    if (!match) throw new PulseSyntaxError(`unexpected character ${JSON.stringify(source[offset])}`, { line, column }, sourceName);
    const text = match[0];
    const startLine = line;
    const startColumn = column;
    offset += text.length;
    const lines = text.split(/\r\n|\r|\n/);
    line += lines.length - 1;
    column = lines.length > 1 ? lines[lines.length - 1].length + 1 : column + text.length;
    if (/^\s/.test(text)) {
      newlines += lines.length - 1;
      continue;
    }
    const kind: Token['kind'] = text.startsWith('//') ? 'comment'
      : text.startsWith('"') ? 'string'
      : /^\d/.test(text) ? 'number'
      : /^[A-Za-z_]/.test(text) ? 'name'
      : 'punct';
    tokens.push({ kind, text, line: startLine, column: startColumn, newlines });
    newlines = 0;
  }
  return tokens;
}

/** Is this minus a sign (`-90`) and not a subtraction? It is when nothing before it could be subtracted from. */
export const isSign = (minus: Token | undefined, before: Token | undefined): boolean =>
  minus?.kind === 'punct' && minus.text === '-' && (!before
    || (before.kind === 'punct' && ![')', ']'].includes(before.text))
    || (before.kind === 'name' && ['then', 'else', 'in', 'and', 'or', 'not', 'over', 'to', 'where', 'by'].includes(before.text)));
