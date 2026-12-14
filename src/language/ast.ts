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
  | { k: 'map'; name: string; source: Expr; where?: Expr; body: Expr }
  | { k: 'let'; name: string; value: Expr; body: Expr }
  | { k: 'if'; cond: Expr; then: Expr; else: Expr }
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
  /** `id Order`: which order, without what is in it. */
  | { t: 'id'; of: string }
  | { t: 'symbol' };

export type Step = (
  | { s: 'move'; target: Expr; to: Expr; along?: Expr; over: Expr }
  | { s: 'wait'; over: Expr }
  | { s: 'assign'; target: Expr; value: Expr }
  | { s: 'forall'; name: string; source: Expr; where?: Expr; body: Step[] }
  | { s: 'send'; module: string; message: string; args: { name: string; value: Expr }[] }
  /** `emit Signal(field: value, …)`: a device or node tells every module wired to it. */
  | { s: 'emit'; message: string; args: { name: string; value: Expr }[] }
  | { s: 'command'; device: Expr; action: string; args: Expr[] }
  /** `create Kind Name [in location] { field: value; … }`: a decision brings a new entity into being. */
  | { s: 'create'; kind: string; /** Omitted: the run names it Kind1, Kind2, … */ name?: string; in?: Expr; fields: { name: string; value: Expr }[] }
) & { at: SourceLocation; src: string };

export type Trigger =
  /** `at t [every p]`: once at t, or at t, t + p, … up to the horizon (a periodic feed or job). */
  | { t: 'at'; time: Expr; every?: Expr }
  | { t: 'on'; message: string; fields: { name: string; pattern: Expr }[]; when?: Expr }
  | { t: 'when'; cond: Expr };

export interface Rule {
  module?: string;
  /** The module decision this step plays (`Module.decision: …`). */
  decision?: string;
  label?: string;
  trigger: Trigger;
  delay?: Expr;
  body: Step[];
  src: string;
  at: SourceLocation;
}

/** `key` marks the field that identifies a record type's values (a spec's article number). */
/**
 * `mirrors e`: the field is a module's copy of a world value. For a map field, each entry's value
 * copies `e` with `key` bound to the entry's key (`state at: map Part to Location mirrors key.location`).
 */
/** `init`: where a `state` field starts. Without `state`, `name: T = e` is calculated: always e, written by nobody. */
export interface FieldDecl { name: string; type: TypeRef; state: boolean; /** `status: lifecycle;`: its states and moves are in the lifecycle of the entity. */ lifecycle?: boolean; key?: boolean; init?: Expr; mirrors?: Expr; /** `from Message, …`: the field keeps the value of its type that these messages carry (a list collects). */ from?: string[]; at: SourceLocation }
/** A node a device brings with it (a belt's entry and end, the chariot deck); its point follows the device. */
export interface DeviceNodeDecl { name: string; at?: Expr; along?: Expr }
export interface ActionDecl { name: string; params: { name: string; type: TypeRef }[]; body: Step[] }
export interface Fact { kind: string; field?: string; area?: string; src: string }
export interface CommandRight { kind: string; action: string; area?: string }

export type KindTag = 'node' | 'device' | 'entity';

/** What moves a status: a module decision, a message, or a fact becoming true. */
export type TransitionCause =
  | { by: { module: string; decision: string } }
  | { on: string }
  | { when: Expr };

export interface Transition { from: string; to: string; cause: TransitionCause; guard?: Expr; src: string; at: SourceLocation }

export type Decl = ({ name: string; doc: string; at: SourceLocation }) & (
  | { d: 'type'; fields?: FieldDecl[]; alias?: TypeRef }
  | { d: 'enum'; values: string[] }
  | { d: KindTag; located?: boolean; carries?: string[] | 'many'; carryAt?: Expr; holds?: string[] | 'many'; fields: FieldDecl[]; nodes: DeviceNodeDecl[]; actions: ActionDecl[]; rules: Rule[] }
  /** Who may hold which data (the older form; modules can also name it directly in `writes` and `reads`). */
  | { d: 'knowledge'; owner: string; facts: Fact[] }
  /** What there is to understand about a part of the domain: its types, states, messages and rules. */
  | { d: 'domain'; body: Decl[] }
  | { d: 'module'; knows: string[]; decides: string[]; writes: string[]; reads: string[]; receives: string[]; receiveAreas: Record<string, string>; sends: string[]; commands: CommandRight[] }
  /** `lifecycle Order { Placed -> Accepted on Message; … }`: what the `status` of an entity goes through. */
  | { d: 'lifecycle'; transitions: Transition[] }
  /** A message between modules, or a signal (`signal`): sent by the world, from a device or node. */
  | { d: 'message'; signal: boolean; fields: FieldDecl[] }
  | { d: 'constraint'; kind: string; formula: Expr }
);

export interface SystemFile { name: string; decls: Decl[] }

export interface Instance {
  kind: string;
  /** Declared inside the layout's `map` (node instances are, everything else is not). */
  inMap?: boolean;
  name: string;
  at?: Expr;
  in?: Expr;
  fields: { name: string; value: Expr }[];
  loc: SourceLocation;
}

/** `a, b -> c, d by device;` in a layout `map`: device moves things from each `from` to each `to`. */
export interface Edge { from: Expr[]; to: Expr[]; by: Expr; src: string; at: SourceLocation }

export interface LayoutFile {
  name: string;
  instances: Instance[];
  areas: { name: string; members: Expr[] }[];
  /** The logical map: node instances (in `instances`, marked `inMap`), groups, and edges (declared moves of devices). */
  edges: Edge[];
  /** `node rack1: R1S1, R1S2 [outline path];` — one map node standing for several nodes; the outline is drawing only. */
  groups: { name: string; members: Expr[]; outline?: Expr; src: string }[];
  /** Where the player draws modules and people: percent across and down. Says nothing about the system. */
  places: { name: string; at: [number, number] }[];
}

export interface Arrival { parts: string[]; place: Expr; from: Expr; every: Expr; seed: number }

/** One line of a story: a message (or, to a device, one of its actions) with its values, time passing, or something new coming into being. */
export type StoryLine =
  | { l: 'message'; from: string; message: string; values: Expr[]; to: string[]; src: string; at: SourceLocation }
  | { l: 'wait'; over: Expr }
  | { l: 'new'; instance: Instance };

/** `story Name at t [every p] { … }`: messages in order, on the story's own clock, again after each p. Stories run side by side. */
export interface Story { name: string; doc: string; start: Expr; every?: Expr; lines: StoryLine[] }

export interface Scenario {
  name: string;
  extends?: string;
  doc: string;
  until?: Expr;
  instances: Instance[];
  arrivals: Arrival[];
  rules: Rule[];
  stories: Story[];
  without: string[];
}

/** `layout` is absent for a system with no floor (no geometry, no map). */
export interface ScenarioFile { system: string; layout?: string; scenarios: Scenario[] }
