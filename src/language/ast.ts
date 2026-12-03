// Syntax trees for .pulse model, layout and scenario files.

import type { SourceLocation } from './lexer.ts';

export type Expr = (
  | { k: 'num'; value: number }
  | { k: 'str'; value: string }
  | { k: 'name'; name: string }
  | { k: 'var'; name: string }
  | { k: 'none' }
  | { k: 'bool'; value: boolean }
  | { k: 'member'; target: Expr; field: string }
  | { k: 'index'; target: Expr; index: Expr }
  | { k: 'call'; fn: string; args: Expr[] }
  | { k: 'unary'; op: '-' | 'not'; e: Expr }
  | { k: 'binary'; op: BinaryOp; left: Expr; right: Expr }
  | { k: 'is'; e: Expr; type: string }
  | { k: 'prefix'; left: Expr; right: Expr }
  | { k: 'quant'; q: 'forall' | 'exists'; name: string; source: Expr; where?: Expr; body: Expr }
  | { k: 'count'; name: string; source: Expr; where?: Expr }
  | { k: 'map'; name: string; source: Expr; body: Expr }
  | { k: 'let'; name: string; value: Expr; body: Expr }
  | { k: 'at'; e: Expr; when: Expr }
  | { k: 'firstTime'; e: Expr }
  | { k: 'tuple'; items: Expr[] }
  | { k: 'list'; items: Expr[] }
  | { k: 'record'; fields: { name: string; value: Expr }[] }
) & { src: string };

export type BinaryOp = '+' | '-' | '*' | '/' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '~=' | 'and' | 'or' | '=>' | 'in';

export type TypeRef =
  | { t: 'named'; name: string }
  | { t: 'optional'; of: TypeRef }
  | { t: 'list'; of: TypeRef }
  | { t: 'map'; key: TypeRef; value: TypeRef }
  | { t: 'tuple'; items: TypeRef[] }
  | { t: 'symbol' };

export type Step = (
  | { s: 'move'; target: Expr; to: Expr; along?: Expr; over: Expr }
  | { s: 'wait'; over: Expr }
  | { s: 'assign'; target: Expr; value: Expr }
  | { s: 'forall'; name: string; source: Expr; where?: Expr; body: Step[] }
  | { s: 'send'; module: string; message: string; args: { name: string; value: Expr }[] }
  | { s: 'command'; device: Expr; action: string; args: Expr[] }
) & { at: SourceLocation; src: string };

export type Trigger =
  | { t: 'at'; time: Expr }
  | { t: 'on'; message: string; fields: { name: string; pattern: Expr }[] }
  | { t: 'when'; cond: Expr };

export interface Rule {
  module?: string;
  label?: string;
  trigger: Trigger;
  delay?: Expr;
  body: Step[];
  src: string;
  at: SourceLocation;
}

export interface FieldDecl { name: string; type: TypeRef; state: boolean; init?: Expr; at: SourceLocation }
export interface PlaceDecl { name: string; at?: Expr; along?: Expr }
export interface ActionDecl { name: string; params: { name: string; type: TypeRef }[]; body: Step[] }
export interface Fact { kind: string; field?: string; area?: string; src: string }
export interface CommandRight { kind: string; action: string; area?: string }

export type KindTag = 'material' | 'place' | 'device' | 'entity';

export type Decl = ({ name: string; doc: string; at: SourceLocation }) & (
  | { d: 'type'; fields?: FieldDecl[]; alias?: TypeRef }
  | { d: 'enum'; values: string[] }
  | { d: KindTag; holds?: string[] | 'many'; fields: FieldDecl[]; places: PlaceDecl[]; actions: ActionDecl[]; rules: Rule[] }
  | { d: 'knowledge'; owner: string; facts: Fact[] }
  | { d: 'module'; owns: string[]; needs: string[]; receives: string[]; sends: string[]; commands: CommandRight[] }
  | { d: 'message'; fields: FieldDecl[] }
  | { d: 'constraint'; kind: string; formula: Expr }
);

export interface SystemFile { name: string; decls: Decl[] }

export interface Instance {
  kind: string;
  name: string;
  at?: Expr;
  in?: Expr;
  fields: { name: string; value: Expr }[];
  loc: SourceLocation;
}

export interface LayoutFile {
  name: string;
  instances: Instance[];
  areas: { name: string; members: Expr[] }[];
}

export interface Arrival { parts: string[]; place: Expr; from: Expr; every: Expr; seed: number }

export interface Scenario {
  name: string;
  extends?: string;
  doc: string;
  until?: Expr;
  instances: Instance[];
  arrivals: Arrival[];
  rules: Rule[];
  without: string[];
}

export interface ScenarioFile { system: string; layout: string; scenarios: Scenario[] }
