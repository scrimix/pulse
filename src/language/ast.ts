// Syntax trees for .pulse model, layout and scenario files.

import type { Split } from './clock.ts';
import type { SourceLocation } from './lexer.ts';

export type Expr = (
  /** `time`: written as a time (`15min`), in seconds. `unit`: the model's own (`6 MWh`); checking the units makes `value` one in base units. */
  | { k: 'num'; value: number; time?: boolean; /** Written `12:45`: a moment, not a length of time. */ clock?: boolean; unit?: string }
  | { k: 'str'; value: string }
  | { k: 'name'; name: string }
  | { k: 'none' }
  | { k: 'bool'; value: boolean }
  | { k: 'member'; target: Expr; field: string }
  | { k: 'index'; target: Expr; index: Expr }
  /** `power[0..15]`, `lastMinute[-60..]`: the places from one until another, without it; below zero counted from the end. */
  | { k: 'slice'; target: Expr; from?: Expr; to?: Expr }
  | { k: 'call'; fn: string; args: Expr[] }
  /** `Telemetry[minute: 14:40]`: in brackets, a key given by its name. */
  | { k: 'named'; name: string; value: Expr }
  /**
   * `Telemetry[North]`, `Telemetry[minute: 14:40]`, `Telemetry[North, 14:36..15:00]`: the things of a kind that have these
   * values of their key, a key's field at a time; `none` where any will do, a range for those in it.
   */
  | { k: 'lookup'; kind: string; keys: Expr[] }
  | { k: 'unary'; op: '-' | 'not'; e: Expr }
  | { k: 'binary'; op: BinaryOp; left: Expr; right: Expr }
  | { k: 'is'; e: Expr; type: string }
  /** `type`: `q: Quarter in evening` goes through the quarters of an interval. */
  | { k: 'quant'; q: 'forall' | 'exists'; name: string; type?: string; place?: string; source: Expr; where?: Expr; body: Expr }
  | { k: 'count'; name: string; type?: string; place?: string; source: Expr; where?: Expr }
  /** `key`: a Dict and not a list, `dict(q: Quarter in evening: 1 MW)`; the key is the name itself. */
  | { k: 'map'; name: string; type?: string; place?: string; source: Expr; where?: Expr; body: Expr; key?: Expr }
  | { k: 'let'; name: string; value: Expr; body: Expr }
  | { k: 'if'; cond: Expr; then: Expr; else: Expr }
  /** `l.status == Closed for 30d`: it has been so without a break for that long. */
  | { k: 'for'; e: Expr; over: Expr }
  /** `17:00..19:00`: an interval. Its end is not in it. `span`: of quantities (`1 MWh .. 6 MWh`), with both ends in it. */
  | { k: 'range'; from: Expr; to: Expr; span?: boolean }
  | { k: 'tuple'; items: Expr[] }
  | { k: 'list'; items: Expr[] }
  | { k: 'record'; fields: { name: string; value: Expr }[] }
  /** `{14:00: -1, 14:15: 2}`: a value for each key, `keys[n]` and `values[n]`. A record given where a `Dict` goes becomes one. */
  | { k: 'dict'; keys: Expr[]; values: Expr[] }
  /** `power[14:00]: -1;` in a `change` line: the dict in that field (`target`), with these entries. */
  | { k: 'put'; target: Expr; keys: Expr[]; values: Expr[] }
) & { src: string };

export type BinaryOp = '+' | '-' | '*' | '/' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '~=' | 'and' | 'or' | '=>' | 'in';

export type TypeRef =
  | { t: 'named'; name: string }
  | { t: 'optional'; of: TypeRef }
  | { t: 'list'; of: TypeRef }
  | { t: 'dict'; key: TypeRef; value: TypeRef }
  | { t: 'tuple'; items: TypeRef[] }
  /** `id Order`: which order, without what is in it. */
  | { t: 'id'; of: string }
  /** `Range<MWh>`: from one value to another, both in it (`limit.min`, `limit.max`). */
  | { t: 'range'; of: TypeRef }
  /** `EUR / MWh`: worked out from units. One unit on its own is `named`. */
  | { t: 'unit'; times: string[]; per: string[] }
  /** A bare word: a status, or a name that stands for nothing known. No field can be declared as one. */
  | { t: 'word' }
  /** What the checks cannot tell. No field can be declared as one. */
  | { t: 'unknown' };

export type Step = (
  | { s: 'move'; target: Expr; to: Expr; along?: Expr; over: Expr }
  | { s: 'wait'; over: Expr }
  | { s: 'assign'; target: Expr; value: Expr }
  /** `attach part to gripper;`: the object follows the element; only where the element is, else the gripper closes on nothing. */
  | { s: 'attach'; thing: Expr; element: Expr }
  /** `detach part into spot;`: the object lies where the element is, which should be in that node's area. */
  | { s: 'detach'; thing: Expr; into?: Expr }
  /** `until c { … }`: the steps are done every dt, together, until the condition holds; then the next step is done. */
  | { s: 'until'; cond: Expr; body: Step[]; /** `loop { … }`: it never ends by itself. */ loop?: boolean }
  /** `run(setpoint);`: the device does the steps of one of its actions; what it is given is worked out again each moment. */
  | { s: 'call'; action: string; args: Expr[] }
  | { s: 'forall'; name: string; source: Expr; where?: Expr; body: Step[] }
  /** `let x = e;`: a name for the steps after it. */
  | { s: 'let'; name: string; value: Expr }
  /** `if c then { … } else { … }`. */
  | { s: 'if'; cond: Expr; then: Step[]; else: Step[] }
  /** `Holding;`, `Picking(at);`: the device goes into that state, and what it was doing ends. */
  | { s: 'go'; state: string; args: Expr[] }
) & { at: SourceLocation; src: string };

/**
 * `in Picking(at: Spot) { … }`: a state a device can be in, the steps it does when it goes into it, and what it does
 * with a message told to it there (`on Place(at) => Placing(at);`). The first is where it starts.
 */
export interface DeviceState { name: string; params: { name: string; type: TypeRef }[]; body: Step[]; handlers: Handler[]; src: string; at: SourceLocation }

/** `key` marks the field that identifies a record type's values (a spec's article number). */
/**
 * `replica of e`: the field is a module's copy of a world value. For a map field, each entry's value
 * copies `e` with `key` bound to the entry's key (`state at: Dict<Part, Location> replica of key.location`).
 */
/** `init`: where a `state` field starts. Without `state`, `name: T = e` is calculated: always e, worked out by the owner over what its thing holds. */
export interface FieldDecl { name: string; type: TypeRef; state: boolean; /** `status: lifecycle;`: its states and moves are in the lifecycle of the entity. */ lifecycle?: boolean; /** The device's `mode`: the state it is in, from its `in` declarations. */ states?: boolean; key?: boolean; /** `element gripper;`: a point of a device, relative to its base; it moves, and objects are attached to it. */ element?: boolean; /** `element deck carries Package;`: what put down where it is lies on it. */ carries?: string[]; init?: Expr; replicaOf?: Expr; /** `charge: MWh in lowest..capacity`: where it must stay, both ends in it; the run checks it and never keeps it there. */ bounds?: Expr & { k: 'range' }; at: SourceLocation }
/** A node a device brings with it (a belt's entry and end, the chariot deck); its point follows the device. */
export interface DeviceNodeDecl { name: string; at?: Expr; along?: Expr }
/** `action run(target: MW) { … }`: steps with a name, that a state or an `on` does (`run(setpoint);`), or a story (`Olaf does takeAway(R2S1)`). */
export interface ActionDecl { name: string; params: { name: string; type: TypeRef }[]; body: Step[]; /** `fault pipeCracks { … }`: what goes wrong with the device, when the scenario says (`Arm1 does pipeCracks`); it changes what there is, and the device finds out with `on pipeCracks() => …`, or never does. */ fault?: boolean }
/** `on Place(at) => Placing(at);`: what a device does with a message told to it; its fields are bound by position. Outside a state it holds in every state that has none for that message. */
export interface Handler { message: string; params: string[]; body: Step[]; src: string; at: SourceLocation }
/** Data a module writes or reads: a kind of thing, or one field of it. */
export interface Fact { kind: string; field?: string; src: string }

/** `world`: what happens outside the design and is decided by nobody in it (the sun, wear); one of each, named as declared. */
export type KindTag = 'node' | 'device' | 'entity' | 'world';

/** `From -> To on Message;`: the message moves the status. */
export interface Transition { from: string; to: string; on: string; src: string; at: SourceLocation }

export type Decl = ({ name: string; doc: string; at: SourceLocation }) & (
  /** `type Quarter = Interval every 15min;`: its intervals follow each other, one after the other (`split`). */
  | { d: 'type'; fields?: FieldDecl[]; alias?: TypeRef; split?: Split }
  | { d: 'enum'; values: string[] }
  /** `unit kW;`, or made of others: `unit kWh = kW * h;`, `unit MW = 1000 kW;` (`count` of them). */
  | { d: 'unit'; of?: TypeRef; count: number }
  | { d: KindTag; located?: boolean; /** `object`: physical and the world's; its place is a point or a carrier, and its node is worked out from the layout. */ object?: boolean; carries?: string[] | 'many'; carryAt?: Expr; holds?: string[] | 'many'; /** `entity Command[battery: id Battery, slot: Number]`: the fields that say which one it is. */ per?: string[]; /** `object Package = Part | Shield | Stack;`: one of these object kinds, and nothing else. */ union?: string[]; /** `entity Orders[run: Time] = List<Order>;`: it is a list, kept in its field `list`. */ list?: boolean; /** A device's `knows: Storing, Arms;`, checked like a module's. */ knows?: string[]; fields: FieldDecl[]; nodes: DeviceNodeDecl[]; actions: ActionDecl[]; handlers: Handler[]; states: DeviceState[] }
  /** What there is to understand about a part of the domain: its types, states, messages and rules. */
  | { d: 'domain'; /** The other parts it rests on: it may use nothing else. */ knows: string[]; body: Decl[]; /** A module's own things (`module Warehouse { entity Plan { … } }`): known by that module only. */ of?: string }
  /** `per`: `module Monitor[site: id Site]` is one for each site, `Monitor[North]`. */
  | { d: 'module'; knows: string[]; writes: string[]; reads: string[]; receives: string[]; sends: string[]; per?: FieldDecl; /** Its own entities, types and lifecycles. */ own?: Decl[] }
  /** `lifecycle Order { Placed -> Accepted on Message; … }`: what the `status` of an entity goes through. */
  | { d: 'lifecycle'; transitions: Transition[] }
  | { d: 'message'; fields: FieldDecl[] }
  | { d: 'constraint'; kind: string; formula: Expr }
  /** A known problem of the design: what `by` reads of somebody else's (`reads`) is silenced, and reported as silenced. Its comment says what is wrong. */
  | { d: 'issue'; by: string[]; reads: string[] }
);

export interface SystemFile { name: string; decls: Decl[] }

export interface Instance {
  kind: string;
  /** Declared inside the layout's `map` (node instances are, everything else is not). */
  inMap?: boolean;
  /** Its own, or `StoredPart[Right01]` for a kind with a key. */
  name: string;
  /** What is in the brackets. */
  keys?: Expr[];
  /** `Payment DanPayment by Payments`: who makes it, in a story. */
  by?: string;
  /** `from AddProduct`: the messages that caused it. Without, it is the maker's own decision. `{ price; }` is read as `price: AddProduct.price`. */
  from?: string[];
  at?: Expr;
  /** `size (40, 30)`: a map node's area, around its point. */
  size?: Expr;
  in?: Expr;
  /** The messages that its key, or that of what it is made from, comes from. */
  keyFrom?: string[];
  fields: { name: string; value: Expr }[];
  /** `new Orders[13:02] by Agent = [ … ];`: the value of its `list` is given with `=`. */
  listed?: boolean;
  loc: SourceLocation;
}

/** What a story says happens to a thing that is there. `by`, `from` and `fields` are as for a new one. */
export interface Change { name: string; by: string; from?: string[]; keyFrom?: string[]; fields: { name: string; value: Expr }[]; listed?: boolean; loc: SourceLocation; /** `change Weather { … }`: a world changes by itself, and nobody is named. */ byItself?: boolean }

/** `a, b -> c, d by device;` in a layout `map`: device moves things from each `from` to each `to`. */
export interface Edge { from: Expr[]; to: Expr[]; by: Expr; src: string; at: SourceLocation }

export interface LayoutFile {
  name: string;
  instances: Instance[];
  /** The logical map: node instances (in `instances`, marked `inMap`), groups, and edges (declared moves of devices). */
  edges: Edge[];
  /** `node rack1: R1S1, R1S2 [outline path];` — one map node standing for several nodes; the outline is drawing only. */
  groups: { name: string; members: Expr[]; outline?: Expr; src: string }[];
  /** Where the player draws modules and people: percent across and down. Says nothing about the system. */
  places: { name: string; at: [number, number] }[];
}

/**
 * One line of a story: a message (or, to a device, one of its actions) with its values, time passing,
 * something new coming into being, or something changing. `Olaf does takeAway(R2S1)` is an action a device or person does unasked.
 */
export type StoryLine =
  | {
      l: 'message'; from: string; message: string;
      /** In the order of the message's fields, once the model is built; `none` where a named value skipped a field. */
      values: Expr[];
      /** As written: `product: Lamp` has a name. Positional values come first. */
      given: { name?: string; value: Expr }[];
      to: string[]; src: string; at: SourceLocation;
      /** `Olaf does takeAway(R2S1)`: one of its own actions, done unasked. */
      does?: true;
    }
  | { l: 'wait'; over: Expr }
  /** `Arm1 does Picking`: the device is in that state, and the story waits until it is no longer. */
  | { l: 'does'; device: string; state: string; src: string; at: SourceLocation }
  /** `new or change Command[q] by Service { … }`: makes the thing if it is not there, and changes it if it is. */
  | { l: 'new'; instance: Instance; orChange?: true }
  /** `change Lamp by Catalog from ChangeProduct;`: the same thing, with other values. */
  | { l: 'change'; change: Change };

/**
 * `story Name at t [every p [until u]] { … }`: messages in order, on the story's own clock, again after each p, the last time at u.
 * `story Name after A, B { … }`: once those stories are over. Stories run side by side.
 * `story Name for x in [a, b] at …`: a story for each, `Name[a]` and `Name[b]`; `of` is the name they share.
 * The parser unrolls `for`, here and between the lines of a story, and puts the lines of a scene where it is played (`at.scene`).
 */
export interface Story { name: string; of?: string; doc: string; start?: Expr; after: string[]; every?: Expr; until?: Expr; lines: StoryLine[]; at: SourceLocation; /** Told in another file than the scenario that is played. */ file?: string }

/** `start { change Bess { charge: 1.5; } }`: what is different from the start on, for something that is declared elsewhere. `in`: its place. */
export interface StartChange { name: string; in?: Expr; fields: { name: string; value: Expr }[]; listed?: boolean; loc: SourceLocation; /** As for a story. */ file?: string }

export interface Scenario {
  name: string;
  extends?: string;
  /** The file it is imported from, seen from this one. */
  from?: string;
  doc: string;
  /** `run from 14:30 until 15:15;`: the first moment of the run. */
  begins?: Expr;
  until?: Expr;
  instances: Instance[];
  start?: StartChange[];
  stories: Story[];
}

/** `imports`: the other files it takes scenes and scenarios from, seen from this one. */
export interface ScenarioFile { system: string; imports: string[]; scenarios: Scenario[] }

/** The steps inside a step: an `if`'s branches, a loop's or an `until`'s body. */
export const innerSteps = (step: Step): Step[] => (step.s === 'if' ? [...step.then, ...step.else] : step.s === 'forall' || step.s === 'until' ? step.body : []);
