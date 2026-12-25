// Pulse runtime: executes a model's world (device actions and physics) and a scenario's example
// decisions on one virtual clock. Constraints and module knowledge are checked, never enforced.

import { isModule, keyOfParty, moduleOf } from './parties.ts';
import { around, clockOf, clockText } from '../language/clock.ts';
import type { SourceLocation } from '../language/lexer.ts';
import { keyed, keysIn, keyText } from '../language/keys.ts';
import { plainType } from './keys.ts';
import type { Change, FieldDecl, Expr, TypeRef, Step, Story, StoryLine } from '../language/ast.ts';
import {
  behind, fieldType, instanceKind, isAbout, isCalculated, isLocated, isSubtype, isWaitedFor, issueFor, takes, itemFor, keySource, moduleItems, partyOf, refersTo, type Model,
  splitNamed, writtenAt,
} from './model.ts';
import {
  Amount, baseOf, type Copy, deepEqual, dictOf, distance, inside, isAmount, isCopy, isDict, isInterval, isKind, isSpan, isMotion, isObject, isPoint, isRef, motionAt, motionValue, ref,
  sameThing, show, tolerance, unlike, type Moment, type Point, type Value,
} from './values.ts';
import { Amounts, type Known, known, knownField, showAs, showField } from './units.ts';

export interface Entity { id: string; kind: string; fields: Record<string, Value> }
export type State = Map<string, Entity>;
export interface View { index: number; time: number; state: State }

/** `module`: the module whose step wrote it (an assignment or a created entity's given field); none for device actions, physics, defaults and the world. */
export interface Write { entity: string; field: string; before: Value; after: Value; module?: string }

export interface TraceEvent {
  index: number;
  time: number;
  /** `new`: a thing that a story brings into being; a step of its own, before the message that names it. `change`: a thing that is there gets other values, because of a message or a story line. */
  kind: 'start' | 'new' | 'change' | 'message' | 'action' | 'physics' | 'transition' | 'end';
  label: string;
  module?: string;
  device?: string;
  cause?: number;
  writes: Write[];
  message?: number;
  /** Everyone a story's message goes to. */
  to?: string[];
  /** Where the scenario file says it, or another `file`: one that scenario starts from, or that a scene is in. */
  line?: number;
  file?: string;
  /** The `play` lines that brought it here, the story's own first: the line itself is in the scene. */
  played?: { scene: string; line: number; file?: string }[];
  /** Data a module read, by item (an item of the module's, or, outside its knowledge, the item that holds the fact). */
  reads?: EventRead[];
  /** The new thing, and how each value it was given was worked out: `DanOrder.total = 80 EUR`. */
  born?: { name: string; kind: string; from?: string[]; fields: { name: string; text: string }[] };
  /** The thing that changed, what each value is now, and what it was. */
  changed?: { name: string; kind: string; from?: string[]; fields: { name: string; text: string; was: string }[] };
}

/** `module`: who read it. `issue`: the known issue that silenced it, when it is somebody else's. */
export interface EventRead { item?: string; fact: string; outside: boolean; module: string; issue?: string }

/** A read of somebody else's that a known issue silenced: who read whose `fact` (`Bid.amount`), on which line. */
export interface Silenced { issue: string; module: string; fact: string; whose: string; rule: string; time: number; event: number }

export interface MessageRecord {
  id: number;
  from: string;
  to: string;
  type: string;
  payload: Record<string, Value>;
  sent: number;
  time: number;
}

export interface ActionRecord {
  id: number;
  kind: string;
  action: string;
  device: string;
  args: Record<string, Value>;
  module?: string;
  start: Moment;
  end?: Moment;
}

export interface Violation {
  constraint: string;
  kind: string;
  key: string;
  start: Moment;
  end?: Moment;
  detail: string;
}

/** Which things a value names: a copy is compared as the thing it is a copy of. */
const which = (v: Value): Value => (Array.isArray(v) ? v.map(which) : isCopy(v) ? ref(v.ref) : v);
const holdsCopy = (v: Value | undefined): boolean => isCopy(v) || (Array.isArray(v) && v.some(holdsCopy)) || (isDict(v) && Object.values(v).some(holdsCopy));

export interface KnowledgeViolation {
  module: string;
  /** `reads`: reads somebody else's thing, live or in a copy it was not sent. `changes`: changes what somebody else made. Without: the story does not add up (names what nobody told it, says what the record does not). */
  kind?: 'reads' | 'changes';
  rule: string;
  time: number;
  event: number;
  problems: string[];
}

/** A message moving a status. Checked, never enforced: a message in the wrong state still moves it (`problems`). */
export interface TransitionRecord {
  lifecycle: string;
  entity: string;
  from: Value;
  to: Value;
  module?: string;
  rule?: string;
  time: number;
  event: number;
  problems: string[];
}

/**
 * A module's copy (a `replica of` field, or one entry of it) disagreeing with the world, from `start`
 * until they agree again. A copy of none claims nothing. A thing in motion is not where the copy says
 * it is: how a module keeps its copy (optimistically on command, or on confirmation) decides how much
 * drift it has.
 */
export interface Drift { entity: string; field: string; key?: string; believed: Value; actual: Value; start: Moment; end?: Moment; read?: boolean }

/**
 * A story that still waits at the end of the run for something a device never said. `held`: the stories that
 * were to start after it.
 */
/** `now`: a device the line waits for, what it is doing instead (`Battery1 is Empty since 19:24:05: charge <= lowest (…)`). */
export interface Stuck { story: string; line: string; since: number; event: number; held: string[]; now?: string }

/** A module that used a copy while it disagreed with the world. */
export interface DriftDecision { module: string; rule: string; time: number; event: number; drifts: string[] }

/**
 * A copy that is out of date, used: a working thing (one that is changed after it is made) is sent, copied or
 * given to something new while a copy it holds says other values than its original does now. Copies in records
 * (things never changed after they are made) say how things were then, on purpose, and are not looked at.
 */
export interface StaleCopy {
  /** Who uses it: the sender, or who makes or changes something. */
  who: string;
  /** The story line. */
  rule: string;
  /** `CaraCart.items`: where the copy is held, then the original and what differs. */
  copies: { holder: string; thing: string; field: string; copied: string; now: string; at: number; /** The event it was copied in, and the one that changed the original since. */ copiedIn?: number; changedIn?: number }[];
  time: number;
  event: number;
}

/** A declared edge of the logical map: `device` can move things from `from` to `to`. */
export interface MapEdge { from: string; to: string; device: string }

/**
 * A located thing arriving at a map node from another node (`from` is the node it last stood at;
 * things on a carrier are at the carrier's node). `device` made the move; none for a write by a
 * module or the world. Devices carrying a thing (an arm's grip) and transits are not nodes: they are passed through.
 */
export interface Hop { thing: string; from: string; to: string; device: string | null; time: number; event: number }

export interface Usage {
  /** module → knowledge item → facts used (`Part.location = upperOut.end`). */
  used: Map<string, Map<string, Set<string>>>;
}

export interface Run {
  model: Model;
  /** `run from`: the first moment, 0 unless the scenario says another. */
  begins: number;
  until: number;
  views: View[];
  events: TraceEvent[];
  messages: MessageRecord[];
  actions: ActionRecord[];
  violations: Violation[];
  knowledgeViolations: KnowledgeViolation[];
  /** Reads of somebody else's that a known issue silenced, the first of each line, reader and fact. */
  silenced: Silenced[];
  transitions: TransitionRecord[];
  drifts: Drift[];
  driftDecisions: DriftDecision[];
  staleCopies: StaleCopy[];
  stuck: Stuck[];
  /** The run stopped here: a formula mixed what the units keep apart (an error in the model, that the checks missed). */
  stopped?: { time: number; message: string };
  edges: MapEdge[];
  /** Map nodes that stand for several nodes → those nodes. */
  nodeMembers: Map<string, string[]>;
  /** Drawing outlines of grouped nodes (layout geometry; nothing in a run reads them). */
  nodeOutlines: Map<string, Point[]>;
  /** The area each node names, around its point (`size` in the map). */
  nodeAreas: Map<string, NodeArea>;
  hops: Hop[];
  usage: Usage;
  /** Nodes devices bring with them: `upperFeed.end` → its device and declaration. */
  deviceNodes: Map<string, { device: string; name: string }>;
  /** A device's elements (`Arm1.gripper`): points relative to its base; its field holds the offset. */
  elements: Map<string, { device: string; name: string }>;
}

/** A fact a decision read; `key` when it read one entry of a map (`stock.at[Left01]`). */
interface Read { entity: string; kind: string; field: string; value: Value; key?: string; /** Of a copy the party holds or was sent: its own. */ copy?: true }

/** A story being told: where it is, and what it heard before it got there. */
interface Telling {
  story: Story;
  /** The line it is at. */
  next: number;
  /** The lines a device said before the story got there, and when. */
  heard: Map<number, number>;
  /** What its messages carried, the last of each: `AddProduct|Catalog`. A new thing can be made from it. */
  said: Map<string, Record<string, Value>>;
  /** Since when it waits at that line. */
  waiting?: { since: number; event: number };
  over: boolean;
}

type MessageLine = Extract<StoryLine, { l: 'message' }>;
type NewLine = Extract<StoryLine, { l: 'new' }>;
type ChangeLine = Extract<StoryLine, { l: 'change' }>;
/** Where the scenario files say it. */
function playedAt(story: Story, at: SourceLocation): Pick<TraceEvent, 'line' | 'file' | 'played'> {
  const played: NonNullable<TraceEvent['played']> = [];
  for (let scene = at.scene; scene; scene = scene.at.scene) played.unshift({ scene: scene.name, ...writtenAt(story, scene.at) });
  return { ...writtenAt(story, at), ...(played.length && { played }) };
}

type EventMeta = Omit<TraceEvent, 'index' | 'time' | 'writes'>;

/** What a module does or says, and what it read for it. */
interface Ctx { module: string; reads: Read[]; /** What a formula reads of its own thing, where somebody asks for it. */ own?: Read[]; /** What a lookup over a range found missing. */ gaps?: string[] }

interface Env {
  view: View;
  /** State just before the view's event, at the same time (left limit). */
  prev: State;
  vars: Map<string, Value>;
  /** What the `let` names stand for, to work them out again at an earlier moment. */
  lets?: Map<string, { value: Expr; env: Env }>;
  self?: string;
  /** A value in a scenario: its thing's own fields are `self.items`, and a bare name is never one of them. */
  told?: boolean;
  /** Working out a formula over a copy: its fields are the copy's. */
  copy?: Copy;
  /** Working out a calculated field of a record (`cost: EUR = price * power` in a type): the names are its fields. */
  record?: { of: string; value: Record<string, Value> };
  ctx?: Ctx;
  /** Why the steps that follow are done: the condition of the `if` they are in, as it was. */
  why?: string;
  /** After an `until`: what held there is why the device goes on. */
  held?: boolean;
  /** The message a device was told, and the module that told it: who started what it does. */
  message?: string;
  by?: string;
  /** Looking at a moment between two steps: what is calculated from what changes at a rate is worked out for it. */
  probe?: boolean;
  /** Working out a mode in small steps: everything calculated is worked out again from what it reads. */
  fresh?: boolean;
}

/** What a formula read: `timed`, it reads time; `flowing`, something that changes at a rate between steps; `curved`, not in a straight line. */
interface Reading { reads: Set<string>; timed: boolean; flowing?: boolean; curved?: boolean }

const roundTime = (t: number) => Math.round(t * 1e6) / 1e6;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate(model: Model): Run {
  return new Runtime(model).run();
}

class EvalError extends Error {}
/** A formula that mixes what the units keep apart, and that the checks let through: the run stops, never shows a wrong number. */
export class UnitError extends Error {}

/** `-2 MW`, `Lamp`, `14:30`, `[Lamp, Chair]`, `{14:00: 1}`: the line says it already. Anything else is worked out. */
const isWritten = (e: Expr): boolean => ['num', 'str', 'name', 'none', 'bool'].includes(e.k) || keyText(e) !== undefined
  || (e.k === 'unary' && e.op === '-' && isWritten(e.e) && e.e.k === 'num')
  || (e.k === 'list' || e.k === 'tuple' ? e.items.every(isWritten) : e.k === 'dict' ? e.values.every(isWritten) : e.k === 'record' ? e.fields.every((f) => isWritten(f.value)) : e.k === 'range' && isWritten(e.from) && isWritten(e.to));

class Runtime {
  private readonly model: Model;
  private state: State = new Map();
  private readonly views: View[] = [];
  private readonly events: TraceEvent[] = [];
  private readonly messages: MessageRecord[] = [];
  private readonly actions: ActionRecord[] = [];
  private readonly violations: Violation[] = [];
  private readonly open = new Map<string, Violation>();
  private readonly knowledgeViolations: KnowledgeViolation[] = [];
  private readonly silenced: Silenced[] = [];
  /** Only part of what happens at this moment has happened: the message is still to come. */
  private halfway = false;
  /** What the message that is being told changes: steps of their own, right after it. */
  private following: { meta: EventMeta; run: () => void | boolean }[] = [];
  /** The messages that a thing is being made from, by name. */
  private hearing = new Map<string, Value>();
  /** Whose line is being worked out: it uses the copies it was sent before (`kept`). */
  private speaker: string | undefined;
  /** The last copy of each thing a party was sent, in any story: what it knows of it. */
  private readonly kept = new Map<string, Map<string, Copy>>();
  /** Copies that the line passes on, or is made `from`: they may be old. */
  private keptUsed: Copy[] = [];
  /** A value of a line is being worked out: what it reads of a copy is used. */
  private using = false;
  /** Copies the line came to that have to be current, and what holds each. Those in a record keep how things were. */
  private followed = new Map<Copy, string>();
  /** What the line read of them: a field, or one entry of a Dict. The rest may be old. */
  private partsUsed: { copy: Copy; field: string; key?: string }[] = [];
  /** What the value being worked out needed and was none (`sides[buy]`): none is not 0. */
  private nothing: string[] = [];
  /** Why a value of a line came out as none. */
  private readonly whyNone = new WeakMap<Expr, string>();
  /** The same for values that came out, or may be none: nothing else says it. */
  private unsaid: string[] = [];
  private readonly copiedIn = new WeakMap<Copy, number>();
  /** Things of somebody else that the line copies, though its speaker was never sent them. */
  private notSent = new Set<string>();
  /** The state that constraints were last judged in. */
  private judged?: State;
  private readonly transitions: TransitionRecord[] = [];
  /** Who made each thing in a story: its owner, the only one who changes it. */
  private readonly makers = new Map<string, string>();
  private readonly drifts: Drift[] = [];
  private readonly openDrifts = new Map<string, Drift>();
  /** The world value an open drift's copy disagrees with right now. */
  private readonly driftNow = new Map<string, Value>();
  private readonly driftDecisions: DriftDecision[] = [];
  private readonly staleCopies: StaleCopy[] = [];
  /** Copies made by the line being told; the others were passed on. */
  private fresh = new WeakSet<object>();
  /** `Lamp.price@time`: stale copies already reported. */
  private readonly reported = new Set<string>();
  /** `party|thing.field`: what somebody read of somebody else's, reported once. */
  private readonly notOwn = new Set<string>();
  /** Fields with copies that a story changes after the thing is made (`Cart.items`): what is in them has to be current. */
  private readonly working: Set<string>;
  private readonly edges: MapEdge[] = [];
  private readonly edgeKeys = new Set<string>();
  private readonly nodes = new Set<string>();
  private readonly nodeMembers = new Map<string, string[]>();
  private readonly nodeOutlines = new Map<string, Point[]>();
  /** A node inside a grouped node → that node. */
  private readonly memberOf = new Map<string, string>();
  /** `Spot R2S4 at (120, 40) size (40, 30)`: the area a node names, around its point. A node without one names only its point. */
  private readonly nodeAreas = new Map<string, NodeArea>();
  /** Per located thing: its last location that resolved to a node. */
  private readonly lastAt = new Map<string, Value>();
  private readonly hops: Hop[] = [];
  private readonly usage: Usage = { used: new Map() };
  private readonly deviceNodes = new Map<string, { device: string; name: string }>();
  private readonly elements = new Map<string, { device: string; name: string }>();
  private readonly writeLog: { index: number; entity: string; field: string; after: Value }[] = [];
  private readonly queue: { time: number; seq: number; run: () => void | boolean; meta: EventMeta; /** A transition worked out from a rate: it does not end the time that it was worked out for. */ crossing?: boolean }[] = [];
  private readonly order = new Map<string, number>();
  private readonly tellings: Telling[] = [];
  /** Stories over, by name → when. */
  private readonly finished = new Map<string, number>();
  /** Stories: the entities each module or person has been told about or brought up first. */
  private readonly heard = new Map<string, Set<string>>();
  /** Entities some message has named. */
  private readonly named = new Set<string>();
  /** `party|entity.field` → the last value the party was told. */
  private readonly told = new Map<string, Value>();
  /** Since when a device with states is in the one it is in, and why it went there. */
  private readonly since = new Map<string, { time: number; why: string }>();
  /** When a device was last in a state: `Arm1|Picking`. */
  private readonly leftAt = new Map<string, number>();
  /** How often a device aborted: what it had started before does not go on. */
  private readonly aborted = new Map<string, number>();
  /** A device in an `until` (`until charge <= lowest { charge -= power * dt; }`): its steps, and what comes after it. */
  private readonly flowing = new Map<string, { step: Step & { s: 'until' }; env: Env; resume: () => void; seq: number }>();
  private flowSeq = 0;
  private seq = 0;
  /** The state each device went into last, what it said with it, and whether a story has heard it. */
  private readonly entered = new Map<string, { state: string; payload: Record<string, Value>; heard: boolean }>();
  /** Devices that were told something in the state they are in, or were told to go there: a module expects what they do there. */
  private readonly toldThere = new Set<string>();
  /** The story lines that wait until a device has done what it does unasked (`Olaf does takeAway(R2S1)`), by its action. */
  private readonly ends = new Map<number, () => void>();
  /** Devices whose `until` holds now, and goes on right after this step. */
  private readonly reaching = new Set<string>();
  /** What a calculated field or a constraint read when it was last worked out (`id.field`): whether it reads what changes in a mode. */
  private readonly worked = new Map<string, Reading>();
  /** When each `id.field` was last written, by the count of writes. */
  private readonly writtenAt = new Map<string, number>();
  private writeCount = 0;
  /** How many things there were when calculate() last gave each its fields. */
  private calculatedSize = -1;
  /** The state the calculated fields were last worked out for. */
  private calculatedAt?: { state: Map<string, Entity>; writes: number; time: number; size: number; views: number };
  /** What the formula being worked out reads. */
  private reading: Reading | undefined;
  /** For each state that changes at a rate (`id.field`): the rate its line was drawn with, and what that read. */
  /** What the modes were last worked out from, so that they are worked out again only when that changes. */
  private drawn?: { key: string; reads: Set<string>; at: number };
  /** Each new drawing of the modes makes the moments the last one found void. */
  private flowGen = 0;
  /** While an until's steps are tried: which way each `if` went, to find the moment one goes the other way. */
  private branches: boolean[] | undefined;
  private calcDecls?: Map<string, Map<string, FieldDecl>>;
  /** Moments worked out after the last step; a new step works them out again. */
  private predictGen = 0;
  private starting = false;
  private transits = 0;
  private now = 0;
  private current: TraceEvent | undefined;
  private until = 0;
  /** The first moment of the run (`run from`). */
  private begins = 0;

  private readonly amounts: Amounts;
  private knownFields = new Map<string, Known>();

  constructor(model: Model) {
    this.model = model;
    this.amounts = new Amounts(model, (message) => { throw new UnitError(message); });
    this.working = model.worked;
  }

  /** One event of the trace, if something happened. */
  private step(meta: EventMeta, run: () => void | boolean): boolean {
    const last = this.current;
    this.current = { ...meta, index: this.views.length, time: this.now, writes: [] };
    if (run() === false) {
      this.current = last;
      return false;
    }
    this.calculate();
    this.reached();
    this.flow();
    this.commit();
    return true;
  }

  /** The steps that come right after one, and what they bring, in order. */
  private follow(): void {
    while (this.following.length) {
      const { meta, run } = this.following.shift()!;
      this.step(meta, run);
    }
  }

  // ------------------------------------------------------------ setup

  run(): Run {
    this.until = this.model.scenario.until ? this.seconds(this.staticEval(this.model.scenario.until)) : 10;
    this.begins = this.model.scenario.begins ? this.seconds(this.staticEval(this.model.scenario.begins)) : 0;
    if (this.begins > this.until) throw new Error(`the run begins at ${clockText(this.begins)}, after it ends at ${clockText(this.until)}`);
    this.now = this.begins;
    this.buildState();
    this.current = { index: 0, time: this.begins, kind: 'start', label: 'initial state', writes: [] };
    // Before the start is set up, nobody works anything out.
    this.starting = true;
    // Its values can use calculated fields, which use other values: until nothing changes.
    for (let round = this.state.size + 10; round > 0; round--) {
      this.calculate();
      if (!this.fillStart(false)) break;
    }
    this.fillStart(true);
    this.calculate();
    // What is there from the start holds copies too, in the order it is declared.
    for (const instance of this.model.instances) for (const field of instance.fields) {
      const entity = this.state.get(instance.name)!;
      entity.fields[field.name] = this.copyOf(entity.fields[field.name] ?? null, fieldType(this.model, entity.kind, field.name));
      if (instance.fields.at(-1) === field) this.calculate();
    }
    this.starting = false;
    this.calculate();
    // A device with states does the steps of the first from the start.
    for (const entity of [...this.state.values()]) {
      const first = [...this.model.kinds.get(entity.kind)?.states.values() ?? []][0];
      if (!first?.body.length) continue;
      const ctx: Ctx = { module: entity.id, reads: [] };
      this.exec(first.body, 0, { ...this.live(new Map(), entity.id), ctx }, () => {});
      if (ctx.reads.length) this.checkKnowledge(`${entity.id}: in ${first.name}`, ctx, []);
    }
    this.calculate();
    this.reached();
    this.flow();
    this.current.writes = [];
    this.commit();
    this.follow();
    this.scheduleStories();
    this.settle();
    this.predict();
    let stopped: Run['stopped'];
    while (this.queue.length && this.queue[0].time <= this.until + 1e-9) {
      const next = this.queue.shift()!;
      this.now = next.time;
      try {
        // Nothing happened (a story only got to a line it waits at): no event is recorded.
        if (!this.step(next.meta, next.run)) { this.predict(); continue; }
        this.follow();
        // A new thing and the message it is written before are judged together, after the message and what it changes.
        if (!this.halfway) this.settle();
        this.halfway = false;
        this.predict();
      } catch (error) {
        if (!(error instanceof UnitError)) throw error;
        // What was so until then stays; the step it stopped in, and anything after it, is not played.
        stopped = { time: this.now, message: error.message };
        this.state = new Map(this.views.at(-1)!.state);
        this.until = this.now;
        break;
      }
    }
    // The horizon is an event: constraints are checked once more at `until`, so an obligation whose
    // deadline passed after the last event (a train that never arrives) is still judged.
    this.now = this.until;
    this.current = { index: this.views.length, time: this.until, kind: 'end', label: 'horizon', writes: [] };
    this.commit();
    this.checkConstraints();
    this.checkMirrors();
    return {
      model: this.model, begins: this.begins, until: this.until, views: this.views, events: this.events, messages: this.messages,
      actions: this.actions, violations: this.violations, knowledgeViolations: this.knowledgeViolations, silenced: this.silenced,
      transitions: this.transitions, drifts: this.drifts, driftDecisions: this.driftDecisions, staleCopies: this.staleCopies, stuck: this.stuck(), ...(stopped ? { stopped } : {}), edges: this.edges, nodeMembers: this.nodeMembers, nodeOutlines: this.nodeOutlines, nodeAreas: this.nodeAreas, hops: this.hops, usage: this.usage, deviceNodes: this.deviceNodes, elements: this.elements,
    };
  }

  /** The values and defaults of what is there from the start. Did one change? `strict`: one that cannot be worked out is an error, and not none for now. */
  private fillStart(strict: boolean): boolean {
    let changed = false;
    for (const instance of this.model.instances) {
      const defaults = this.model.kinds.get(instance.kind)!.fields.filter((field) => field.init && !isCalculated(field) && !instance.fields.some((f) => f.name === field.name));
      const values: [string, Expr][] = [...instance.fields.map((f): [string, Expr] => [f.name, f.value]), ...(instance.in ? [['location', instance.in] as [string, Expr]] : []), ...defaults.map((f): [string, Expr] => [f.name, f.init!])];
      for (const [field, expr] of values) {
        let value: Value = null;
        // An id says which one, also of one that is made later in a story (the code on a part's label).
        const later = expr.k === 'name' && this.model.created.has(expr.name) && fieldType(this.model, instance.kind, field)?.t === 'id';
        try {
          value = later ? ref((expr as { name: string }).name) : this.eval(expr, { view: { index: 0, time: 0, state: this.state }, prev: this.state, vars: new Map(), self: instance.name, told: !defaults.some((f) => f.init === expr) });
        } catch (error) {
          if (strict || !(error instanceof EvalError)) throw error;
        }
        const { fields, kind } = this.state.get(instance.name)!;
        if (field === 'location') value = this.laidAt(kind, value, { view: { index: 0, time: 0, state: this.state }, prev: this.state, vars: new Map() });
        value = this.fitField(instance.name, kind, field, value);
        if (field in fields && deepEqual(fields[field], value)) continue;
        fields[field] = value;
        changed = true;
      }
    }
    return changed;
  }

  private buildState(): void {
    const { model } = this;
    model.instances.forEach((instance, k) => {
      const kind = model.kinds.get(instance.kind);
      if (!kind) throw new Error(`unknown kind ${instance.kind} for ${instance.name}`);
      if (this.state.has(instance.name)) throw new Error(`duplicate instance ${instance.name}`);
      this.order.set(instance.name, k);
      const fields: Record<string, Value> = {};
      if (kind.located) fields.location = null;
      for (const field of kind.fields) if (!isCalculated(field)) fields[field.name] = null;
      this.state.set(instance.name, { id: instance.name, kind: kind.name, fields });
      for (const node of kind.nodes) this.deviceNodes.set(`${instance.name}.${node.name}`, { device: instance.name, name: node.name });
      // An element starts at the base.
      for (const field of kind.fields) if (field.element) {
        this.elements.set(`${instance.name}.${field.name}`, { device: instance.name, name: field.name });
        fields[field.name] = [0, 0];
      }
      if (kind.tag === 'node') this.nodes.add(instance.name);
    });
    const initial = (): View => ({ index: 0, time: 0, state: this.state });
    const set = (id: string, field: string, value: Value) => {
      const entity = this.state.get(id)!;
      entity.fields[field] = value;
    };
    for (const instance of model.instances) {
      if (instance.at) set(instance.name, 'at', this.eval(instance.at, { view: initial(), prev: this.state, vars: new Map() }));
      if (instance.size) {
        const size = this.eval(instance.size, { view: initial(), prev: this.state, vars: new Map() });
        const center = this.state.get(instance.name)!.fields.at ?? null;
        if (!isPoint(size) || !isPoint(center)) throw new Error(`map: ${instance.name} needs a point and a size, two lengths: at (120, 40) size (40, 30)`);
        this.nodeAreas.set(instance.name, { center, size });
      }
    }
    this.fillStart(false);
    for (const group of model.nodeGroups) {
      const members = group.members.map((e) => {
        const value = this.eval(e, { view: initial(), prev: this.state, vars: new Map() });
        const kind = isRef(value) ? this.model.kinds.get(this.state.get(value.ref)?.kind ?? '') : undefined;
        if (!isRef(value) || (kind?.tag !== 'node' && !this.deviceNodes.has(value.ref))) throw new Error(`map: ${e.src} in "${group.src}" is not a node`);
        if (this.memberOf.has(value.ref)) throw new Error(`map: ${value.ref} is in nodes ${this.memberOf.get(value.ref)} and ${group.name}`);
        this.memberOf.set(value.ref, group.name);
        return value.ref;
      });
      this.nodeMembers.set(group.name, members);
      this.nodes.add(group.name);
      if (group.outline) {
        const outline = this.eval(group.outline, { view: initial(), prev: this.state, vars: new Map() });
        if (!Array.isArray(outline) || !outline.every(isPoint)) throw new Error(`map: the outline of node ${group.name} is not a path`);
        this.nodeOutlines.set(group.name, outline as Point[]);
      }
    }
    for (const edge of model.edges) {
      const resolve = (e: Expr) => {
        if (e.k === 'name' && this.nodeMembers.has(e.name)) return e.name;
        const value = this.eval(e, { view: initial(), prev: this.state, vars: new Map() });
        if (!isRef(value) || (!this.state.has(value.ref) && !this.deviceNodes.has(value.ref) && !this.elements.has(value.ref))) throw new Error(`map: ${e.src} in "${edge.src}" is not a node, an element or a device`);
        if (this.memberOf.has(value.ref)) throw new Error(`map: ${value.ref} in "${edge.src}" is inside node ${this.memberOf.get(value.ref)}; use the node`);
        return value.ref;
      };
      const device = resolve(edge.by);
      if (this.model.kinds.get(this.state.get(device)?.kind ?? '')?.tag !== 'device') throw new Error(`map: ${edge.by.src} in "${edge.src}" is not a device`);
      for (const from of edge.from.map(resolve)) {
        for (const to of edge.to.map(resolve)) {
          this.nodes.add(from);
          this.nodes.add(to);
          const key = `${from}|${to}|${device}`;
          if (this.edgeKeys.has(key)) continue;
          this.edgeKeys.add(key);
          this.edges.push({ from, to, device });
        }
      }
    }
    for (const id of this.located(this.state)) {
      const at = this.state.get(id)!.fields.location ?? null;
      if (this.nodeOf(at)) this.lastAt.set(id, at);
    }
  }

  /**
   * Where an object is put by naming a node (`RealPart O7 in Conveyor1`): it lies at the node's point.
   * Anything else is laid where it is said, and so is all that is not an object.
   */
  private laidAt(kind: string, location: Value, env: Env): Value {
    if (!this.model.kinds.get(kind)?.object || !isRef(location) || !this.isNode(location.ref)) return location;
    return this.pointOrNone(location, env) ?? location;
  }

  private isNode(id: string): boolean {
    return this.nodes.has(id) || this.deviceNodes.has(id) || this.model.kinds.get(this.state.get(id)?.kind ?? '')?.tag === 'node';
  }

  /**
   * The node whose area a point lies in: of those that have one, the first in the map; else a node whose
   * own point it is. None between nodes.
   */
  private nodeAt(point: Point, env: Env): string | null {
    return nodeAtPoint(this.model, this.nodeAreas, env.view.state, this.deviceNodes.keys(), point, (name) => this.pointOrNone(ref(name), env));
  }

  /** What an object's `location` says: the node it lies in, or what it lies on; none between nodes. */
  private placeOf(stored: Value, env: Env): Value {
    if (isMotion(stored)) stored = motionAt(stored.motion, env.view.time);
    if (!isPoint(stored)) return stored;
    const node = this.nodeAt(stored, env);
    return node ? ref(node) : null;
  }

  /** `RealPart at gripper`: the object of that kind lying at a point, in a node's area, or on a carrier; none if none, the top one if several. */
  private lyingAt(kind: string, where: Value, env: Env, src: string): Value {
    if (isMotion(where)) where = motionAt(where.motion, env.view.time);
    // `Package at x`: of any of its kinds.
    const there = [...env.view.state.values()].filter((e) => isSubtype(this.model, e.kind, kind) && this.model.kinds.get(e.kind)?.object).filter((e) => {
      const stored = e.fields.location ?? null;
      this.reading?.reads.add(`${e.id}.location`);
      if (isPoint(where)) return isPoint(stored) && distance(stored, where) < 1e-6;
      if (!isRef(where)) return false;
      // What an element holds, or what lies on it.
      if (this.elements.has(where.ref)) return isRef(stored) && stored.ref === where.ref;
      if (this.isNode(where.ref)) {
        const at = isPoint(stored) ? this.nodeAt(stored, env) : null;
        return at === where.ref || (at !== null && this.memberOf.get(at) === where.ref);
      }
      return isRef(stored) && stored.ref === where.ref;
    });
    // Several there lie one on another: the one put down last is on top, and the only one to take.
    const top = there.reduce<typeof there[number] | undefined>((best, e) => !best || (this.writtenAt.get(`${e.id}.location`) ?? 0) > (this.writtenAt.get(`${best.id}.location`) ?? 0) ? e : best, undefined);
    return top ? ref(top.id) : null;
  }

  /** The map node a location stands for: a node itself, the group it is in, or the node its carrier is at. */
  private nodeOf(location: Value, depth = 0): string | null {
    if (isPoint(location)) {
      const node = this.nodeAt(location, { view: { index: 0, time: this.now, state: this.state }, prev: this.state, vars: new Map() });
      return node ? this.nodeOf(ref(node), depth + 1) : null;
    }
    if (!isRef(location) || depth > 8) return null;
    if (this.memberOf.has(location.ref)) return this.memberOf.get(location.ref)!;
    if (this.nodes.has(location.ref)) return location.ref;
    const entity = this.state.get(location.ref);
    if (entity && this.model.kinds.get(entity.kind)?.carries) return this.nodeOf(entity.fields.location ?? null, depth + 1);
    return null;
  }

  /** After a located thing's location was written: record a hop if it arrived at another node. */
  private recordHop(thing: string, device: string | undefined): void {
    const at = this.state.get(thing)?.fields.location ?? null;
    const to = this.nodeOf(at);
    if (!to) return;
    const previous = this.lastAt.get(thing);
    this.lastAt.set(thing, at);
    const from = previous === undefined ? null : this.nodeOf(previous);
    if (!from || from === to) return;
    this.hops.push({ thing, from, to, device: device ?? null, time: this.now, event: this.current!.index });
  }

  // ------------------------------------------------------------ stories

  private scheduleStories(): void {
    for (const story of this.model.scenario.stories) {
      if (!story.start) continue;
      const start = this.seconds(this.staticEval(story.start));
      if (start < this.begins - 1e-9) throw new Error(`story ${story.name} starts at ${clockText(start)}, before the run begins at ${clockText(this.begins)}`);
      const every = story.every ? this.seconds(this.staticEval(story.every)) : 0;
      if (story.every && every <= 0) throw new Error(`story ${story.name}: every ${show(every)}: the period must be positive`);
      const last = story.until ? Math.min(this.until, this.seconds(this.staticEval(story.until))) : this.until;
      for (let again = start; again <= last + 1e-9; again += every) {
        this.begin(story, again);
        if (!every) break;
      }
    }
  }

  private begin(story: Story, time: number): void {
    const telling: Telling = { story, next: 0, heard: new Map(), said: new Map(), over: false };
    // What a device says before the story starts is not for this story.
    if (time > this.now) this.schedule(time, { kind: 'message', label: story.name }, () => { this.tellings.push(telling); return false; });
    else this.tellings.push(telling);
    this.goOn(telling, time);
  }

  /**
   * A story's messages follow each other a second apart, on its own clock; `wait` lets time pass. At a line
   * that a device says by itself the story waits until it does.
   */
  private goOn(telling: Telling, time: number): void {
    const { story } = telling;
    let born: (NewLine | ChangeLine)[] = [];
    for (; telling.next < story.lines.length; telling.next++) {
      const line = story.lines[telling.next];
      if (line.l === 'wait') {
        // Written before the wait, it is made before the wait.
        for (const thing of born) this.bear(thing, time, telling);
        born = [];
        time += this.seconds(this.staticEval(line.over));
      }
      else if (line.l === 'new' || line.l === 'change') born.push(line);
      else if (line.l === 'does') {
        for (const thing of born) this.bear(thing, time, telling);
        // Since the line before it: a device that was told to do it has begun at once.
        const from = time - 1;
        this.schedule(time, { kind: 'message', label: line.src, device: line.device }, () => {
          const state = this.state.get(line.device)?.fields.mode;
          if (state === line.state) telling.waiting = { since: this.now, event: this.views.length - 1 };
          else {
            if ((this.leftAt.get(`${line.device}|${line.state}`) ?? -Infinity) < from - 1e-9) {
              this.knowledgeViolations.push({ module: line.device, rule: line.src, time: this.now, event: this.views.length - 1, problems: [`is not ${line.state}: it is ${show(state ?? null)}${this.sinceText(line.device)}`] });
            }
            this.afterLine(telling, this.now);
          }
          return false;
        });
        return;
      }
      else if (line.does) {
        // Done unasked: the story goes on when it is done.
        this.tell(telling, line, born, time);
        return;
      }
      else if (!isWaitedFor(this.model, line)) {
        this.tell(telling, line, born, time);
        born = [];
        time += 1;
      } else {
        // Nobody says a message for them to come with: they are there first (a part at the source, which then reports it).
        for (const thing of born) this.bear(thing, time, telling);
        this.schedule(time, { kind: 'message', label: line.src }, () => {
          if (telling.heard.has(telling.next)) this.afterLine(telling, Math.max(this.now, telling.heard.get(telling.next)! + 1));
          else if (!this.saidAlready(telling, line)) telling.waiting = { since: this.now, event: this.views.length - 1 };
          return false;
        });
        return;
      }
    }
    // After the last message there is no next one to come with: it happens on its own.
    for (const thing of born) this.bear(thing, time, telling);
    telling.over = true;
    this.schedule(time, { kind: 'message', label: story.name }, () => { this.finish(story); return false; });
  }

  private afterLine(telling: Telling, time: number): void {
    telling.waiting = undefined;
    telling.next++;
    this.goOn(telling, time);
  }

  /** Stories told `after` this one start once all they follow are over. */
  private finish(story: Story): void {
    if (this.finished.has(story.name)) return;
    this.finished.set(story.name, this.now);
    for (const next of this.model.scenario.stories) {
      if (next.after.includes(story.name) && next.after.every((name) => this.finished.has(name))) this.begin(next, this.now);
    }
  }

  /**
   * A device goes into a state, which says it: the story that waits for it goes on, the one that began first if several do.
   * A story that has not got there yet has heard it and will not wait (two devices work at the same time). Whether one heard it.
   */
  private say(device: string, type: string, payload: Record<string, Value>): boolean {
    const entry = { state: type, payload, heard: false };
    this.entered.set(device, entry);
    const telling = this.tellings.filter((x) => !x.over);
    const hear = (x: Telling, k: number, then: () => void) => {
      entry.heard = true;
      x.heard.set(k, this.now);
      this.tell(x, x.story.lines[k] as MessageLine, [], this.now, payload, then);
    };
    for (const x of telling) if (x.waiting && !x.heard.has(x.next) && this.fits(x.story.lines[x.next], device, type, payload)) {
      hear(x, x.next, () => this.afterLine(x, this.now + 1));
      return true;
    }
    for (const x of telling) for (let k = x.next; k < x.story.lines.length; k++) if (!x.heard.has(k) && this.fits(x.story.lines[k], device, type, payload)) {
      hear(x, k, () => {});
      return true;
    }
    return false;
  }

  /** A line that says what the device said, with the same values. */
  private fits(line: StoryLine, device: string, type: string, payload: Record<string, Value>): line is MessageLine {
    const fields = this.model.messages.get(type)?.fields ?? [];
    return line.l === 'message' && line.from === device && line.message === type
      && line.values.length === fields.length && line.values.every((value, k) => sameThing(this.workOut(value), payload[fields[k].name] ?? null));
  }

  /** The line comes when the device is already in the state it says, and no story has heard that yet: it goes on. */
  private saidAlready(telling: Telling, line: MessageLine): boolean {
    const entry = this.entered.get(line.from);
    if (!entry || entry.heard || this.state.get(line.from)?.fields.mode !== line.message || !this.fits(line, line.from, entry.state, entry.payload)) return false;
    entry.heard = true;
    telling.heard.set(telling.next, this.now);
    this.tell(telling, line, [], this.now, entry.payload, () => this.afterLine(telling, this.now + 1));
    return true;
  }

  /** A story waits for the device: at a line of it, or with one still to come. */
  private waitedOn(device: string): boolean {
    return this.tellings.some((x) => !x.over && x.story.lines.slice(x.next).some((line) => (line.l === 'does' && line.device === device) || (line.l === 'message' && line.from === device && isWaitedFor(this.model, line))));
  }

  private stuck(): Stuck[] {
    const { stories } = this.model.scenario;
    const behind = (name: string): string[] => stories.filter((s) => s.after.includes(name)).flatMap((s) => [s.name, ...behind(s.name)]);
    return this.tellings.flatMap(({ story, next, waiting }) => {
      if (!waiting) return [];
      const line = story.lines[next];
      const device = line.l === 'does' ? line.device : line.l === 'message' && isWaitedFor(this.model, line) ? line.from : undefined;
      const now = device && this.state.has(device) ? { now: `${device} is ${show(this.state.get(device)!.fields.mode ?? null)}${this.sinceText(device)}` } : {};
      return [{ story: story.name, line: (line as MessageLine).src, since: waiting.since, event: waiting.event, held: [...new Set(behind(story.name))], ...now }];
    });
  }

  /** Something written in a story comes into being: a step of its own. `line`: the message it is written before. */
  private bear(thing: NewLine | ChangeLine, time: number, telling: Telling, line?: MessageLine): void {
    if (thing.l === 'change') { this.alter(thing.change, time, telling, line); return; }
    const { instance } = thing;
    const { kind, name, by, from } = instance;
    const { model } = this;
    const maker = by !== undefined && isModule(model, by) ? by : undefined;
    const per = model.kinds.get(kind)?.per;
    const called = per ? name : `${kind} ${name}`;
    this.schedule(time, { kind: 'new', label: called, module: maker, device: maker ? undefined : by, ...playedAt(telling.story, instance.loc) }, () => {
      const event = this.current!;
      this.halfway = Boolean(line);
      // Made by the first line that comes, changed by every later one; the trace says which.
      if (thing.orChange && this.state.has(name)) {
        Object.assign(event, { kind: 'change', label: name });
        this.changing({ name, by: by!, from, fields: instance.fields, loc: instance.loc }, telling, line);
        return;
      }
      if (this.state.has(name)) {
        this.knowledgeViolations.push({ module: maker ?? name, rule: event.label, time: this.now, event: event.index, problems: [`${name} already exists${per ? `: there is one ${kind} per ${per.join(', ')}` : ''}`] });
        return;
      }
      // What it is made of is as it is now.
      this.calculate();
      const own = this.beginning(instance);
      this.takeFrom(telling, name, by, from, 'makes');
      const fields = instance.fields;
      const ctx = this.contextOf(by);
      this.create({ ...instance, fields }, own, ctx);
      if (by !== undefined) this.makers.set(name, by);
      for (const w of event.writes) if (w.entity === name) w.module = maker ?? this.ownerOf(kind, w.field, name);
      event.born = { name, kind, from, fields: fields.map((field) => ({ name: field.name, text: this.workedOut(name, field) })) };
      event.label = `${called}${fields.length ? ` { ${event.born.fields.map((field) => `${field.name}: ${field.text}`).join(', ')} }` : ''}${from ? ` from ${from.join(', ')}` : ''}`;
      const rule = `new ${called}`;
      if (ctx) this.checkKnowledge(rule, ctx, []);
      for (const field of model.kinds.get(kind)?.fields ?? []) {
        if (field.init && !isCalculated(field) && !fields.some((f) => f.name === field.name)) this.checkFormula(name, field.name);
      }
      const made = this.state.get(name)!.fields;
      this.checkNothing(by ?? name, rule, kind, name, fields.map((field) => [field, made[field.name] ?? null]));
      this.checkStale(by ?? name, rule, fields.map((field) => made[field.name] ?? null), name);
      this.doneHearing(rule);
    });
  }

  /**
   * The copy of a thing the party has: carried by a message it heard in this story (`ParkIsAvailable(FirstLook)`),
   * or else the last one it was sent before, which may be old. The last one it heard counts. Who owns the thing
   * needs no copy: what it said of it before does not stand in for how it is now.
   */
  private heardCopy(name: string, heard: Map<string, Value>, party = this.speaker): Copy | undefined {
    const owner = this.keeperOf(name);
    if (owner !== undefined && owner === this.speaker) return undefined;
    const inStory = [...heard.values()].reverse().flatMap((said) => (isObject(said) && !isRef(said) ? Object.values(said).flatMap(inside) : [])).find((item): item is Copy => isCopy(item) && item.ref === name);
    const copy = inStory ?? (party === undefined ? undefined : this.kept.get(party)?.get(name));
    // What is used of it is looked at when the line is done, also for what was heard in the same story.
    if (copy && this.using) this.followed.set(copy, '');
    return copy;
  }

  /** The copies in a value have to be current, if what is read of them is used. */
  private mustBeCurrent(value: Value, holder: string): void {
    if (this.using) for (const item of inside(value)) if (isCopy(item)) this.followed.set(item, holder);
  }

  /** Who made it, or else who writes it. */
  private keeperOf(name: string): string | undefined {
    const thing = this.state.get(name);
    return this.makers.get(name) ?? (thing && this.model.kinds.get(thing.kind)!.fields.map((f) => this.ownerOf(thing.kind, f.name, name)).find(Boolean));
  }

  /** The line is worked out: the copies it used from before are compared with what they are copies of. */
  private doneHearing(rule: string): void {
    for (const id of this.notSent) {
      const kind = this.state.get(id)?.kind;
      const issue = this.speaker !== undefined && kind ? this.issueFor(this.speaker, kind) : undefined;
      if (!issue) continue;
      this.silence(issue, this.speaker!, id, this.keeperOf(id) ?? 'somebody else', rule);
      this.notSent.delete(id);
    }
    if (this.speaker !== undefined && this.notSent.size) {
      const problems = [...this.notSent].map((id) => `copies ${id}, which is ${this.keeperOf(id)}'s: it is sent a copy, or asks`);
      this.knowledgeViolations.push({ module: this.speaker, rule, time: this.now, event: this.current!.index, problems, kind: 'reads' });
    }
    this.notSent.clear();
    if (this.speaker !== undefined && this.unsaid.length) this.knowledgeViolations.push({ module: this.speaker, rule, time: this.now, event: this.current!.index, problems: this.unsaid });
    this.unsaid = [];
    if (this.speaker !== undefined) this.checkStale(this.speaker, rule, this.keptUsed.filter((copy) => !this.partsUsed.some((part) => part.copy === copy)), '', this.partsUsed);
    this.hearing = new Map();
    this.speaker = undefined;
    this.keptUsed = [];
    this.followed = new Map();
    this.partsUsed = [];
  }

  /** Who reads what for a line: a module or a person. A device says what it says, and needs no checking. */
  private contextOf(party: string | undefined): Ctx | undefined {
    if (party === undefined) return undefined;
    if (isModule(this.model, party)) return { module: party, reads: [] };
    const kind = this.model.kinds.get(this.state.get(party)?.kind ?? '');
    return kind?.tag === 'entity' ? { module: party, reads: [] } : undefined;
  }

  /** A value that turned out to be nothing, for a field that cannot be without (`address: PlaceOrder.address`, when none was said). */
  private checkNothing(module: string, rule: string, kind: string, name: string, given: (readonly [{ name: string; value: Expr }, Value])[]): void {
    const problems = given.filter(([field, value]) => value === null && this.model.kinds.get(kind)?.fields.some((f) => f.name === field.name && f.type.t !== 'optional' && !isCalculated(f)))
      .map(([field]) => `gives ${name} no ${field.name}: ${field.value.src} is none${this.whyNone.get(field.value) ?? ''}`);
    if (problems.length) this.knowledgeViolations.push({ module, rule, time: this.now, event: this.current!.index, problems });
  }

  /** What the party heard or said in this story, the last of each message: a line can use it (`PlaceOrder.cart`). */
  private heardIn(telling: Telling, party: string | undefined): Map<string, Value> {
    const heard = new Map<string, Value>();
    if (party !== undefined) for (const [key, said] of telling.said) {
      const [type, who] = key.split('|');
      if (who === party) heard.set(type, said);
    }
    return heard;
  }

  /**
   * `by Catalog from AddProduct`: the message that caused it has to be heard. Whoever makes something out of a
   * thing (`from AfterReserve`) looks at what is in it. What the maker heard in this story can be used.
   */
  private takeFrom(telling: Telling, name: string, by: string | undefined, from: string[] = [], does: 'makes' | 'changes'): void {
    this.hearing = this.heardIn(telling, by);
    this.speaker = by;
    const problems: string[] = [];
    const ctx = this.contextOf(by);
    for (const source of from) {
      const thing = this.state.get(source);
      if (this.hearing.has(source)) continue;
      // A thing it was sent is read in the copy it has.
      const copy = this.heardCopy(source, this.hearing);
      if (copy) this.keptUsed.push(copy);
      if (this.model.messages.has(source)) problems.push(`${does} ${name} from ${source}, which it has not heard`);
      else if (!thing) problems.push(`${does} ${name} from ${source}, which is not there yet`);
      else for (const field of this.model.kinds.get(thing.kind)?.fields ?? []) if (ctx && !field.lifecycle && !isCalculated(field)) {
        ctx.reads.push(copy ? { entity: source, kind: thing.kind, field: field.name, value: copy.copy[field.name] ?? null, copy: true } : { entity: source, kind: thing.kind, field: field.name, value: thing.fields[field.name] ?? null });
      }
    }
    const rule = `${does} ${name} from ${from.join(', ')}`;
    if (ctx) this.checkKnowledge(rule, ctx, problems);
    else if (problems.length) this.knowledgeViolations.push({ module: by ?? name, rule, time: this.now, event: this.current!.index, problems });
  }

  /** `change AnnCart by Ann { items: items + [Chair]; }`: the same thing gets other values, as a step of its own. Only its maker changes it. */
  private alter(change: Change, time: number, telling: Telling, line?: MessageLine): void {
    const { name, by, from } = change;
    const maker = isModule(this.model, by) ? by : undefined;
    // The world changes by itself: nobody is asked whether they could.
    if (change.byItself && this.model.kinds.get(this.state.get(name)?.kind ?? '')?.tag === 'world') {
      this.schedule(time, { kind: 'change', label: name, device: name, ...playedAt(telling.story, change.loc) }, () => {
        const before = this.state.get(name)!.fields;
        for (const field of change.fields) this.write(name, field.name, this.workOut(field.value, name));
        this.sayChanged(name, undefined, before, change.fields);
      });
      return;
    }
    this.schedule(time, { kind: 'change', label: name, module: maker, device: maker ? undefined : by, ...playedAt(telling.story, change.loc) }, () => this.changing(change, telling, line));
  }

  /** A thing that is there gets other values: a step of its own. */
  private changing(change: Change, telling: Telling, line?: MessageLine): void {
    const { name, by, from } = change;
    const maker = isModule(this.model, by) ? by : undefined;
    const event = this.current!;
    this.halfway = Boolean(line);
    const rule = `change ${name}`;
    const odd = (problem: string, kind?: KnowledgeViolation['kind']) => this.knowledgeViolations.push({ module: by, rule, time: this.now, event: event.index, problems: [problem], ...(kind ? { kind } : {}) });
    if (!this.state.has(name)) { odd(`${name} is not there yet`); return; }
    this.calculate();
    const { kind } = this.state.get(name)!;
    const owner = this.makers.get(name);
    if (owner !== undefined && owner !== by) odd(`changes ${name}, which is ${owner}'s: only ${owner} changes it`, 'changes');
    this.takeFrom(telling, name, by, from, 'changes');
    for (const message of from ?? []) {
      const said = this.hearing.get(message);
      if (!isObject(said)) continue;
      const lacks = this.lacksKey(message, said, kind, name);
      if (lacks) { odd(`changes ${name} from ${message}, which has nothing for ${lacks}`); continue; }
      const about = this.subjectOf(message, said, kind);
      if (about && about !== name) odd(`changes ${name} from ${message}, which is about ${about}`);
    }
    const before = this.state.get(name)!.fields;
    const fields = change.fields;
    const ctx = this.contextOf(by);
    // All values are worked out from how things were before the change; its own fields by their names.
    const given = fields.map((field) => [field, this.givenTo(fieldType(this.model, kind, field.name), field.value, name, ctx)] as const);
    for (const [field, value] of given) this.write(name, field.name, value, maker ?? this.ownerOf(kind, field.name, name));
    this.sayChanged(name, from, before, fields);
    if (ctx) this.checkKnowledge(rule, ctx, []);
    this.checkNothing(by, rule, kind, name, given);
    this.checkStale(by, rule, given.map(([, value]) => value), name);
    this.doneHearing(rule);
  }

  /** What this event changed about the thing, for the trace: `Lamp { price: 95 EUR, was 80 EUR } from ChangeProduct`. */
  private sayChanged(name: string, from: string[] | undefined, before: Record<string, Value>, given: { name: string; value: Expr }[] = []): void {
    const event = this.current!;
    const { kind, fields: now } = this.state.get(name)!;
    const names = [...new Set(event.writes.filter((w) => w.entity === name).map((w) => w.field))].filter((field) => !deepEqual(before[field] ?? null, now[field] ?? null));
    const fields = names.map((field) => {
      const said = given.find((f) => f.name === field);
      let text = said ? this.workedOut(name, said) : this.showField(name, field, now[field] ?? null);
      let was = this.showField(name, field, before[field] ?? null);
      // The same things, other copies: say what is in them.
      if ((holdsCopy(now[field]) || holdsCopy(before[field])) && (text === was || text.endsWith(` = ${was}`))) [text, was] = [this.showCopies(name, field, now[field] ?? null), this.showCopies(name, field, before[field] ?? null)];
      // Different values that show the same, `6 MWh, was 6 MWh`: with more places until they do not.
      for (let places = 4; text === was && places <= 9; places++) [text, was] = [this.showField(name, field, now[field] ?? null, places), this.showField(name, field, before[field] ?? null, places)];
      return { name: field, text, was };
    });
    event.changed = { name, kind, from, fields };
    event.label = `${name} ${fields.length ? `{ ${fields.map((f) => `${f.name}: ${f.text}, was ${f.was}`).join('; ')} }` : 'stays as it was'}${from ? ` from ${from.join(', ')}` : ''}`;
  }

  /** The kinds of things that the story makes from this message; what it says is theirs, not an older thing's. */
  private makesFrom(story: Story, line: MessageLine): Set<string> {
    const kinds = new Set<string>();
    for (const next of story.lines.slice(story.lines.indexOf(line) + 1)) {
      if (next.l === 'message' && next.message === line.message) break;
      if (next.l === 'new' && next.instance.from?.includes(line.message) && !(next.orChange && this.state.has(next.instance.name))) kinds.add(next.instance.kind);
    }
    return kinds;
  }

  /** The things that the story says change because of this message. */
  private changesFrom(story: Story, line: MessageLine): Set<string> {
    const things = new Set<string>();
    for (const next of story.lines.slice(story.lines.indexOf(line) + 1)) {
      if (next.l === 'message' && next.message === line.message) break;
      if (next.l === 'change' && next.change.from?.includes(line.message)) things.add(next.change.name);
      if (next.l === 'new' && next.orChange && next.instance.from?.includes(line.message) && this.state.has(next.instance.name)) things.add(next.instance.name);
    }
    return things;
  }

  /** A value that a thing was given, with what came out if that was worked out: `DanOrder.total = 80 EUR`. */
  private workedOut(name: string, field: { name: string; value: Expr }): string {
    const { src, k } = field.value;
    const value = this.showField(name, field.name, this.state.get(name)!.fields[field.name] ?? null);
    // Copied from a message under the same name: the value is enough.
    if (k === 'member' && field.value.target.k === 'name' && this.hearing.has(field.value.target.name)) return field.value.field === field.name ? value : `${src} = ${value}`;
    if (k === 'name' || k === 'str' || value === src) return src;
    return k === 'num' || k === 'list' || k === 'dict' || k === 'put' ? value : `${src} = ${value}`;
  }

  /** What a record says: what it was given, and what its type works out from that. */
  private recordField(value: Record<string, Value>, of: string | undefined, name: string, env: Env): Value {
    if (name in value) return value[name];
    const type = of === undefined ? undefined : this.model.types.get(of);
    const init = type?.d === 'type' ? type.fields?.find((f) => f.name === name)?.init : undefined;
    return init ? this.eval(init, { ...env, vars: new Map(), self: undefined, copy: undefined, told: false, record: { of: of!, value } }) : null;
  }

  /** What a copy says: what it was given, and what is calculated, worked out over it (`total` of a copy of a cart). */
  private copyField(copy: Copy, name: string, env: Env): Value {
    const field = this.model.kinds.get(this.state.get(copy.ref)?.kind ?? '')?.fields.find((f) => f.name === name);
    if (field && isCalculated(field)) return this.eval(field.init!, { ...env, vars: new Map(), self: undefined, record: undefined, copy });
    const value = copy.copy[name] ?? null;
    const kind = this.state.get(copy.ref)?.kind;
    if (this.using && this.followed.has(copy)) {
      this.partsUsed.push({ copy, field: name });
      if (this.working.has(`${kind}.${name}`)) this.mustBeCurrent(value, copy.ref);
    }
    if (env.ctx && kind) env.ctx.reads.push({ entity: copy.ref, kind, field: name, value, copy: true });
    return value;
  }

  /** A copy with what it says: `Lamp { description: a desk lamp, price: 95 EUR }`. */
  private showCopies(id: string, field: string, v: Value): string {
    // Only copies are shown by what is in them; anything else in the unit of its field.
    if (!holdsCopy(v)) return this.showField(id, field, v);
    if (Array.isArray(v)) return `[${v.map((item) => (isCopy(item) ? this.showCopies(id, field, item) : show(item))).join(', ')}]`;
    if (isDict(v)) return `{${Object.entries(v).map(([key, item]) => `${key}: ${holdsCopy(item) ? this.showCopies(id, field, item) : show(item)}`).join(', ')}}`;
    if (!isCopy(v)) return show(v);
    const kind = this.state.get(v.ref)?.kind ?? '';
    const fields = (this.model.kinds.get(kind)?.fields ?? []).filter((f) => !f.lifecycle && !isCalculated(f) && f.name in v.copy);
    return `${v.ref} { ${fields.map((f) => `${f.name}: ${showField(this.model, kind, f.name, v.copy[f.name] ?? null)}`).join(', ')} }`;
  }

  /** Things of the world (devices, nodes, what is located or carries) are not copied: a field names the thing itself. */
  private copied(kind: string): boolean {
    const def = this.model.kinds.get(kind);
    return Boolean(def && def.tag === 'entity' && !def.located && !def.carries && kind !== 'Transit');
  }

  /** A value for a field of this type. What it is worked out from is used; naming a thing where only its id goes (`AskForProducts([Lamp])`) uses nothing of the copy one has of it. */
  private givenTo(type: TypeRef | undefined, value: Expr, self?: string, ctx?: Ctx): Value {
    const as = type && known(this.model, type);
    this.using = this.speaker !== undefined;
    this.nothing = [];
    const worked = this.workOut(value, self, ctx, true);
    this.using = false;
    if (this.nothing.length) {
      const missing = [...new Set(this.nothing)];
      this.whyNone.set(value, `, because ${missing.join(' and ')} is none, and none is not 0`);
      if (worked !== null || type?.t === 'optional') this.unsaid.push(...missing.map((src) => `works out ${value.src} with ${src}, which is none, and none is not 0: say what it means (if ${src} == none then … else …)`));
    } else this.whyNone.delete(value);
    return this.copyOf(as ? this.amounts.fit(worked, as, value.src) : worked, type);
  }

  /** A whole thing put into a field or a message becomes a copy, made now; a copy stays the copy it is. */
  private copyOf(value: Value, type: TypeRef | undefined): Value {
    if (!type || value === null) return value;
    if (type.t === 'optional') return this.copyOf(value, type.of);
    if (type.t === 'list') return Array.isArray(value) ? value.map((item) => this.copyOf(item, type.of)) : value;
    if (type.t === 'dict') return isDict(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this.copyOf(item, type.value)])) : value;
    // An id is only which one: what a copy says is not kept.
    if (type.t === 'id') return isCopy(value) ? ref(value.ref) : value;
    // A record holds copies too, and so does a type that is another name for one.
    const decl = type.t === 'named' ? this.model.types.get(type.name) : undefined;
    if (decl?.d === 'type' && decl.alias && !decl.split) return this.copyOf(value, decl.alias);
    if (decl?.d === 'type' && decl.fields && isDict(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, this.copyOf(item, decl.fields!.find((f) => f.name === name)?.type)]));
    if (type.t !== 'named' || !this.model.kinds.has(type.name) || !isRef(value) || isCopy(value)) return value;
    const entity = this.state.get(value.ref);
    if (!entity || !this.copied(entity.kind)) return value;
    // Somebody else's thing it was sent is passed on as the copy it has.
    const held = this.speaker !== undefined && this.makers.get(value.ref) !== this.speaker ? this.kept.get(this.speaker)?.get(value.ref) : undefined;
    if (held) {
      if (!this.keptUsed.includes(held)) this.keptUsed.push(held);
      return held;
    }
    // What is there from the start is of who writes it.
    const maker = this.keeperOf(value.ref);
    if (this.speaker !== undefined && maker !== undefined && maker !== this.speaker) this.notSent.add(value.ref);
    const kind = this.model.kinds.get(entity.kind)!;
    const copy = { ref: value.ref, copy: Object.fromEntries(Object.entries(entity.fields).filter(([name]) => !kind.fields.some((f) => f.name === name && isCalculated(f)))), at: this.now };
    this.fresh.add(copy);
    this.copiedIn.set(copy, this.current!.index);
    return copy;
  }

  /**
   * A working thing (one that a story changes after it is made) that is sent, copied or given to something new
   * holds copies made at other moments: each that says another value than its original now is reported, once.
   * A copy given on its own is compared too. Records keep how things were, and are not looked into.
   * `parts`: what a value was worked out from. Only that is compared.
   */
  private checkStale(who: string, rule: string, values: Value[], holder = '', parts: { copy: Copy; field: string; key?: string }[] = []): void {
    const copies: StaleCopy['copies'] = [];
    const same = (a: Value, b: Value): boolean => {
      if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, k) => same(item, b[k]));
      if (isDict(a) && isDict(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key] ?? null, b[key] ?? null));
      return isRef(a) && isRef(b) ? a.ref === b.ref : deepEqual(a, b);
    };
    const compare = (copy: Copy, field: string, holder: string, key?: string): void => {
      const original = this.state.get(copy.ref);
      if (!original) return;
      const part = (value: Value | undefined): Value => (key === undefined || !isDict(value ?? null) ? value ?? null : Object.fromEntries(Object.entries(value as Record<string, Value>).filter(([name]) => name === key)));
      const [then, now] = [part(copy.copy[field]), part(original.fields[field])];
      const whole = `${copy.ref}.${field}@${copy.at}`;
      const said = key === undefined ? whole : `${whole}[${key}]`;
      if (same(then, now) || this.reported.has(whole) || this.reported.has(said)) return;
      this.reported.add(said);
      copies.push({ holder, thing: copy.ref, field, copied: this.showField(copy.ref, field, then), now: this.showField(copy.ref, field, now), at: copy.at,
        copiedIn: this.copiedIn.get(copy), changedIn: this.events.findLast((e) => e.time >= copy.at && e.writes.some((w) => w.entity === copy.ref && w.field === field && !same(part(w.before), part(w.after))))?.index });
    };
    const look = (value: Value, holder: string, seen: Set<Value>): void => {
      if (Array.isArray(value)) { for (const item of value) look(item, holder, seen); return; }
      if (isDict(value)) { for (const item of Object.values(value)) look(item, holder, seen); return; }
      if (!isCopy(value) || seen.has(value)) return;
      seen.add(value);
      const original = this.state.get(value.ref);
      if (!original) return;
      for (const field of this.model.kinds.get(original.kind)?.fields ?? []) if (!field.lifecycle && !isCalculated(field) && field.name in value.copy) compare(value, field.name, holder);
      for (const [field, inside] of Object.entries(value.copy)) if (this.working.has(`${original.kind}.${field}`)) look(inside, value.ref, seen);
    };
    const seen = new Set<Value>();
    for (const value of values) look(value, holder, seen);
    for (const { copy, field, key } of parts) if (field in copy.copy) compare(copy, field, this.followed.get(copy) ?? '', key);
    if (copies.length) this.staleCopies.push({ who, rule, copies, time: this.now, event: this.current!.index });
  }

  /**
   * One message of a story. What it changes follows from the system file (`on Message`, `from Message`).
   * `said`: what a device said by itself. `then`: how the story goes on after it.
   */
  private tell(telling: Telling, line: MessageLine, born: (NewLine | ChangeLine)[], time: number, said?: Record<string, Value>, then?: () => void): void {
    const { model } = this;
    const { from, message: type } = line;
    for (const thing of born) this.bear(thing, time, telling, line);
    // Done unasked: nobody told the device, and nobody hears of it.
    const alone = !line.to.length;
    const to = alone ? [from] : line.to;
    const meta: EventMeta = {
      kind: 'message', label: line.src, module: isModule(model, from) ? from : undefined, device: isModule(model, from) ? undefined : from, to: [...to], ...playedAt(telling.story, line.at),
    };
    this.schedule(time, meta, () => {
      const problems: string[] = [];
      // What the line quotes is as it is now, not as it was after the last event.
      this.calculate();
      const def = model.messages.get(type);
      const payload: Record<string, Value> = { ...said };
      const ctx = said || alone ? undefined : this.contextOf(from);
      const quoted: Ctx | undefined = ctx && { module: from, reads: [] };
      // The sender can use what it heard in this story (`PlaceOrder.cart`); a whole thing goes as a copy.
      this.hearing = this.heardIn(telling, from);
      this.speaker = from;
      this.fresh = new WeakSet();
      if (!said) line.values.forEach((value, k) => { payload[def?.fields[k]?.name ?? `value${k + 1}`] = this.givenTo(def?.fields[k]?.type, value, undefined, quoted); });
      this.doneHearing(line.src);
      // Who hears it keeps the copies it carries.
      if (!alone) for (const receiver of to) for (const value of Object.values(payload)) for (const item of inside(value)) if (isCopy(item)) {
        if (!this.kept.has(receiver)) this.kept.set(receiver, new Map());
        this.kept.get(receiver)!.set(item.ref, item);
      }
      // Who copied it without being sent it has that copy from then on, also in its later stories.
      if (!alone && ctx) for (const value of Object.values(payload)) for (const item of inside(value)) if (isCopy(item) && this.fresh.has(item)) {
        const owner = this.keeperOf(item.ref);
        if (owner === undefined || owner === from || this.issueFor(from, this.state.get(item.ref)!.kind)) continue;
        if (!this.kept.has(from)) this.kept.set(from, new Map());
        this.kept.get(from)!.set(item.ref, item);
      }
      // `LampStock.availability` or `max(0, Plan.energy)` in the line: show what it was at that moment. In the order they are written, each after the one before.
      let at = type.length + this.current!.label.indexOf(type);
      for (const { value } of line.given) {
        const k = line.values.indexOf(value);
        const start = this.current!.label.indexOf(value.src, at);
        if (k < 0 || start < 0) continue;
        at = start + value.src.length;
        if (isWritten(value)) continue;
        const now = showAs(model, payload[def?.fields[k]?.name ?? `value${k + 1}`], def?.fields[k] && known(model, def.fields[k].type));
        if (now === value.src) continue;
        this.current!.label = `${this.current!.label.slice(0, at)} = ${now}${this.current!.label.slice(at)}`;
        at += now.length + 3;
      }
      for (const field of def?.fields.slice(said ? def.fields.length : line.values.length) ?? []) payload[field.name] = null;
      for (const party of new Set([from, ...to])) {
        telling.said.delete(`${type}|${party}`); // said again: the last one
        telling.said.set(`${type}|${party}`, payload);
      }
      this.current!.message = this.messages.length;
      for (const receiver of to) {
        this.messages.push({ id: this.messages.length, from, to: receiver, type, payload, sent: this.current!.index, time: this.now });
      }
      // What comes into being with a message is known to everyone who takes part in it, if it names the thing or one of them writes it.
      const named = this.things(payload);
      const theirs = ({ kind, name }: NewLine['instance']) => named.includes(name) || this.model.kinds.get(kind)!.fields.some((f) => [from, ...to].includes(this.ownerOf(kind, f.name, name) ?? ''));
      for (const { instance } of born.filter((thing) => thing.l === 'new')) if (this.state.has(instance.name) && theirs(instance)) for (const field of instance.fields) for (const party of [from, ...to]) this.told.set(`${party}|${instance.name}.${field.name}`, this.state.get(instance.name)!.fields[field.name] ?? null);
      // What the line itself looks up counts as read.
      const lookedUp = quoted?.reads ?? [];
      // Who is named in what the sender looks up is known to it from there (`BenReferral.patient`).
      if (quoted?.reads.length) {
        const known = this.heard.get(from) ?? new Set<string>();
        for (const read of quoted.reads) for (const id of this.things({ value: read.value })) known.add(id);
        this.heard.set(from, known);
      }
      // A device that is told what to do says itself what was missing.
      const commands = to.filter((receiver) => { const kind = model.kinds.get(this.state.get(receiver)?.kind ?? ''); return kind && takes(kind, type); });
      if (!said && !def?.actor && commands.length < to.length) line.values.forEach((value, k) => {
        const field = def?.fields[k];
        if (field && field.type.t !== 'optional' && value.k !== 'none' && value.k !== 'name' && (payload[field.name] ?? null) === null) problems.push(`says ${type} without ${field.name}: ${value.src} is none${this.whyNone.get(value) ?? ''}`);
      });
      // What a device reports, and what somebody does with their own hands, needs no telling.
      const told = new Set([...this.changesFrom(telling.story, line), ...[...this.makesFrom(telling.story, line)].flatMap((kind) => [...this.state.values()].filter((e) => e.kind === kind).map((e) => e.id))]);
      this.judgeTelling(from, to, type, payload, ctx, said || alone ? [] : problems, told);
      // Quoting a fact (`AskForPayment(AnnOrder, AnnOrder.total)`) tells it to who hears the line.
      line.values.forEach((value, k) => {
        const [, id, field] = /^(\w+(?:\[.*\])?)\.(\w+)$/.exec(value.src) ?? [];
        if (id && this.state.has(id)) for (const party of to) this.told.set(`${party}|${id}.${field}`, payload[def?.fields[k]?.name ?? `value${k + 1}`]);
      });
      for (const read of lookedUp) if (!ctx!.reads.some((r) => r.entity === read.entity && r.field === read.field)) ctx!.reads.push(read);
      if (ctx && quoted?.gaps?.length) (ctx.gaps ??= []).push(...quoted.gaps);
      this.keep(type, payload, [from, ...to]);
      if (!said && !alone) this.checkStale(from, line.src, Object.values(payload));
      // Done unasked, it is done (a line that does not fit the action does nothing; the static checks say why).
      let done = true;
      if (def?.actor && alone && line.values.length === def.fields.length && this.state.get(from)?.kind === def.actor) {
        const missing = def.fields.filter((f) => f.type.t !== 'optional' && (payload[f.name] ?? null) === null).map((f) => f.name);
        if (missing.length) problems.push(`does ${type} without saying ${missing.join(', ')}; nothing happens`);
        else done = this.command(from, type, def.fields.map((f) => payload[f.name] ?? null), line.does && !said ? () => this.afterLine(telling, this.now) : undefined);
      }
      // Done at once: what it did is there for the next line, at the same moment.
      if (line.does && !said && done) this.afterLine(telling, this.now);
      // Told to a device, it does what its state says with the message, or else what the device says.
      if (def && !def.actor) for (const receiver of to) {
        const told = model.kinds.get(this.state.get(receiver)?.kind ?? '');
        if (told?.tag !== 'device') continue;
        const now = told.states.size ? String(this.state.get(receiver)!.fields.mode) : undefined;
        const handler = (now === undefined ? undefined : told.states.get(now)?.handlers.find((h) => h.message === type)) ?? told.handlers.get(type);
        if (!handler) {
          if (takes(told, type)) problems.push(`tells ${receiver} ${type} while it is ${now}; nothing happens`);
          continue;
        }
        // The checks before the run say that it does not fit.
        if (handler.params.length !== def.fields.length) continue;
        const missing = def.fields.filter((f) => f.type.t !== 'optional' && (payload[f.name] ?? null) === null).map((f) => f.name);
        if (missing.length) { problems.push(`tells ${receiver} ${type} without saying ${missing.join(', ')}; nothing happens`); continue; }
        const vars = new Map(handler.params.map((param, k) => [param, payload[def.fields[k].name] ?? null] as [string, Value]));
        const ctx: Ctx = { module: receiver, reads: [] };
        this.toldThere.add(receiver);
        // Its reads are judged like anybody's: what it does at once, and what it does after a wait.
        const judge = () => { if (ctx.reads.length) this.checkKnowledge(`${receiver}: ${handler.src}`, ctx, []); ctx.reads = []; };
        this.exec(handler.body, 0, { ...this.live(vars, receiver), ctx, why: `told ${type}`, message: type, by: isModule(model, from) ? from : undefined }, judge);
        judge();
      }
      if (ctx) {
        this.checkKnowledge(line.src, ctx, problems);
        this.checkDriftReads(line.src, from, quoted!.reads);
      } else if (problems.length) this.knowledgeViolations.push({ module: from, rule: line.src, time: this.now, event: this.current!.index, problems });
      then?.();
    });
  }

  /**
   * Who writes it. Of a module for each (`Monitor[site]`), the one whose thing it is: a Telemetry of North is
   * Monitor[North]'s; one that belongs to no site is its maker's.
   */
  private ownerOf(kind: string, field: string, entity?: string): string | undefined {
    const owner = itemFor(this.model, kind, field)?.owner;
    const module = owner === undefined ? undefined : this.model.modules.get(owner);
    if (!module?.per) return module ? owner : undefined;
    const of = entity === undefined ? undefined : this.belongsTo(entity, refersTo(module.per.type));
    if (of) return `${owner}[${of}]`;
    const maker = entity === undefined ? undefined : this.makers.get(entity);
    return maker !== undefined && moduleOf(this.model, maker) === module ? maker : owner;
  }

  /** The thing of this kind (a site) that a thing belongs to: itself, or what its one field of that kind names, a key's first. */
  private belongsTo(id: string, of: string): string | undefined {
    const entity = this.state.get(id);
    if (!entity) return undefined;
    if (isSubtype(this.model, entity.kind, of)) return id;
    const kind = this.model.kinds.get(entity.kind);
    const fields = (kind?.fields ?? []).filter((f) => isSubtype(this.model, refersTo(f.type), of));
    const keys = fields.filter((f) => kind?.per?.includes(f.name));
    const field = keys.length === 1 ? keys[0] : !keys.length && fields.length === 1 ? fields[0] : undefined;
    const value = field && entity.fields[field.name];
    return isRef(value) ? value.ref : undefined;
  }

  /**
   * Could the sender say this? It may name a thing it was told about, brought up first, or looks up
   * (`reads`); and what it says about a thing's recorded facts must be what the record says.
   */
  private judgeTelling(from: string, to: string[], type: string, payload: Record<string, Value>, ctx: Ctx | undefined, problems: string[], made: Set<string>): void {
    const heard = (party: string) => {
      if (!this.heard.has(party)) this.heard.set(party, new Set());
      return this.heard.get(party)!;
    };
    const writes = (id: string) => this.model.kinds.get(this.state.get(id)!.kind)!.fields.some((f) => this.ownerOf(this.state.get(id)!.kind, f.name, id) === from);
    const things = this.things(payload);
    for (const id of things) {
      if (id !== from && this.named.has(id) && !heard(from).has(id) && this.makers.get(id) !== from && !writes(id)) problems.push(`names ${id}, which nobody told ${from} about`);
      this.named.add(id);
      for (const party of [from, ...to]) heard(party).add(id);
    }
    // Sending a whole thing (`order: Order`, not `id Order`), or a list of them, takes reading what is in it; its status is not part of that.
    for (const { name, type: carried } of this.model.messages.get(type)?.fields ?? []) {
      const one = carried.t === 'list' ? carried.of : carried;
      if (one.t !== 'named') continue;
      const value = payload[name];
      for (const item of inside(value)) {
        if (!isRef(item) || !this.state.has(item.ref)) continue;
        const whole = this.state.get(item.ref)!;
        const fields = isCopy(item) ? item.copy : whole.fields;
        // Who is sent a whole thing is told which things it names.
        for (const id of this.things(fields)) for (const party of to) heard(party).add(id);
        for (const field of this.model.kinds.get(whole.kind)?.fields ?? []) {
          if (field.lifecycle) continue;
          const now = fields[field.name] ?? null;
          // A copy is made of the thing itself only where the sender passes on no copy it holds.
          if (ctx && this.fresh.has(item)) ctx.reads.push({ entity: item.ref, kind: whole.kind, field: field.name, value: now });
          for (const party of to) this.told.set(`${party}|${item.ref}.${field.name}`, now);
        }
      }
    }
    // What it says may also be on record with something about that thing (an order's payment), in the
    // message's own domain or in one whose types it uses (`stock: Availability`: the stock count).
    const uses = (this.model.messages.get(type)?.fields ?? []).map((f) => refersTo(f.type)).filter((name) => this.model.types.has(name));
    const domains = [...this.model.domains.values()].filter((d) => d.messages.has(type) || uses.some((name) => d.names.has(name)));
    const records = domains.flatMap((d) => [...d.names]).filter((kind) => this.model.kinds.has(kind)).flatMap((kind) => (things.length && this.subjectOf(type, payload, kind)) || []).filter((id) => this.state.has(id));
    for (const id of new Set([...things, ...records])) {
      const kind = this.model.kinds.get(this.state.get(id)!.kind);
      for (const [name, said] of Object.entries(payload)) {
        const field = kind?.fields.find((f) => f.name === name);
        if (!field || (isRef(said) && !things.includes(id))) continue; // the id that leads to the record says nothing about it
        if (!this.isClaim(id, field.type, name, payload)) continue;
        // Said of the thing it names (a sick leave's last day), not of another record with such a field (the employer's).
        if (!things.includes(id) && things.some((thing) => this.model.kinds.get(this.state.get(thing)!.kind)?.fields.some((f) => f.name === name))) continue;
        // What a line made or changed from this message has, by its line, the value the message says.
        if (!made.has(id)) {
          const kept = this.state.get(id)!.fields[name] ?? null;
          const actual = isMotion(kept) ? this.fitField(id, this.state.get(id)!.kind, name, motionValue(kept.motion, this.now) as Value) : kept;
          if (!sameThing(which(said), which(actual))) problems.push(`says ${id}.${name} is ${this.showField(id, name, said)}; the record says ${this.showField(id, name, actual)}`);
        }
        for (const party of [from, ...to]) this.told.set(`${party}|${id}.${name}`, said);
      }
    }
    // One of a module for each is told of its own things: Monitor[South] is not sent North's activation.
    for (const receiver of to) {
      const key = keyOfParty(this.model, receiver);
      const module = moduleOf(this.model, receiver);
      if (key === undefined || !module?.per) continue;
      for (const id of things) {
        const of = this.belongsTo(id, refersTo(module.per.type));
        if (of !== undefined && of !== key) problems.push(`tells ${receiver} ${type} with ${id}, which is ${of}'s`);
      }
    }
  }

  /**
   * Can a message's field say something about the record's field of the same name? Not when it is what brings the
   * record itself (`version: Doc`, and a Doc has a `version`), or a thing where the record has no such thing.
   */
  private isClaim(id: string, type: TypeRef, name: string, payload: Record<string, Value>): boolean {
    const { [name]: said, ...others } = payload;
    const things = this.things({ [name]: said });
    if (things.includes(id) && !this.things(others).includes(id)) return false;
    let one = type;
    while (one.t === 'optional' || one.t === 'list') one = one.of;
    const kind = plainType(this.model, one) ?? refersTo(one);
    return things.every((thing) => isSubtype(this.model, this.state.get(thing)!.kind, kind));
  }

  /** `Command[BigBattery, 12:45]`, from the values of its key. */
  private keyedName(kind: string, keys: Value[]): string {
    const isTime = (k: number) => plainType(this.model, fieldType(this.model, kind, this.model.kinds.get(kind)!.per![k])!) === 'Time';
    return keyed(kind, keys.map((key, k) => (isInterval(key) ? clockText(key.interval[0]) : isTime(k) && typeof key === 'number' ? clockText(key) : show(key))));
  }

  /** The part of the thing's key that a message with a Dict by it says nothing about: `14:45`. */
  private lacksKey(type: string, payload: Record<string, Value>, kind: string, name: string): string | undefined {
    const def = this.model.messages.get(type);
    for (const key of def ? this.model.kinds.get(kind)?.per ?? [] : []) {
      const dicts = keySource(this.model, def!, kind, key)?.dicts;
      if (!dicts) continue;
      const value = this.state.get(name)?.fields[key] ?? null;
      const text = isInterval(value) ? clockText(value.interval[0]) : show(value);
      if (!dicts.some((field) => { const dict = payload[field] ?? null; return isDict(dict) && text in dict; })) return text;
    }
    return undefined;
  }

  /** The things a message names. */
  private things(payload: Record<string, Value>): string[] {
    return Object.values(payload).flatMap(inside).filter(isRef).map((v) => v.ref).filter((id) => this.state.has(id));
  }

  /**
   * Which `kind` a message is about: one it names, one that thing refers to, or one that refers to them (see `isAbout`).
   * What is known by a key is the one with the values that the message has, even if there is no such thing.
   */
  private subjectOf(type: string, payload: Record<string, Value>, kind: string): string | undefined {
    // A message with a Dict is about each of its keys, not one.
    const of = this.model.messages.get(type);
    if (of && this.model.kinds.get(kind)?.per?.some((key) => keySource(this.model, of, kind, key)?.dicts)) return undefined;
    const named = this.things(payload);
    const per = this.model.kinds.get(kind)?.per;
    const def = this.model.messages.get(type);
    const keys = per && def ? per.map((key): Value => {
      const source = keySource(this.model, def, kind, key);
      if (!source?.of) return (source && payload[key]) ?? null;
      let fields = def.fields;
      let of: string | undefined;
      let at: Value = payload;
      const step = (field: string) => (isObject(at) ? this.recordField(at, of, field, this.latest()) : null);
      for (const field of source.of) {
        at = step(field);
        const type = fields.find((f) => f.name === field)?.type;
        of = type && refersTo(behind(this.model, type));
        const record = of === undefined ? undefined : this.model.types.get(of);
        fields = record?.d === 'type' ? record.fields ?? [] : [];
      }
      if (isCopy(at)) return at.copy[key] ?? null;
      return isRef(at) ? this.state.get(at.ref)?.fields[key] ?? null : step(key);
    }) : [];
    if (keys.length && !keys.includes(null)) return this.keyedName(kind, keys);
    const links = (id: string, but: string[] = []) => {
      const entity = this.state.get(id)!;
      return this.model.kinds.get(entity.kind)!.fields.filter((f) => !but.includes(f.name) && this.model.kinds.has(refersTo(f.type)))
        .map((f) => entity.fields[f.name]).filter(isRef).map((v) => v.ref).filter((ref) => this.state.has(ref));
    };
    const linked = named.flatMap((id) => links(id));
    const direct = [...named, ...linked].find((id) => this.state.get(id)!.kind === kind);
    if (direct) return direct;
    const all = [...this.state].filter(([, entity]) => entity.kind === kind).map(([id]) => id).reverse(); // newest first
    for (const near of [named, linked]) {
      const found = all.find((id) => links(id, per).some((to) => near.includes(to)));
      if (found) return found;
    }
    return undefined;
  }

  /**
   * A message moves the status of the thing it is about, as its lifecycle says: the one thing a message changes
   * by itself. Everything else a story line says. Each thing that moves is a step of its own, right after the message.
   */
  private keep(type: string, payload: Record<string, Value>, parties: string[]): void {
    if (!this.model.messages.has(type)) return;
    const changes: { id: string; owner: string | undefined; part: () => void }[] = [];
    for (const lifecycle of this.model.lifecycles.values()) {
      const moves = lifecycle.transitions.filter((t) => t.on === type);
      const id = moves.length ? this.subjectOf(type, payload, lifecycle.kind) : undefined;
      if (!id || !this.state.has(id)) continue;
      const module = this.ownerOf(lifecycle.kind, lifecycle.field);
      // Many devices say the same thing to different modules: only what the owner hears counts.
      if (module && !parties.includes(module) && this.model.kinds.get(this.state.get(parties[0])?.kind ?? '')?.tag === 'device') continue;
      changes.push({ id, owner: module, part: () => {
        const before = this.state.get(id)!.fields[lifecycle.field] ?? null;
        const move = moves.find((t) => t.from === before);
        // Checked, never repaired: a message in the wrong state still moves it, and the run says so.
        const target = (move ?? moves[0]).to;
        this.transitions.push({
          lifecycle: `${lifecycle.kind}.${lifecycle.field}`, entity: id, from: before, to: target, module, rule: type, time: this.now, event: this.current!.index,
          problems: move ? [] : [`${type} while ${show(before)}; expected ${[...new Set(moves.map((t) => t.from))].join(' or ')}`],
        });
        this.write(id, lifecycle.field, target, module);
      } });
    }
    const { line, file, played, index } = this.current!;
    for (const { id, owner, part } of changes) {
      this.following.push({ meta: { kind: 'change', label: id, module: owner, device: owner ? undefined : parties[0], cause: index, line, file, played }, run: () => {
        const before = this.state.get(id)!.fields;
        const problems = this.transitions.length;
        part();
        if (!this.current!.writes.length && this.transitions.length === problems) return false;
        this.sayChanged(id, [type], before);
      } });
    }
  }

  private staticEval(expr: Expr): Value {
    return this.eval(expr, { view: this.views[this.views.length - 1] ?? { index: 0, time: 0, state: this.state }, prev: this.state, vars: new Map() });
  }

  // ------------------------------------------------------------ events and state

  private schedule(time: number, meta: EventMeta, run: () => void | boolean, crossing = false): void {
    const entry = { time: roundTime(time), seq: this.seq++, run, meta, ...(crossing ? { crossing } : {}) };
    let lo = 0;
    let hi = this.queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const other = this.queue[mid];
      if (other.time < entry.time || (other.time === entry.time && other.seq < entry.seq)) lo = mid + 1;
      else hi = mid;
    }
    this.queue.splice(lo, 0, entry);
  }

  /** Works out the calculated fields again, until none changes (one may use another, also of another thing). */
  /** The calculated fields, in the order of their kinds. */
  private calculatedFields?: { kind: string; field: FieldDecl }[];

  private calculate(): void {
    const fields = this.calculatedFields ??= [...this.model.kinds.values()].flatMap((kind) => kind.fields.filter(isCalculated).map((field) => ({ kind: kind.name, field })));
    if (!fields.length) return;
    // Nothing written, nothing new, the same moment and step: the same state, so the same values. Not while the start is
    // set up, which fills fields in place.
    const unchanged = this.starting ? undefined : this.calculatedAt;
    if (unchanged && unchanged.state === this.state && unchanged.writes === this.writeCount && unchanged.time === this.now && unchanged.size === this.state.size && unchanged.views === this.views.length) return;
    // One that cannot be worked out yet is none, not missing: `if metered == none then …` can ask.
    if (this.state.size !== this.calculatedSize) {
      for (const { kind, field } of fields) for (const [id, entity] of this.state) {
        if (entity.kind === kind && !(field.name in entity.fields)) this.state.set(id, { ...entity, fields: { ...entity.fields, [field.name]: null } });
      }
    }
    const before = new Map<string, Entity>();
    const written = this.current!.writes.length;
    const logged = this.writeLog.length;
    // Every one is worked out; after that, again only those that read what was written after them.
    const workedAt = new Map<string, number>();
    for (let round = 0; ; round++) {
      const seen = this.current!.writes.length;
      for (const { kind, field } of fields) for (const entity of [...this.state.values()]) {
        if (entity.kind !== kind) continue;
        const key = `${entity.id}.${field.name}`;
        const at = workedAt.get(key);
        if (at !== undefined && [...this.worked.get(key)!.reads].every((read) => (this.writtenAt.get(read) ?? 0) <= at)) continue;
        workedAt.set(key, this.writeCount);
        const outer = this.reading;
        const reading: Reading = { reads: new Set<string>(), timed: false };
        this.reading = reading;
        const value = this.workOut(field.init!, entity.id);
        this.reading = outer;
        if (outer) { reading.reads.forEach((read) => outer.reads.add(read)); outer.timed ||= reading.timed; outer.flowing ||= reading.flowing; outer.curved ||= reading.curved; }
        this.worked.set(key, reading);
        if (!before.has(entity.id)) before.set(entity.id, this.state.get(entity.id)!);
        this.write(entity.id, field.name, value);
      }
      if (this.current!.writes.length === seen) break;
      if (round > fields.length * this.state.size) throw new EvalError(`${fields.map((f) => `${f.kind}.${f.field.name}`).join(', ')}: calculated from each other without end`);
    }
    this.calculatedSize = this.state.size;
    this.calculatedAt = { state: this.state, writes: this.writeCount, time: this.now, size: this.state.size, views: this.views.length };
    // Only the outcome is recorded, not the rounds.
    const changed = new Map(this.current!.writes.splice(written).map((w) => [`${w.entity}.${w.field}`, w]));
    this.writeLog.splice(logged);
    for (const { entity: id, field } of changed.values()) {
      const was = before.get(id)!.fields[field] ?? null;
      const after = this.state.get(id)!.fields[field] ?? null;
      if (deepEqual(was, after)) continue;
      this.current!.writes.push({ entity: id, field, before: was, after });
      this.writeLog.push({ index: this.current!.index, entity: id, field, after });
      this.checkFormula(id, field);
    }
  }

  /** The owner of a thing works out its formulas, over what the thing holds and what the owner made. */
  private checkFormula(id: string, name: string): void {
    if (this.starting) return;
    const { kind } = this.state.get(id)!;
    const init = this.model.kinds.get(kind)!.fields.find((f) => f.name === name)?.init;
    const owner = this.makers.get(id) ?? this.ownerOf(kind, name, id);
    const ctx = this.contextOf(owner);
    if (!init || !ctx) return;
    this.workOut(init, id, ctx);
    this.checkKnowledge(`${kind}.${name} = ${init.src}`, ctx, []);
  }

  /**
   * Can the party read this live? It can read what it made, what it writes, and the world (devices, nodes, what
   * is located). Anything else is somebody else's: the party holds a copy it was sent, or only the id.
   */
  private owns(party: string, read: Read): boolean {
    if (read.copy || read.entity === party) return true;
    const maker = this.makers.get(read.entity);
    const owner = this.ownerOf(read.kind, read.field, read.entity);
    if (maker === party || owner === party) return true;
    // Where a thing is, is physical: a device or a person sees it, also of a thing somebody made.
    if (read.field === 'location' && !isModule(this.model, party)) return true;
    // The world: people see it; a module is told it by a device, or keeps a copy of its own (`replica of`).
    if (!this.copied(read.kind)) return !isModule(this.model, party) || read.kind === 'Transit';
    // Nobody's: there from the start, and no module writes it.
    return maker === undefined && owner === undefined;
  }

  /** Whose a thing is, to say so. */
  /** The known issue that covers what `party` reads of somebody else's: by the module, or the kind of person it is. */
  private issueFor(party: string, kind: string, field?: string): string | undefined {
    return issueFor(this.model, party, this.state.get(party)?.kind, kind, field)?.name;
  }

  private silence(issue: string, module: string, fact: string, whose: string, rule: string): void {
    // Once per line: a formula reads again after every event.
    if (this.silenced.some((x) => x.module === module && x.fact === fact && x.rule === rule)) return;
    this.silenced.push({ issue, module, fact, whose, rule, time: this.now, event: this.current!.index });
  }

  private whose(read: Read): string {
    return this.makers.get(read.entity) ?? this.ownerOf(read.kind, read.field, read.entity) ?? (this.copied(read.kind) ? 'somebody else' : 'the world');
  }

  /** None when it cannot be worked out (a number it needs was never given, a misspelled name); the static checks say why. */
  private workOut(e: Expr, self?: string, ctx?: Ctx, told = false): Value {
    try {
      return this.eval(e, { ...this.live(new Map(this.hearing), self), ctx, told });
    } catch (error) {
      if (error instanceof EvalError) return null;
      throw error;
    }
  }

  private commit(): void {
    const event = this.current!;
    this.views.push({ index: event.index, time: event.time, state: new Map(this.state) });
    this.events.push(event);
  }

  private write(id: string, field: string, value: Value, module?: string): void {
    const entity = this.state.get(id);
    if (!entity) throw new Error(`write to unknown ${id}`);
    value = this.fitField(id, entity.kind, field, value);
    const before = entity.fields[field] ?? null;
    if (deepEqual(before, value)) return;
    this.writtenAt.set(`${id}.${field}`, ++this.writeCount);
    this.state.set(id, { ...entity, fields: { ...entity.fields, [field]: value } });
    this.current!.writes.push(module ? { entity: id, field, before, after: value, module } : { entity: id, field, before, after: value });
    this.writeLog.push({ index: this.current!.index, entity: id, field, after: value });
  }

  private latest(): Env {
    const view = this.views[this.views.length - 1];
    return { view, prev: this.judged ?? view.state, vars: new Map() };
  }

  /** Environment for executing inside the current (uncommitted) event. */
  private live(vars = new Map<string, Value>(), self?: string, ctx?: Ctx): Env {
    const view: View = { index: this.current!.index, time: this.now, state: this.state };
    return { view, prev: this.views[this.views.length - 1]?.state ?? this.state, vars, self, ctx };
  }

  // ------------------------------------------------------------ between steps: rates and transitions

  private calculatedOf(kind: string, field: string): FieldDecl | undefined {
    this.calcDecls ??= new Map([...this.model.kinds.values()].map((k) => [k.name, new Map(k.fields.filter(isCalculated).map((f) => [f.name, f]))]));
    return this.calcDecls.get(kind)?.get(field);
  }

  /** A moment between two steps, as it will be if nothing else happens. */
  private probeAt(time: number, self?: string, vars = new Map<string, Value>()): Env {
    return { view: { index: this.views.length, time, state: this.state }, prev: this.state, vars, self, probe: true };
  }

  /** After each step: an `until` whose condition holds now goes on with the step after it, as a step of its own. */
  private reached(): void {
    for (const [id, flowing] of this.flowing) {
      if (this.reaching.has(id) || !this.truthy(this.eval(flowing.step.cond, this.live(flowing.env.vars, id)))) continue;
      this.reaching.add(id);
      this.following.push({ meta: { kind: 'transition', label: `${id}: ${flowing.step.cond.src}`, device: id, cause: this.current?.index }, run: () => {
        this.reaching.delete(id);
        if (this.flowing.get(id) !== flowing) return false;
        this.flowing.delete(id);
        this.current!.label = `${id}: ${this.asIs(flowing.step.cond, this.live(flowing.env.vars, id, flowing.env.ctx))}`;
        flowing.resume();
      } });
    }
  }

  /**
   * The devices in an `until` are worked out together, in steps that are as small as the values need (`dt`), from now
   * until the horizon or until a condition comes true. That moment is found to a microsecond and is a step of its own.
   * Nobody writes these values: no write in the trace.
   */
  private flow(): void {
    const moving: { id: string; body: Step[]; env: Env }[] = [];
    for (const entity of this.state.values()) {
      const flowing = this.flowing.get(entity.id);
      if (flowing) moving.push({ id: entity.id, body: flowing.step.body, env: flowing.env });
    }
    const key = moving.map((m) => `${m.id}:${this.flowing.get(m.id)!.seq}`).join(' ');
    const drawn = this.drawn;
    if (drawn && drawn.key === key && [...drawn.reads].every((read) => (this.writtenAt.get(read) ?? 0) <= drawn.at)) return;
    const gen = ++this.flowGen;
    // What changed in an `until` before stays where it got to.
    for (const entity of [...this.state.values()]) for (const [field, value] of Object.entries(entity.fields)) {
      if (isMotion(value) && value.motion.rate) this.flowWrite(entity.id, field, motionValue(value.motion, this.now));
    }
    if (!moving.length) { this.drawn = { key, reads: new Set(), at: this.writeCount }; return; }
    type Values = Map<string, Record<string, Value>>;
    const start: Values = new Map(moving.map((m) => [m.id, { ...this.state.get(m.id)!.fields }]));
    // One step of dt for all of them, one device after the other.
    const advance = (from: Values, time: number, dt: number): Values => {
      const state = new Map(this.state);
      const next: Values = new Map();
      for (const [id, fields] of from) { const copy = { ...fields }; next.set(id, copy); state.set(id, { ...this.state.get(id)!, fields: copy }); }
      for (const m of moving) this.runMode(m.body, m.id, state, time, dt, new Map([...m.env.vars, ['dt', this.amounts.duration(dt)]]));
      return next;
    };
    const numbers = (values: Values) => [...values].flatMap(([id, fields]) => Object.entries(fields).filter(([, v]) => baseOf(v) !== undefined).map(([f, v]) => [`${id}.${f}`, baseOf(v)!] as [string, number]));
    // A step of dt, and the same in two halves: when they agree, the step is fine, and the halves are made better still.
    const tryStep = (from: Values, time: number, dt: number): { values: Values; error: number } => {
      const whole = advance(from, time, dt);
      const half = advance(from, time, dt / 2);
      const halves = advance(half, time + dt / 2, dt / 2);
      const [was, one, middle] = [new Map(numbers(from)), new Map(numbers(whole)), new Map(numbers(half))];
      let error = 0;
      for (const [id, fields] of halves) for (const [field, value] of Object.entries(fields)) {
        const v = baseOf(value);
        if (v === undefined) continue;
        const k: string = `${id}.${field}`;
        const [a, b, m] = [one.get(k) ?? v, was.get(k) ?? v, middle.get(k) ?? v];
        // Both halves change it alike, and so does the whole step (a ramp that comes to its end in the step does not).
        const diff = Math.max(Math.abs(a - v), Math.abs((m - b) - (v - m)));
        const room = 1e-3 * Math.abs(v - b) + 1e-9 * Math.max(Math.abs(v), Math.abs(b)) + 1e-12;
        error = Math.max(error, diff / room);
        if (Math.abs(a - v) <= room) fields[field] = isAmount(value) ? new Amount(2 * v - a, value.unit, value.measure) : 2 * v - a;
      }
      return { values: halves, error };
    };
    // Which way each `if` goes in the steps, with these values.
    const ways = (values: Values, time: number): string => {
      const outerWays = this.branches;
      this.branches = [];
      try { advance(values, time, 0); return this.branches.join(); } finally { this.branches = outerWays; }
    };
    type Coming = { id: string; label: string; run: () => boolean | void };
    const holdsAt = (values: Values, time: number): Coming | undefined => {
      const state = new Map(this.state);
      for (const [id, fields] of values) state.set(id, { ...this.state.get(id)!, fields });
      for (const entity of state.values()) {
        const id = entity.id;
        const flowing = this.flowing.get(id);
        if (flowing && this.truthy(this.eval(flowing.step.cond, { view: { index: this.views.length, time, state }, prev: state, vars: flowing.env.vars, self: id, probe: true, fresh: true }))) {
          return { id, label: `${id}: ${flowing.step.cond.src}`, run: () => {
            if (this.flowing.get(id) !== flowing) return false;
            this.flowing.delete(id);
            this.current!.label = `${id}: ${this.asIs(flowing.step.cond, this.live(flowing.env.vars, id, flowing.env.ctx))}`;
            flowing.resume();
          } };
        }
      }
      return undefined;
    };
    const outer = this.reading;
    const reading: Reading = { reads: new Set(), timed: false };
    this.reading = reading;
    const times = [this.now];
    const tracks = new Map<string, number[]>(numbers(start).map(([k, v]) => [k, [v]]));
    let [t, values, dt] = [this.now, start, this.until - this.now];
    let found: ({ at: number } & Coming) | undefined;
    try {
      const already = holdsAt(values, t);
      while (t < this.until - 1e-9) {
        dt = Math.min(dt, this.until - t);
        const tried = tryStep(values, t, dt);
        if (tried.error > 1 && dt > 1e-3) { dt /= 2; continue; }
        const coming = already ? undefined : holdsAt(tried.values, t + dt);
        if (coming) {
          // It comes true in this step: when, to a microsecond?
          let [lo, hi, at, which] = [0, dt, tried.values, coming];
          while (hi - lo > 1e-7) {
            const mid = (lo + hi) / 2;
            const there = tryStep(values, t, mid).values;
            const now = holdsAt(there, t + mid);
            if (now) [hi, at, which] = [mid, there, now];
            else lo = mid;
          }
          // To a microsecond: the nearest one if it holds there, else the next one.
          const near = roundTime(t + hi);
          const there = near > t && near < t + hi ? tryStep(values, t, near - t).values : undefined;
          const moment = near >= t + hi || (there && holdsAt(there, near)) ? near : Math.ceil((t + hi) * 1e6) / 1e6;
          [t, values] = [moment, there && moment === near ? there : at];
          times.push(t);
          for (const [k, v] of numbers(values)) tracks.get(k)?.push(v);
          found = { at: t, ...which };
          break;
        }
        // An `if` in the steps that goes the other way within this step (a battery cut at its lowest charge): to the microsecond after it, and on from there.
        if (dt > 2e-6 && ways(values, t) !== ways(tried.values, t + dt)) {
          let [lo, hi] = [0, dt];
          const from = ways(values, t);
          while (hi - lo > 1e-7) {
            const mid = (lo + hi) / 2;
            if (ways(tryStep(values, t, mid).values, t + mid) === from) lo = mid;
            else hi = mid;
          }
          const moment = Math.max(Math.ceil((t + hi) * 1e6) / 1e6, t + 1e-6);
          if (moment < t + dt) {
            [values, t] = [tryStep(values, t, moment - t).values, moment];
            times.push(t);
            for (const [k, v] of numbers(values)) tracks.get(k)?.push(v);
            dt = 1e-3;
            continue;
          }
        }
        [t, values] = [roundTime(t + dt) === roundTime(this.until) ? this.until : t + dt, tried.values];
        times.push(t);
        for (const [k, v] of numbers(values)) tracks.get(k)?.push(v);
        dt *= 2;
      }
    } finally { this.reading = outer; }
    for (const [k, track] of tracks) {
      const dot = k.indexOf('.');
      const [id, field] = [k.slice(0, dot), k.slice(dot + 1)];
      if (track.every((v) => v === track[0])) { this.flowWrite(id, field, track[0]); continue; }
      this.flowWrite(id, field, { motion: { points: track.map((v) => [v, 0] as Point), times: [...times], t0: times[0], t1: times[times.length - 1], scalar: true, rate: true } });
    }
    this.drawn = { key, reads: reading.reads, at: this.writeCount };
    if (found) {
      const { id, label, run } = found;
      this.schedule(found.at, { kind: 'transition', label, device: id, cause: this.current?.index }, () => gen === this.flowGen && run(), true);
    }
  }

  /** An `until`'s steps over dt, on values that nobody else sees yet. */
  private runMode(steps: Step[], self: string, state: State, time: number, dt: number, vars: Map<string, Value>): void {
    for (const step of steps) {
      const env: Env = { view: { index: this.views.length, time, state }, prev: state, vars, self, probe: true, fresh: true };
      if (step.s === 'let') vars = new Map([...vars, [step.name, this.eval(step.value, env)]]);
      else if (step.s === 'if') { const holds = this.truthy(this.eval(step.cond, env)); this.branches?.push(holds); this.runMode(holds ? step.then : step.else, self, state, time, dt, new Map(vars)); }
      else if (step.s === 'call') {
        // One of its actions, done in this dt with what it is given now.
        const action = this.model.kinds.get(state.get(self)!.kind)?.actions.get(step.action);
        if (!action) continue;
        const given = new Map(vars);
        action.params.forEach((param, k) => given.set(param.name, this.amounts.fit(this.eval(step.args[k], env), known(this.model, param.type), `${action.name}(${param.name})`)));
        this.runMode(action.body, self, state, time, dt, given);
      } else if (step.s === 'assign') {
        const field = step.target.k === 'name' ? step.target.name : step.target.k === 'member' && step.target.target.k === 'name' && step.target.target.name === 'self' ? step.target.field : undefined;
        if (!field || !(field in state.get(self)!.fields)) throw new EvalError(`${self}: ${step.src}: the steps of an until change only the device's own values`);
        state.get(self)!.fields[field] = this.fitField(self, state.get(self)!.kind, field, this.eval(step.value, env));
      }
      // Any other step is an error before the run (the model's checkStates), and is not done here.
    }
  }

  /** What changes by itself is not written by anybody: no write in the trace. */
  private flowWrite(id: string, field: string, value: Value): void {
    const entity = this.state.get(id)!;
    value = this.fitField(id, entity.kind, field, value);
    if (deepEqual(entity.fields[field] ?? null, value)) return;
    this.state.set(id, { ...entity, fields: { ...entity.fields, [field]: value } });
    this.writtenAt.set(`${id}.${field}`, ++this.writeCount);
  }

  /**
   * When does a `when` of a device come true, or a constraint break, before the next step? Only for what reads
   * a value that changes in a mode. The moment is found to a microsecond, and is a step of its own.
   */
  private predict(): void {
    if (![...this.worked.values()].some((w) => w.flowing) && ![...this.state.values()].some((e) => Object.values(e.fields).some((v) => isMotion(v) && v.motion.rate))) return;
    const gen = ++this.predictGen;
    const end = Math.min(this.queue.find((entry) => !entry.crossing)?.time ?? this.until, this.until);
    if (end <= this.now) return;
    // The first moment in (now, end] that it is true, if it becomes true there.
    const first = (holds: (time: number) => boolean, curved: boolean): number | undefined => {
      let lo = this.now;
      let hit: number | undefined;
      const candidates: number[] = [];
      if (curved) for (let t = this.now + 60; t < end; t += 60) candidates.push(t);
      candidates.push(end);
      for (const t of candidates) { if (holds(t)) { hit = t; break; } lo = t; }
      if (hit === undefined) return undefined;
      let hi = hit;
      while (hi - lo > 1e-6) { const mid = (lo + hi) / 2; if (holds(mid)) hi = mid; else lo = mid; }
      // The moment to a microsecond: the nearest one, if it is true there.
      const near = roundTime(hi);
      return near >= hi || holds(near) ? near : Math.ceil(hi * 1e6) / 1e6;
    };
    const watch = (look: () => boolean): Reading | undefined => {
      const outer = this.reading;
      const reading: Reading = { reads: new Set(), timed: false };
      this.reading = reading;
      try { return look() ? undefined : reading; } catch { return undefined; } finally { this.reading = outer; }
    };
    for (const constraint of this.model.constraints) {
      if ([...this.open.values()].some((v) => v.constraint === constraint.name)) continue;
      const holds = (time: number) => this.constraintHolds(constraint.formula, this.probeAt(time));
      const reading = watch(() => !holds(this.now));
      if (!reading?.flowing) continue;
      const at = first((time) => !holds(time), Boolean(reading.curved));
      if (at === undefined) continue;
      this.schedule(at, { kind: 'physics', label: `${constraint.name} breaks`, cause: this.current?.index }, () => gen === this.predictGen, true);
    }
  }

  private constraintHolds(f: Expr, env: Env): boolean {
    if (f.k === 'quant' && f.q === 'forall') {
      return this.bound(f, env).every(([, inner]) => (f.where && !this.truthy(this.eval(f.where, inner))) || this.truthy(this.eval(f.body, inner)));
    }
    return this.truthy(this.eval(f, env));
  }

  // ------------------------------------------------------------ after each event: constraints

  private settle(): void {
    this.checkConstraints();
    this.checkMirrors();
    this.judged = this.latest().view.state;
  }

  /** An object lies at a point or on a carrier: a node is only a name for an area. */
  /** `attach part to gripper;`: only where the element is; anywhere else the element closes on nothing, and the rule says so. */
  private attach(step: Extract<Step, { s: 'attach' }>, env: Env, self: string | undefined): void {
    const element = this.eval(step.element, env);
    if (!isRef(element) || this.elements.get(element.ref)?.device !== self) throw new EvalError(`${step.src}: ${step.element.src} is no element of ${self ?? 'anybody'}`);
    const thing = this.eval(step.thing, env);
    if (thing === null) return this.ruleBroken('Attach', element.ref, `${element.ref} closes on nothing: ${step.thing.src} is none`);
    if (!isRef(thing) || !this.model.kinds.get(this.state.get(thing.ref)?.kind ?? '')?.object) throw new EvalError(`${step.src}: ${step.thing.src} is no object; only an object is attached`);
    const apart = distance(this.pointOf(thing, env), this.pointOf(element, env));
    if (apart > 1e-6) return this.ruleBroken('Attach', thing.ref, `${element.ref} closes ${this.show(Math.round(apart * 1000) / 1000)} from ${thing.ref}, and does not take it`);
    // `element tool carries RealPart;`: it holds only those (a vacuum gripper lifts a panel, not a stack).
    const { device, name } = this.elements.get(element.ref)!;
    const holds = this.model.kinds.get(this.state.get(device)!.kind)!.fields.find((f) => f.name === name)?.carries;
    const kind = this.state.get(thing.ref)!.kind;
    if (holds && !holds.some((held) => isSubtype(this.model, kind, held))) return this.ruleBroken('Attach', thing.ref, `${element.ref} closes on ${thing.ref}, a ${kind}, and does not take it: it takes ${holds.join(', ')}`);
    this.write(thing.ref, 'location', element);
    this.calculate();
    // An element the map names is a place (a chariot's deck): taken onto it, the thing has gone there.
    if (this.edges.some((edge) => edge.from === element.ref || edge.to === element.ref)) this.recordHop(thing.ref, self);
    this.current!.label += ` · ${element.ref} takes ${thing.ref}`;
  }

  /** `detach part into spot;`: what the element holds lies where the element is; the rule says when that is not in the spot. */
  private detach(step: Extract<Step, { s: 'detach' }>, env: Env, self: string | undefined, doing?: string): void {
    const thing = this.eval(step.thing, env);
    const on = isRef(thing) ? this.state.get(thing.ref)?.fields.location ?? null : null;
    const of = isRef(on) ? this.elements.get(on.ref) : undefined;
    if (!isRef(thing) || !isRef(on) || !of || of.device !== self) {
      return this.ruleBroken('Detach', isRef(thing) ? thing.ref : self ?? 'world', `${self} puts down ${isRef(thing) ? thing.ref : `${step.thing.src}, which is none`}${isRef(thing) ? ', which it does not hold' : ''}`);
    }
    const at = this.pointOf(on, env);
    // It lies on what is under it and carries it (a stack, a chariot's deck), or else at the point.
    const under = this.underneath(thing.ref, at, env, on.ref);
    this.write(thing.ref, 'location', under ? ref(under) : at);
    this.calculate();
    this.recordHop(thing.ref, self);
    const node = this.nodeAt(at, env);
    // Let go of in a fault, it falls.
    const fault = self && doing !== undefined && this.model.kinds.get(this.state.get(self)!.kind)?.actions.get(doing)?.fault;
    this.current!.label += ` · ${thing.ref} ${fault ? 'falls' : 'put down'}${under ? ` on ${under}` : ''} at ${show(at)}, in ${node ?? 'no node'}`;
    if (!step.into) return;
    const into = this.eval(step.into, env);
    const fits = isRef(into) && (into.ref === under || node === into.ref || (node !== null && this.memberOf.get(node) === into.ref));
    if (!fits) this.ruleBroken('Detach', thing.ref, `${on.ref} puts ${thing.ref} down at ${show(at)}, in ${node ?? 'no node'}, not into ${isRef(into) ? into.ref : show(into)}`);
  }

  /**
   * What a thing put down at a point lies on: an object there that carries its kind (a stack), else an element there
   * that does (a chariot's deck), else nothing. Never the thing itself, nor what lies on it, nor the element that lets go of it.
   */
  private underneath(id: string, at: Point, env: Env, from: string): string | undefined {
    const kind = this.state.get(id)!.kind;
    const takes = (carries: string[] | 'many' | undefined) => carries === 'many' || (carries ?? []).some((name) => name === 'Entity' || isSubtype(this.model, kind, name));
    const onIt = (other: string): boolean => {
      for (let loc = this.state.get(other)?.fields.location ?? null, depth = 0; isRef(loc) && depth < 10; loc = this.state.get(loc.ref)?.fields.location ?? null, depth++) if (loc.ref === id) return true;
      return false;
    };
    const near = (place: Value) => { const p = this.pointOrNone(place, env); return p !== null && distance(p, at) < 1e-6; };
    const object = [...this.state.values()].find((e) => e.id !== id && this.model.kinds.get(e.kind)?.object && takes(this.model.kinds.get(e.kind)!.carries) && !onIt(e.id) && near(ref(e.id)));
    if (object) return object.id;
    for (const [key, { device, name }] of this.elements) {
      const field = this.model.kinds.get(this.state.get(device)!.kind)!.fields.find((f) => f.name === name);
      if (key !== from && takes(field?.carries) && near(ref(key))) return key;
    }
    return undefined;
  }

  /** A rule of the run on what a device does with objects, broken at this moment: reported, and nothing is put right. */
  private ruleBroken(rule: string, key: string, detail: string): void {
    const moment: Moment = { moment: this.current!.index, time: this.now };
    this.violations.push({ constraint: rule, kind: 'physical', key, start: moment, end: moment, detail });
  }

  private notOntoNode(id: string, field: string, value: Value, src: string): void {
    if (field !== 'location' || !this.model.kinds.get(this.state.get(id)?.kind ?? '')?.object) return;
    if (isRef(value) && this.isNode(value.ref)) throw new EvalError(`${src}: ${id} is an object, and lies at a point, or on an element or a carrier; ${value.ref} is a name for an area: point(${value.ref})`);
  }

  private located(state: State): string[] {
    return [...state.values()].filter((e) => isLocated(this.model, e.kind)).map((e) => e.id);
  }

  // ------------------------------------------------------------ steps

  private exec(steps: Step[], start: number, env: Env, done: () => void): void {
    for (let i = start; i < steps.length; i++) {
      const step = steps[i];
      const live = this.live(env.vars, env.self, env.ctx);
      switch (step.s) {
        case 'wait': {
          const d = this.seconds(this.eval(step.over, live));
          this.continueAt(d, env, `${env.self}: waited`, () => this.exec(steps, i + 1, env, done));
          return;
        }
        case 'move': {
          const d = this.seconds(this.eval(step.over, live));
          const target = this.eval(step.target, live);
          if (isRef(target) && this.isLocated(target.ref)) {
            const to = this.eval(step.to, live);
            this.notOntoNode(target.ref, 'location', to, step.src);
            if (!isRef(to) && !(this.model.kinds.get(this.state.get(target.ref)!.kind)?.object && isPoint(to))) throw new EvalError(`${step.src}: destination is not a location`);
            const path = step.along ? (this.eval(step.along, live) as Point[]) : [this.pointOf(target, live), this.pointOf(to, live)];
            if (path.some((p) => !isPoint(p))) throw new EvalError(`${step.src}: no path`);
            const transit = `${env.self ?? 'world'}~${++this.transits}`;
            const before = this.state.get(target.ref)!.fields.location ?? null;
            this.state.set(transit, { id: transit, kind: 'Transit', fields: { device: env.self ? ref(env.self) : null, from: before, to, motion: null } });
            this.write(transit, 'motion', { motion: { points: path, t0: this.now, t1: roundTime(this.now + d) } });
            this.write(target.ref, 'location', ref(transit));
            this.continueAt(d, env, `${target.ref} reaches ${isRef(to) ? to.ref : show(to)}`, () => {
              this.write(target.ref, 'location', to);
              this.recordHop(target.ref, env.self);
              this.exec(steps, i + 1, env, done);
            });
          } else if (typeof target === 'number' || isAmount(target)) {
            const slot = this.lvalue(step.target, live);
            const to = this.eval(step.to, live);
            const [a, b] = this.amounts.compare(target, to, step.src);
            this.write(slot.entity, slot.field, { motion: { points: [[a, 0], [b, 0]], t0: this.now, t1: roundTime(this.now + d), scalar: true } });
            this.continueAt(d, env, `${env.self}.${slot.field} reaches ${this.showField(slot.entity, slot.field, to)}`, () => {
              this.write(slot.entity, slot.field, to);
              this.exec(steps, i + 1, env, done);
            });
          } else if (isRef(target) && this.elements.has(target.ref)) {
            // The steps name points in the world; the element keeps where it is from the base.
            const { device, name } = this.elements.get(target.ref)!;
            const base = this.pointOf(this.state.get(device)!.fields.base ?? null, live);
            const from = this.pointOf(target, live);
            const to = this.pointOf(this.eval(step.to, live), live);
            const offset = (p: Point): Point => [p[0] - base[0], p[1] - base[1]];
            this.write(device, name, { motion: { points: [offset(from), offset(to)], t0: this.now, t1: roundTime(this.now + d) } });
            this.continueAt(d, env, `${target.ref} reaches ${show(to)}`, () => {
              this.write(device, name, offset(to));
              this.exec(steps, i + 1, env, done);
            });
          } else {
            const slot = this.lvalue(step.target, live);
            const from = this.pointOf(target, live);
            const to = this.pointOf(this.eval(step.to, live), live);
            this.write(slot.entity, slot.field, { motion: { points: [from, to], t0: this.now, t1: roundTime(this.now + d) } });
            this.continueAt(d, env, `${env.self}.${slot.field} reaches ${show(to)}`, () => {
              this.write(slot.entity, slot.field, to);
              this.exec(steps, i + 1, env, done);
            });
          }
          return;
        }
        case 'assign': {
          const slot = this.lvalue(step.target, live);
          const value = this.eval(step.value, live);
          this.notOntoNode(slot.entity, slot.field, value, step.src);
          if (isRef(value) && this.elements.has(value.ref) && slot.field === 'location') throw new EvalError(`${step.src}: an object is attached to an element: attach ${step.target.k === 'member' ? step.target.target.src : 'it'} to ${step.value.src};`);
          const written = this.current!.writes.length;
          this.write(slot.entity, slot.field, slot.update(value));
          if (this.current!.writes.length === written) break;
          this.calculate();
          if (slot.field === 'location' && this.isLocated(slot.entity)) this.recordHop(slot.entity, env.self);
          break;
        }
        case 'attach': this.attach(step, live, env.self); break;
        case 'detach': this.detach(step, live, env.self, env.message); break;
        case 'forall': {
          const items = this.items(this.eval(step.source, live), live);
          for (const item of items) {
            const inner = { ...env, vars: new Map([...env.vars, [step.name, item]]) };
            if (step.where && !this.truthy(this.eval(step.where, this.live(inner.vars, env.self, env.ctx)))) continue;
            this.exec(step.body, 0, inner, () => {});
          }
          break;
        }
        case 'let': {
          env = { ...env, vars: new Map([...env.vars, [step.name, this.eval(step.value, live)]]) };
          break;
        }
        case 'if': {
          const yes = this.truthy(this.eval(step.cond, live));
          const branch = yes ? step.then : step.else;
          const after = env;
          const why = `${yes ? '' : 'not '}${this.asIs(step.cond, live)}`;
          // After a message, what it was told and the condition; after an `until`, what held there; else the condition.
          this.exec(branch, 0, { ...env, why: env.message && env.why ? `${env.why}, ${why}` : env.held && env.why ? env.why : why }, () => this.exec(steps, i + 1, after, done));
          return;
        }
        case 'until': {
          // Its steps are done every dt between the steps of the run, until the condition holds; then the next step is done.
          if (!env.self || this.truthy(this.eval(step.cond, live))) break;
          const self = env.self;
          this.flowing.set(self, { step, env, seq: ++this.flowSeq, resume: () => this.exec(steps, i + 1, { ...env, held: true, why: this.asIs(step.cond, this.live(env.vars, self, env.ctx)) }, done) });
          return;
        }
        case 'call': {
          // The device does the steps of one of its actions, with what it is given as it is now.
          const action = env.self ? this.model.kinds.get(this.state.get(env.self)!.kind)?.actions.get(step.action) : undefined;
          if (!action) break;
          const vars = new Map(env.vars);
          action.params.forEach((param, k) => vars.set(param.name, this.amounts.fit(this.eval(step.args[k], live), known(this.model, param.type), `${action.name}(${param.name})`)));
          this.exec(action.body, 0, { ...env, vars }, () => this.exec(steps, i + 1, env, done));
          return;
        }
        case 'go': {
          // What it was doing ends here: the steps after this one are not done.
          if (env.self) this.enter(env.self, step.state, step.args.map((arg) => this.eval(arg, live)), env.why ?? step.src, env.by, env.message === undefined);
          return;
        }
      }
    }
    done();
  }

  /**
   * What a new thing has before its line gives it anything: its key, its defaults, and what is calculated from them
   * (`np: self.traded`). Nobody else sees it yet: the calculated fields of other things stay as they are.
   */
  private beginning({ name, kind, fields: given }: NewLine['instance']): Record<string, Value> {
    const def = this.model.kinds.get(kind);
    const fields: Record<string, Value> = {};
    for (const field of def?.fields ?? []) {
      const key = def!.per?.includes(field.name) ? given.find((f) => f.name === field.name) : undefined;
      fields[field.name] = key ? this.workOut(key.value) : null;
    }
    return this.workedFrom(name, kind, fields);
  }

  /** The fields of a new thing, with its defaults and calculated fields worked out from the others. `given`: those that keep their value. */
  private workedFrom(name: string, kind: string, start: Record<string, Value>, given: string[] = []): Record<string, Value> {
    const fields = { ...start };
    const worked = (this.model.kinds.get(kind)?.fields ?? []).filter((field) => field.init && !given.includes(field.name));
    const world = this.state;
    // One may use another, in any order.
    for (let round = 0, changed = true; changed && round <= worked.length; round++) {
      changed = false;
      for (const field of worked) {
        this.state = new Map(world).set(name, { id: name, kind, fields: { ...fields } });
        const value = this.workOut(field.init!, name);
        if (deepEqual(value, fields[field.name])) continue;
        fields[field.name] = value;
        changed = true;
      }
    }
    this.state = world;
    return fields;
  }

  /** Something new comes into being with the values it was given; the rest start at their defaults. `own`: what its values can use of itself (`beginning`). */
  private create(instance: NewLine['instance'], own: Record<string, Value>, ctx?: Ctx): void {
    const { name } = instance;
    const kind = this.model.kinds.get(instance.kind);
    if (!kind) throw new EvalError(`${name}: unknown kind ${instance.kind}`);
    const heard = this.hearing;
    this.hearing = new Map<string, Value>([['self', own], ...heard]);
    const values = instance.fields.map((f) => [f.name, this.givenTo(fieldType(this.model, kind.name, f.name), f.value, undefined, ctx)] as const);
    this.hearing = heard;
    const location = instance.in ? this.laidAt(kind.name, this.workOut(instance.in), this.latest()) : null;
    this.order.set(name, this.order.size);
    this.state.set(name, { id: name, kind: kind.name, fields: {} });
    if (kind.located) this.write(name, 'location', location);
    for (const [field, value] of values) this.write(name, field, value);
    const all = this.workedFrom(name, kind.name, this.state.get(name)!.fields, values.map(([field]) => field));
    for (const field of kind.fields) {
      if (isCalculated(field) || values.some(([given]) => given === field.name)) continue;
      this.write(name, field.name, all[field.name] ?? null);
    }
    if (kind.located && this.nodeOf(location)) this.lastAt.set(name, location);
  }

  private continueAt(d: number, env: Env, label: string, run: () => void): void {
    const device = env.self ?? '';
    const aborted = this.aborted.get(device);
    this.schedule(this.now + d, { kind: 'action', label, device: env.self, module: env.ctx?.module, cause: this.current?.index }, () => {
      if (this.aborted.get(device) !== aborted) return false;
      run();
    });
  }

  /** What the device does ends here, and whatever it was moving stays where it has got to. */
  private abort(device: string): void {
    this.aborted.set(device, (this.aborted.get(device) ?? 0) + 1);
    this.flowing.delete(device);
    for (const entity of [...this.state.values()]) {
      const transit = entity.kind === 'Transit' && sameThing(entity.fields.device, ref(device));
      if (entity.id !== device && !transit) continue;
      for (const [field, value] of Object.entries(entity.fields)) {
        if (isMotion(value) && value.motion.t1 > this.now) this.write(entity.id, field, motionValue(value.motion, this.now));
      }
    }
  }

  /** What a device did is over; a story that waits for it goes on. */
  private finishAction(record: ActionRecord): void {
    if (!record.end) record.end = { moment: this.current!.index, time: this.now };
    const then = this.ends.get(record.id);
    this.ends.delete(record.id);
    then?.();
  }

  /**
   * The device goes into a state: what it did in the one before ends (what it moved stays where it has got to), a story that
   * waits for it to stop doing that goes on, and it does the steps of the new one.
   */
  private enter(device: string, name: string, args: Value[], why: string, module?: string, byItself = false): void {
    const entity = this.state.get(device)!;
    const kind = this.model.kinds.get(entity.kind)!;
    const state = kind.states.get(name);
    // The checks before the run say that there is none.
    if (!state) return;
    const was = entity.fields.mode;
    // Told to go where it is, it stays, and goes on with what it does there.
    if (was === name) return;
    // A module expects what it does there: told to go there, or told something there.
    const expected = this.toldThere.has(device);
    this.toldThere.delete(device);
    if (!byItself) this.toldThere.add(device);
    this.abort(device);
    for (const action of this.actions) if (action.device === device && !action.end) this.finishAction(action);
    this.leftAt.set(`${device}|${show(was ?? null)}`, this.now);
    this.write(device, 'mode', name);
    this.since.set(device, { time: this.now, why });
    // The trace says it on the row of what made it go there.
    this.current!.label += ` · ${device} is ${name}`;
    const vars = new Map<string, Value>();
    state.params.forEach((param, k) => vars.set(param.name, this.amounts.fit(args[k] ?? null, known(this.model, param.type), `${name}(${param.name})`)));
    const record: ActionRecord = {
      id: this.actions.length, kind: kind.name, action: name, device, args: Object.fromEntries(vars), module,
      start: { moment: this.current!.index, time: this.now },
    };
    this.actions.push(record);
    const waiting = this.tellings.filter((telling) => {
      const line = telling.story.lines[telling.next];
      return telling.waiting && line?.l === 'does' && line.device === device && line.state === was;
    });
    // Going into a state says it, with the values it was given there, and its own.
    const fields = this.model.messages.get(name)?.fields;
    const heard = fields ? this.say(device, name, Object.fromEntries(fields.map((f) => [f.name, vars.has(f.name) ? vars.get(f.name)! : this.state.get(device)!.fields[f.name] ?? null]))) : false;
    // It stops doing what it was told by itself, and no story waits for it: whoever told it does not know.
    if (byItself && expected && !waiting.length && !heard && !this.waitedOn(device)) this.transitions.push({
      lifecycle: `${kind.name}.mode`, entity: device, from: was ?? null, to: name, time: this.now, event: this.current!.index,
      problems: [`goes there by itself (${why}), and no story waits for it (${device} does ${show(was ?? null)}${fields ? `, or ${device} -> ${name} -> …` : ''})`],
    });
    for (const telling of waiting) this.afterLine(telling, this.now);
    const ctx: Ctx = { module: device, reads: [] };
    const judge = () => { if (ctx.reads.length) this.checkKnowledge(`${device}: in ${name}`, ctx, []); ctx.reads = []; };
    this.exec(state.body, 0, { ...this.live(vars, device), ctx }, judge);
    judge();
  }

  /** ` since 8:00:03: part.weight > payload (40 kg > 25 kg)`: since when a device is in its state, and why. */
  private sinceText(device: string): string {
    const since = this.since.get(device);
    return since ? ` since ${clockText(since.time)}: ${since.why}` : '';
  }

  /** `part.weight > payload (40 kg > 25 kg)`: a condition, with the values it was worked out from. */
  private asIs(cond: Expr, env: Env): string {
    // Of `a or b`, the one that holds.
    if (cond.k === 'binary' && cond.op === 'or') {
      const side = [cond.left, cond.right].find((part) => this.truthy(this.eval(part, env)));
      if (side) return this.asIs(side, env);
    }
    if (cond.k === 'binary' && cond.op === 'and') return `${this.asIs(cond.left, env)} and ${this.asIs(cond.right, env)}`;
    // A calculated field of its own says what it is worked out from: `drained: charge <= lowest (…)`.
    if (cond.k === 'name' && env.self && !env.vars.has(cond.name)) {
      const field = this.model.kinds.get(this.state.get(env.self)?.kind ?? '')?.fields.find((f) => f.name === cond.name);
      if (field && !field.state && field.init) return `${cond.name}: ${this.asIs(field.init, env)}`;
    }
    if (cond.k === 'binary' && ['==', '!=', '<', '<=', '>', '>='].includes(cond.op)) {
      const [left, right] = this.showBoth(cond.left, cond.right, env);
      return `${cond.src} (${left} ${cond.op} ${right})`;
    }
    return cond.src;
  }

  /** A device or a person does one of its actions unasked. Whether it is done at once; else `then` comes when it is. */
  private command(device: string, action: string, args: Value[], then?: () => void): boolean {
    const kind = this.model.kinds.get(this.state.get(device)!.kind)!;
    const decl = kind.actions.get(action);
    if (!decl) throw new EvalError(`${device} (${kind.name}) has no action ${action}`);
    const vars = new Map<string, Value>();
    decl.params.forEach((param, k) => vars.set(param.name, this.amounts.fit(args[k] ?? null, known(this.model, param.type), `${action}(${param.name})`)));
    const record: ActionRecord = {
      id: this.actions.length, kind: kind.name, action, device, args: Object.fromEntries(vars),
      start: { moment: this.current!.index, time: this.now },
    };
    this.actions.push(record);
    // Its reads are judged like anybody's: what it does at once, and then what it does after each wait.
    const ctx: Ctx = { module: device, reads: [] };
    const judge = () => { if (ctx.reads.length) this.checkKnowledge(`${device}.${action}`, ctx, []); ctx.reads = []; };
    this.exec(decl.body, 0, { ...this.live(vars, device), ctx, why: `${device} does ${action}`, message: action }, () => {
      this.finishAction(record);
      judge();
      if (decl.fault) this.findsOut(device, action, vars);
    });
    judge();
    if (record.end) return true;
    if (then) this.ends.set(record.id, then);
    return false;
  }

  /** After a fault has done what it does, the device's `on` for it, in its state or else on the device: how it finds out. Without one it never does. */
  private findsOut(device: string, fault: string, given: Map<string, Value>): void {
    const kind = this.model.kinds.get(this.state.get(device)!.kind)!;
    const now = kind.states.size ? String(this.state.get(device)!.fields.mode) : undefined;
    const handler = (now === undefined ? undefined : kind.states.get(now)?.handlers.find((h) => h.message === fault)) ?? kind.handlers.get(fault);
    if (!handler) return;
    const params = kind.actions.get(fault)!.params;
    const vars = new Map(handler.params.map((param, k) => [param, given.get(params[k]?.name) ?? null] as [string, Value]));
    const ctx: Ctx = { module: device, reads: [] };
    const judge = () => { if (ctx.reads.length) this.checkKnowledge(`${device}: ${handler.src}`, ctx, []); ctx.reads = []; };
    this.exec(handler.body, 0, { ...this.live(vars, device), ctx, why: `found out ${fault}`, message: fault }, judge);
    judge();
  }

  private lvalue(expr: Expr, env: Env): { entity: string; field: string; update: (value: Value) => Value } {
    if (expr.k === 'name' && env.self && this.hasField(env.self, expr.name)) {
      return { entity: env.self, field: expr.name, update: (v) => v };
    }
    if (expr.k === 'member') {
      const target = this.eval(expr.target, env);
      if (!isRef(target) || !this.state.has(target.ref)) throw new EvalError(`cannot assign ${expr.src}`);
      return { entity: target.ref, field: expr.field, update: (v) => v };
    }
    if (expr.k === 'index') {
      const base = this.lvalue(expr.target, env);
      const key = this.eval(expr.index, env);
      const current = this.state.get(base.entity)!.fields[base.field];
      return {
        ...base,
        update: (v) => {
          if (Array.isArray(current) && typeof key === 'number') return current.map((x, k) => (k === key ? v : x));
          return base.update({ ...(isObject(current) ? current : {}), [this.dictKey(key, expr.index)]: v });
        },
      };
    }
    throw new EvalError(`cannot assign ${expr.src}`);
  }

  private hasField(id: string, field: string): boolean {
    const entity = this.state.get(id);
    return Boolean(entity && field in entity.fields);
  }

  private isLocated(id: string): boolean {
    const entity = this.state.get(id);
    return Boolean(entity && isLocated(this.model, entity.kind));
  }

  // ------------------------------------------------------------ constraints

  private checkConstraints(): void {
    const env = this.latest();
    for (const constraint of this.model.constraints) {
      const key = `constraint ${constraint.name}`;
      const reading: Reading = { reads: new Set<string>(), timed: false };
      this.reading = reading;
      const breaches = new Map<string, string>();
      try {
        const f = constraint.formula;
        if (f.k === 'quant' && f.q === 'forall') {
          for (const [item, inner] of this.bound(f, env)) {
            if (f.where && !this.truthy(this.eval(f.where, inner))) continue;
            if (!this.truthy(this.eval(f.body, inner))) breaches.set(f.place ? String(inner.vars.get(f.place)) : label(item), this.explain(f.body, inner));
          }
        } else if (!this.truthy(this.eval(f, env))) breaches.set('global', this.explain(f, env));
      } catch (error) {
        breaches.set('error', `cannot evaluate: ${(error as Error).message}`);
      }
      this.reading = undefined;
      this.worked.set(key, reading);
      const moment: Moment = { moment: env.view.index, time: env.view.time };
      for (const [key, detail] of breaches) {
        const id = `${constraint.name}/${key}`;
        if (this.open.has(id)) continue;
        const violation: Violation = { constraint: constraint.name, kind: constraint.kind, key, start: moment, detail };
        this.open.set(id, violation);
        this.violations.push(violation);
      }
      for (const [id, violation] of this.open) {
        if (violation.constraint === constraint.name && !breaches.has(violation.key)) {
          violation.end = moment;
          this.open.delete(id);
        }
      }
    }
  }

  private show(v: Value): string {
    return show(v, this.model.keyFields);
  }

  /** A value with the unit of the field it is in. */
  private showField(id: string, field: string, v: Value, places?: number): string {
    return showField(this.model, this.state.get(id)?.kind, field, v, places);
  }

  /** What an expression gives, in its unit; a plain 0 or nothing known about it takes that of `beside`. */
  private showValue(e: Expr, env: Env, beside?: Expr, places = 3): string {
    const { measures } = this.model;
    const own = measures.get(e);
    const other = beside && measures.get(beside);
    return showAs(this.model, this.eval(e, env), !own || ('quantity' in own && own.quantity.zero) ? other ?? own : own, places);
  }

  /** Both sides of a comparison, to as many places as it takes for values that differ not to show the same. */
  private showBoth(left: Expr, right: Expr, env: Env): [string, string] {
    const shown = (places: number): [string, string] => [this.showValue(left, env, right, places), this.showValue(right, env, left, places)];
    const numbers = (v: Value) => (isSpan(v) ? v.span : [v]).map((x) => baseOf(x) ?? (typeof x === 'number' ? x : undefined));
    const [a, b] = [numbers(this.eval(left, env)), numbers(this.eval(right, env))];
    const words = (text: string) => text.split(/ \.\. /);
    for (let places = 3; places < 9; places++) {
      const [x, y] = shown(places);
      const [xs, ys] = [words(x), words(y)];
      const alike = xs.some((one, i) => ys.some((other, j) => one === other && a[i] !== undefined && b[j] !== undefined && a[i] !== b[j]));
      if (!alike) return [x, y];
    }
    return shown(9);
  }

  private explain(e: Expr, env: Env): string {
    try {
      switch (e.k) {
        case 'binary': {
          if (e.op === 'and') {
            const failing = [e.left, e.right].find((x) => !this.truthy(this.eval(x, env)));
            return failing ? this.explain(failing, env) : `${e.src} is false`;
          }
          if (e.op === '=>') return this.explain(e.right, env);
          if (e.op === 'or') return `${this.explain(e.left, env)}; ${this.explain(e.right, env)}`;
          const [a, b] = [this.eval(e.left, env), this.eval(e.right, env)];
          if (e.op === '==' && isDict(a) && isDict(b)) {
            const type = this.model.measures.get(e.left) ?? this.model.measures.get(e.right);
            const said = (v: Value | undefined) => showAs(this.model, v ?? null, type && 'map' in type ? type.map : undefined);
            const keys = unlike(a, b);
            return `${e.src}: ${keys.slice(0, 5).map((key) => `at ${key}, ${said(a[key])} and ${said(b[key])}`).join('; ')}${keys.length > 5 ? `; and ${keys.length - 5} more` : ''}`;
          }
          const [left, right] = this.showBoth(e.left, e.right, env);
          return `${e.src}: ${left} ${e.op} ${right} is false`;
        }
        case 'quant': {
          if (e.q === 'exists') return `no ${e.name} in ${e.source.src} satisfies ${e.body.src}`;
          for (const [item, inner] of this.bound(e, env)) {
            if (e.where && !this.truthy(this.eval(e.where, inner))) continue;
            if (!this.truthy(this.eval(e.body, inner))) return `${e.place ? `${e.place} = ${show(inner.vars.get(e.place)!)}` : `${e.name} = ${label(item)}`}: ${this.explain(e.body, inner)}`;
          }
          return `${e.src} is false`;
        }
        case 'let':
          return this.explain(e.body, this.withLet(e, env));
        case 'is':
          return `${e.e.src} = ${this.show(this.eval(e.e, env))} is not ${e.type}`;
        case 'call':
          return `${e.src} is false`;
        default:
          return `${e.src} is false`;
      }
    } catch (error) {
      return `${e.src}: ${(error as Error).message}`;
    }
  }

  // ------------------------------------------------------------ copies and drift

  /** After each event: compare every replica with the world; open and close drifts. */
  private checkMirrors(): void {
    const env = this.latest();
    const moment: Moment = { moment: env.view.index, time: env.view.time };
    const current = new Map<string, Omit<Drift, 'start'>>();
    for (const entity of env.view.state.values()) {
      for (const field of this.model.kinds.get(entity.kind)?.fields ?? []) {
        if (!field.replicaOf) continue;
        const value = entity.fields[field.name] ?? null;
        const compare = (believed: Value, actual: Value, key?: string) => {
          if (believed === null || this.agrees(believed, actual, env.view.state)) return;
          current.set(`${entity.id}.${field.name}[${key ?? ''}]`, { entity: entity.id, field: field.name, key, believed, actual });
        };
        const world = (key?: string) => {
          const vars = new Map<string, Value>(key === undefined ? [] : [['key', ref(key)]]);
          return this.eval(field.replicaOf!, { ...env, vars, self: entity.id, ctx: undefined });
        };
        if (field.type.t === 'dict' && isObject(value) && !isRef(value)) {
          for (const [key, believed] of Object.entries(value)) compare(believed, world(key), key);
        } else compare(value, world());
      }
    }
    for (const [id, drift] of current) {
      this.driftNow.set(id, drift.actual);
      const open = this.openDrifts.get(id);
      // One drift while the copy keeps the same wrong value; `actual` is where the world first differed.
      if (open && deepEqual(open.believed, drift.believed)) continue;
      if (open) open.end = moment;
      const next: Drift = { ...drift, start: moment };
      this.openDrifts.set(id, next);
      this.drifts.push(next);
    }
    for (const [id, open] of this.openDrifts) {
      if (current.has(id)) continue;
      open.end = moment;
      this.openDrifts.delete(id);
      this.driftNow.delete(id);
      // A copy kept by the signal of the same change (put down, then told) never disagreed for any
      // time; it is not a drift unless a decision read it in between.
      if (open.end.time === open.start.time && !open.read) this.drifts.splice(this.drifts.indexOf(open), 1);
    }
  }

  /**
   * Does a copy agree with the world? Equal values agree. A copy cannot see inside a move: while a
   * device moves a thing (a transit, or the thing carried by it or by one of its elements), believing where the move started or
   * where it goes agrees, and so does believing the device itself.
   */
  private agrees(believed: Value, actual: Value, state: State): boolean {
    if (deepEqual(believed, actual)) return true;
    if (!isRef(actual)) return false;
    // Held by an element (`WarehouseRobot1.tool`): carried by its device.
    const element = this.elements.get(actual.ref);
    const holder = state.get(element ? element.device : actual.ref);
    if (!holder) return false;
    if (holder.kind === 'Transit') {
      const { device, from, to } = holder.fields;
      return [device, from, to].some((v) => v != null && deepEqual(v, believed));
    }
    if (this.model.kinds.get(holder.kind)?.tag !== 'device') return false;
    const running = this.actions.filter((a) => a.device === holder.id && !a.end);
    return running.some((a) => Object.values(a.args).some((v) => deepEqual(v, believed)));
  }

  /** A module used a copy that was wrong: record what it believed and what was so. */
  private checkDriftReads(src: string, module: string, reads: Read[]): void {
    const drifts: string[] = [];
    for (const read of reads) if (!read.copy) for (const [id, open] of this.openDrifts) {
      if (open.entity !== read.entity || open.field !== read.field) continue;
      if (read.key !== undefined && open.key !== undefined && read.key !== open.key) continue;
      open.read = true;
      const text = `${open.entity}.${open.field}${open.key ? `[${open.key}]` : ''} = ${this.showField(open.entity, open.field, open.believed)}, modelled world: ${this.showField(open.entity, open.field, this.driftNow.get(id) ?? open.actual)}`;
      if (!drifts.includes(text)) drifts.push(text);
    }
    if (drifts.length) this.driftDecisions.push({ module, rule: src, time: this.now, event: this.current!.index, drifts });
  }

  // ------------------------------------------------------------ knowledge checks

  private checkKnowledge(src: string, ctx: Ctx, problems: string[]): void {
    const { model } = this;
    const holds = (name: string, read: Read) => {
      const fact = model.data.get(name)?.fact;
      return Boolean(fact && isSubtype(model, read.kind, fact.kind) && (!fact.field || fact.field === read.field));
    };
    const module = isModule(model, ctx.module);
    // What a module for each uses is counted for the module: what it knows is the same for each.
    const user = partyOf(model, ctx.module);
    const used = this.usage.used.get(user) ?? new Map<string, Set<string>>();
    if (module) this.usage.used.set(user, used);
    const errors: string[] = [];
    for (const read of ctx.reads) {
      const own = this.owns(ctx.module, read);
      const item = [...model.data.keys()].find((name) => holds(name, read));
      const fact = `${read.kind}.${read.field}${read.field === 'location' ? ` = ${show(read.value)}` : ''}`;
      const issue = own ? undefined : this.issueFor(ctx.module, read.kind, read.field);
      if (module) {
        const reads = (this.current!.reads ??= []);
        if (!reads.some((r) => r.item === item && r.fact === fact && r.module === ctx.module)) reads.push({ item, fact, outside: !own, module: ctx.module, ...(issue ? { issue } : {}) });
      }
      if (issue) { this.silence(issue, ctx.module, `${read.kind}.${read.field}`, this.whose(read), src); continue; }
      if (!own) {
        // Once each, by kind: a formula reads it again after every event, and for every thing.
        const key = `${ctx.module}|${read.kind}.${read.field}`;
        if (this.notOwn.has(key)) continue;
        this.notOwn.add(key);
        const things = ctx.reads.filter((r) => r.kind === read.kind && r.field === read.field && !this.owns(ctx.module, r)).map((r) => r.entity);
        const one = things.length === 1 ? `${read.entity}.${read.field} = ${this.showField(read.entity, read.field, read.value)}` : `${read.field} of ${[...new Set(things)].join(', ')}`;
        const whose = this.whose(read);
        errors.push(whose === 'the world' ? `reads ${one}, which is the world: a device tells it` : `reads ${one}, which is ${whose}'s: it is sent a copy, or asks`);
        continue;
      }
      // What it writes, by the data it names; a copy it holds or was sent, by its kind.
      const by = item ?? (read.copy ? read.kind : undefined);
      if (module && by) {
        if (!used.has(by)) used.set(by, new Set());
        used.get(by)!.add(fact);
      }
    }
    if (ctx.gaps?.length) { problems.push(...ctx.gaps.map((gap) => `uses ${gap}`)); ctx.gaps = []; }
    if (problems.length) this.knowledgeViolations.push({ module: ctx.module, rule: src, time: this.now, event: this.current!.index, problems: [...new Set(problems)] });
    if (errors.length) this.knowledgeViolations.push({ module: ctx.module, rule: src, time: this.now, event: this.current!.index, problems: [...new Set(errors)], kind: 'reads' });
  }

  // ------------------------------------------------------------ evaluation

  private truthy(v: Value): boolean {
    return v !== null && v !== false && v !== undefined;
  }

  /** A plain number: a place in a list, or what `floor` is taken of. */
  private num(v: Value): number {
    if (isAmount(v)) throw new UnitError(`expected a number, got ${show(v)}`);
    if (typeof v !== 'number') throw new EvalError(`expected a number, got ${show(v)}`);
    return v;
  }

  /** A moment or a length of time, for the clock of the run. */
  private seconds(v: Value): number {
    const n = baseOf(v);
    if (n === undefined) throw new EvalError(`expected a time, got ${show(v)}`);
    return n;
  }

  /** What a field of a kind is: its unit, for what is put in it. */
  private knownOf(kind: string, field: string): Known {
    const key = `${kind}.${field}`;
    if (!this.knownFields.has(key)) this.knownFields.set(key, kind === 'Transit' ? undefined : knownField(this.model, kind, field));
    return this.knownFields.get(key);
  }

  /** A value put in a field takes the field's unit; one that measures something else stops the run. */
  private fitField(id: string, kind: string, field: string, value: Value): Value {
    const as = this.knownOf(kind, field);
    return as ? this.amounts.fit(value, as, `${id}.${field}`) : value;
  }

  private items(v: Value, env?: Env): Value[] {
    if (Array.isArray(v)) return v;
    if (isKind(v)) {
      return [...(env?.view.state ?? this.views[this.views.length - 1]?.state ?? this.state).values()]
        .filter((e) => isSubtype(this.model, e.kind, v.kindOf))
        .sort((a, b) => (this.order.get(a.id) ?? 0) - (this.order.get(b.id) ?? 0))
        .map((e) => ref(e.id));
    }
    if (isObject(v) && !isRef(v)) return Object.values(v);
    if (v === null) return [];
    throw new EvalError(`cannot iterate ${show(v)}`);
  }

  private read(env: Env, id: string, field: string): Value {
    const sub = this.deviceNodes.get(`${id}.${field}`) ?? this.elements.get(`${id}.${field}`);
    if (sub) return ref(`${id}.${field}`);
    const entity = env.view.state.get(id);
    this.reading?.reads.add(`${id}.${field}`);
    if (!entity) return null;
    let value = entity.fields[field] ?? null;
    if (field === 'location' && this.model.kinds.get(entity.kind)?.object) value = this.placeOf(value, env);
    else if (isMotion(value)) {
      if (this.reading) {
        this.reading.timed = true;
        if (value.motion.rate) this.reading.flowing = true;
        if (value.motion.times) this.reading.curved = true;
      }
      value = this.fitField(id, entity.kind, field, motionValue(value.motion, env.view.time) as Value);
    } else if (env.fresh) {
      // Worked out in small steps: what is calculated is worked out again, for that moment.
      const decl = this.calculatedOf(entity.kind, field);
      if (decl?.init) value = this.eval(decl.init, { view: env.view, prev: env.prev, vars: new Map(), self: id, probe: true, fresh: true });
    } else if (this.reading || env.probe) {
      // Calculated from what changes in a mode: between steps it is worked out for that moment.
      const worked = this.worked.get(`${id}.${field}`);
      if (worked?.flowing) {
        if (this.reading) { this.reading.timed = true; this.reading.flowing = true; this.reading.curved ||= worked.curved; }
        const decl = env.probe ? this.calculatedOf(entity.kind, field) : undefined;
        if (decl?.init) value = this.eval(decl.init, { view: env.view, prev: env.prev, vars: new Map(), self: id, probe: true });
      }
    }
    if (env.ctx && entity.kind !== 'Transit') env.ctx.reads.push({ entity: id, kind: entity.kind, field, value });
    if (this.using) {
      // A thing that is worked on (`Look.trades`) holds copies that have to be current; a calculated field uses what it is calculated from.
      if (this.working.has(`${entity.kind}.${field}`)) this.mustBeCurrent(value, id);
      const decl = this.calculatedOf(entity.kind, field);
      if (decl?.init) this.useOf(decl.init, id, env);
    }
    return value;
  }

  /** Works out a calculated field again, only to see which copies it uses. */
  private useOf(init: Expr, self: string, env: Env): void {
    const { reading, branches, nothing } = this;
    this.nothing = [];
    this.reading = undefined;
    this.branches = undefined;
    try {
      this.eval(init, { view: env.view, prev: env.prev, vars: new Map(), self });
    } catch (error) {
      if (!(error instanceof EvalError)) throw error;
    } finally {
      this.reading = reading;
      this.branches = branches;
      this.nothing = nothing;
    }
  }

  /** A line works something out with a value that is none. What a copy or a calculated field works out says so itself, by its type. */
  private none(value: Value, e: Expr, env: Env): void {
    // Worked out itself: what it was missing is said already.
    if (!this.using || value !== null || env.copy || env.record || (e.k === 'binary' && ['+', '-', '*', '/'].includes(e.op) && this.nothing.length)) return;
    this.nothing.push(e.src);
  }

  private resolve(name: string, env: Env): Value {
    if (env.vars.has(name)) return env.vars.get(name)!;
    if (env.copy && name !== 'self') {
      const field = this.model.kinds.get(this.state.get(env.copy.ref)?.kind ?? '')?.fields.find((f) => f.name === name);
      if (field) return this.copyField(env.copy, field.name, env);
    }
    if (name === 'self' && env.copy) return env.copy;
    if (env.record && !env.copy && !env.self) {
      if (name === 'self') return env.record.value;
      const type = this.model.types.get(env.record.of);
      if (type?.d === 'type' && type.fields?.some((f) => f.name === name)) {
        const value = this.recordField(env.record.value, env.record.of, name, env);
        this.mustBeCurrent(value, '');
        return value;
      }
    }
    if (name === 'self' && env.self) return ref(env.self);
    if (env.self) {
      if (this.elements.has(`${env.self}.${name}`)) return ref(`${env.self}.${name}`);
      const self = env.view.state.get(env.self);
      if (self && !env.told && (name in self.fields || this.model.kinds.get(self.kind)?.fields.some((f) => f.name === name))) {
        const own = env.ctx?.own;
        return this.read({ ...env, ctx: own && { module: env.ctx!.module, reads: own } }, env.self, name);
      }
      if (this.deviceNodes.has(`${env.self}.${name}`)) return ref(`${env.self}.${name}`);
    }
    if (env.view.state.has(name) || this.deviceNodes.has(name)) {
      // What the party was sent of it in this story is the copy it has.
      return this.heardCopy(name, env.vars, env.ctx?.module === this.speaker ? this.speaker : undefined) ?? ref(name);
    }
    if (this.model.created.has(name)) return null; // comes into being later in a story
    if (this.model.kinds.has(name) || ['Entity', 'Node', 'Device'].includes(name)) return { kindOf: name };
    return name; // a choice of an enum, or a status
  }

  pointOf(v: Value, env: Env, depth = 0): Point {
    const p = this.pointOrNone(v, env, depth);
    if (!p) throw new EvalError(`${show(v)} has no position`);
    return p;
  }

  private pointOrNone(v: Value, env: Env, depth = 0): Point | null {
    if (depth > 10) throw new EvalError('position cycle');
    if (isPoint(v)) return v;
    if (isMotion(v)) return motionAt(v.motion, env.view.time);
    if (!isRef(v)) return null;
    const element = this.elements.get(v.ref);
    if (element) {
      const fields = env.view.state.get(element.device)!.fields;
      const base = this.pointOrNone(fields.base ?? null, env, depth + 1);
      const offset = this.pointOrNone(fields[element.name] ?? null, env, depth + 1);
      return base && offset ? [base[0] + offset[0], base[1] + offset[1]] : null;
    }
    const sub = this.deviceNodes.get(v.ref);
    if (sub) {
      const device = env.view.state.get(sub.device)!;
      const decl = this.model.kinds.get(device.kind)!.nodes.find((p) => p.name === sub.name)!;
      if (!decl.at) return this.pointOrNone(ref(sub.device), env, depth + 1);
      return this.pointOrNone(this.eval(decl.at, { ...env, vars: new Map(), self: sub.device, ctx: undefined }), env, depth + 1);
    }
    const entity = env.view.state.get(v.ref);
    if (!entity) return null;
    if (entity.kind === 'Transit') {
      const motion = entity.fields.motion;
      return isMotion(motion) ? motionAt(motion.motion, env.view.time) : null;
    }
    const kind = this.model.kinds.get(entity.kind);
    if (kind?.located) return this.pointOrNone(entity.fields.location ?? null, env, depth + 1);
    // A device that carries: carried things are at its carry point (an arm's tool).
    if (kind?.carryAt) return this.pointOrNone(this.eval(kind.carryAt, { ...env, vars: new Map(), self: entity.id, ctx: undefined }), env, depth + 1);
    for (const field of ['at', 'pos', 'base']) {
      if (entity.fields[field] != null) return this.pointOrNone(entity.fields[field], env, depth + 1);
    }
    return null;
  }

  eval(e: Expr, env: Env): Value {
    switch (e.k) {
      case 'num': {
        // A written number is in base units already; it is what the checks found it measures.
        const measured = this.model.measures.get(e);
        return measured && 'quantity' in measured && !measured.quantity.zero ? this.amounts.of(e.value, measured.quantity) : e.value;
      }
      case 'str': return e.value;
      case 'none': return null;
      case 'bool': return e.value;
      case 'name': return this.resolve(e.name, env);
      case 'range': {
        const [from, to] = [this.eval(e.from, env), this.eval(e.to, env)];
        if (from === null || to === null) return null;
        if (e.span) { this.amounts.compare(from, to, e.src); return { span: [from, to] }; }
        return { interval: [this.seconds(from), this.seconds(to)] };
      }
      // A point on the floor is two lengths.
      case 'tuple': return e.items.map((item) => { const v = this.eval(item, env); return isAmount(v) && v.measure === 'Length^1' ? v.n : v; });
      case 'list': return e.items.map((item) => this.eval(item, env));
      case 'dict': case 'put': {
        const there = e.k === 'put' ? this.eval(e.target, env) : null;
        return dictOf([...(isDict(there) ? Object.entries(there) : []), ...e.keys.map((key, k): [string, Value] => [this.dictKey(this.eval(key, env), key), this.eval(e.values[k], env)])]);
      }
      case 'record': return Object.fromEntries(e.fields.map((f) => [f.name, this.eval(f.value, env)]));
      case 'member': {
        // `self.items`: the thing's own field.
        if (e.target.k === 'name' && e.target.name === 'self' && env.self && !env.copy && !env.vars.has('self') && this.hasField(env.self, e.field)) return this.resolve(e.field, { ...env, vars: new Map(), told: false });
        const target = this.eval(e.target, env);
        if (target === null) return null;
        // A copy says what was so when it was made: the holder's own, and nobody's read.
        if (isCopy(target)) return this.copyField(target, e.field, env);
        if (isRef(target)) return this.read(env, target.ref, e.field);
        if (isSpan(target)) return e.field === 'min' ? target.span[0] : e.field === 'max' ? target.span[1] : null;
        if (isInterval(target)) {
          const [start, end] = target.interval;
          const length = end - start;
          const parts: Record<string, Value> = { start: this.amounts.moment(start), end: this.amounts.moment(end), length: this.amounts.duration(length), previous: { interval: [start - length, start] }, next: { interval: [end, end + length] } };
          return parts[e.field] ?? null;
        }
        if (isObject(target)) {
          // What a message said (`Told.trades`) is a copy too.
          const as = this.model.measures.get(e.target);
          const value = this.recordField(target, as && 'thing' in as ? as.thing : undefined, e.field, env);
          this.mustBeCurrent(value, '');
          return value;
        }
        throw new EvalError(`${e.target.src} = ${show(target)} has no field ${e.field}`);
      }
      case 'named': throw new EvalError(`${e.src}: a key by name is for a thing known by its key`);
      case 'lookup': return this.lookUp(e, env);
      case 'index': {
        const per = e.target.k === 'name' && !env.vars.has(e.target.name) ? this.model.kinds.get(e.target.name)?.per : undefined;
        if (per && e.target.k === 'name') {
          // `StoredPart[r.part]`: that one, or none while there is no such thing.
          const keys = keysIn(e.index).map((key) => this.eval(key, env));
          const name = this.keyedName(e.target.name, keys);
          return keys.includes(null) || !env.view.state.has(name) ? null : this.resolve(name, env);
        }
        const reads = env.ctx?.reads.length ?? 0;
        const parts = this.partsUsed.length;
        const target = this.eval(e.target, env);
        const read = env.ctx && e.target.k === 'member' && env.ctx.reads.length === reads + 1 ? env.ctx.reads[reads] : undefined;
        const key = this.eval(e.index, env);
        const text = this.dictKey(key, e.index);
        if (read) read.key = text;
        // One entry of a copied Dict: the others may be old.
        if (isDict(target) && e.target.k !== 'index' && this.partsUsed[parts]?.copy.copy[this.partsUsed[parts].field] === target) this.partsUsed[parts].key = text;
        if (target === null) return null;
        if (Array.isArray(target) && typeof key === 'number') return target[key] ?? null;
        if (isObject(target)) return target[text] ?? null;
        throw new EvalError(`cannot index ${e.target.src}`);
      }
      case 'slice': {
        const target = this.eval(e.target, env);
        if (target === null) return null;
        if (!Array.isArray(target)) throw new EvalError(`${e.target.src} is not a list`);
        const place = (side: Expr | undefined, open: number) => {
          if (!side) return open;
          const n = this.num(this.eval(side, env));
          return n < 0 ? Math.max(0, target.length + n) : Math.min(n, target.length);
        };
        return target.slice(place(e.from, 0), place(e.to, target.length));
      }
      case 'unary': {
        const v = this.eval(e.e, env);
        if (e.op !== 'not') this.none(v, e.e, env);
        return e.op === 'not' ? !this.truthy(v) : v === null ? null : this.amounts.negate(v);
      }
      case 'binary': return this.binary(e.op, e.left, e.right, env);
      case 'is': {
        const v = this.eval(e.e, env);
        if (!isRef(v)) return false;
        const entity = env.view.state.get(v.ref);
        if (entity) return isSubtype(this.model, entity.kind, e.type);
        return this.deviceNodes.has(v.ref) && e.type === 'Node';
      }
      case 'quant': {
        const items = this.bound(e, env);
        const test = ([, inner]: [Value, Env]) => {
          if (e.where && !this.truthy(this.eval(e.where, inner))) return e.q === 'forall';
          return this.truthy(this.eval(e.body, inner));
        };
        return e.q === 'forall' ? items.every(test) : items.some(test);
      }
      case 'count': case 'map': {
        const chosen = this.bound(e, env).filter(([, inner]) => !e.where || this.truthy(this.eval(e.where, inner)));
        if (e.k === 'map' && e.key) return dictOf(chosen.map(([, inner]) => [this.dictKey(this.eval(e.key!, inner), e.key!), this.eval(e.body, inner)]));
        return e.k === 'count' ? chosen.length : chosen.map(([, inner]) => this.eval(e.body, inner));
      }
      case 'let':
        return this.eval(e.body, this.withLet(e, env));
      case 'if': { const holds = this.truthy(this.eval(e.cond, env)); this.branches?.push(holds); return this.eval(holds ? e.then : e.else, env); }
      case 'for': {
        if (this.reading) this.reading.timed = true;
        // Back through the states, as long as it was true in each.
        const since = env.view.time - this.seconds(this.eval(e.over, env));
        for (let k = env.view.index; k >= 0; k--) {
          const view = this.views[k];
          if (!this.truthy(this.eval(e.e, k === env.view.index ? env : this.asOf(env, view, this.views[k - 1]?.state ?? view.state)))) return false;
          if (view.time <= since + 1e-9) return true;
        }
        return false;
      }
      case 'call': return this.call(e.fn, e.args, env, e);
    }
  }

  /**
   * `Telemetry[North, 14:36..15:00]`: the things with those values of their key, in the order of their keys. A range is
   * from one value until another, without it. Over a type with a split it says which are not there.
   */
  private lookUp(e: Expr & { k: 'lookup' }, env: Env): Value {
    const per = this.model.kinds.get(e.kind)!.per!;
    const at = (v: Value): number | undefined => (isInterval(v) ? v.interval[0] : baseOf(v) ?? (typeof v === 'number' ? v : undefined));
    const wanted = e.keys.map((key) => {
      if (key.k === 'none') return undefined;
      if (key.k !== 'range') return { value: this.eval(key, env) };
      const side = (x: Expr, open: number) => (x.k === 'none' ? open : at(this.eval(x, env)) ?? NaN);
      return { from: side(key.from, -Infinity), to: side(key.to, Infinity) };
    });
    const fits = (v: Value, w: NonNullable<(typeof wanted)[number]>) => {
      if ('value' in w) {
        const value = w.value ?? null;
        return sameThing(v, value) || (at(v) !== undefined && at(v) === at(value) && (isInterval(v) || isInterval(value)));
      }
      const p = at(v);
      return p !== undefined && p >= w.from - 1e-9 && p < w.to - 1e-9;
    };
    const found = [...env.view.state.values()].filter((thing) => isSubtype(this.model, thing.kind, e.kind)
      && per.every((field, k) => !wanted[k] || fits(thing.fields[field] ?? null, wanted[k]!)));
    const order = (v: Value) => at(v) ?? show(v);
    found.sort((a, b) => {
      for (const field of per) {
        const [x, y] = [order(a.fields[field] ?? null), order(b.fields[field] ?? null)];
        if (x !== y) return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      }
      return 0;
    });
    // What was looked up by is read, of the things found.
    for (const thing of found) per.forEach((field, k) => { if (wanted[k]) this.read(env, thing.id, field); });
    // A range of minutes, all of whose minutes should be there.
    per.forEach((field, k) => {
      const w = wanted[k];
      const type = fieldType(this.model, e.kind, field);
      const split = type && plainType(this.model, type) ? splitNamed(this.model, plainType(this.model, type)!) : undefined;
      if (!w || 'value' in w || !split || !Number.isFinite(w.from) || !Number.isFinite(w.to) || !env.ctx) return;
      const missing: string[] = [];
      for (let [start, end] = around(split, w.from); start < w.to - 1e-6; [start, end] = around(split, end)) {
        if (!found.some((thing) => at(thing.fields[field] ?? null) === start)) missing.push(clockText(start));
      }
      if (!missing.length) return;
      const gap = `${e.src}, which has no ${field} ${missing.length > 3 ? `${missing.slice(0, 3).join(', ')} and ${missing.length - 3} more` : missing.join(', ')}`;
      const key = `${env.ctx.module}|${gap}`;
      if (this.notOwn.has(key)) return;
      this.notOwn.add(key);
      (env.ctx.gaps ??= []).push(gap);
    });
    return found.map((thing) => this.resolve(thing.id, env));
  }

  private withLet(e: Expr & { k: 'let' }, env: Env): Env {
    return { ...env, vars: new Map([...env.vars, [e.name, this.eval(e.value, env)]]), lets: new Map([...(env.lets ?? []), [e.name, { value: e.value, env }]]) };
  }

  /** The same names at an earlier moment: `let sun = …` is what it was then. */
  private asOf(env: Env, view: View, prev: State): Env {
    const vars = new Map(env.vars);
    for (const [name, given] of env.lets ?? []) vars.set(name, this.eval(given.value, this.asOf(given.env, view, prev)));
    return { ...env, view, prev, vars };
  }

  /** Each item of `x in S`, or `x, i in S`, with the names set to it and to its place. */
  private bound(e: Expr & { k: 'quant' | 'count' | 'map' }, env: Env): [Value, Env][] {
    const source = this.eval(e.source, env);
    const split = e.type === undefined ? undefined : splitNamed(this.model, e.type);
    // `q: Quarter in evening`: each quarter that has a part of it.
    const parts: Value[] = [];
    if (split && isInterval(source)) for (let [start, end] = around(split, source.interval[0]); start < source.interval[1] - 1e-6; [start, end] = around(split, end)) parts.push({ interval: [start, end] });
    // `q: Quarter in sold`: the keys of a Dict.
    const keys = e.type !== undefined && isDict(source) ? Object.keys(source).map((key) => this.keyValue(key, e.type!)) : undefined;
    return (keys ?? (split ? parts : this.items(source, env))).map((item, place) => {
      const vars = new Map([...env.vars, [e.name, item]]);
      if (e.place) vars.set(e.place, place);
      const lets = env.lets && new Map([...env.lets].filter(([name]) => name !== e.name && name !== e.place));
      return [item, { ...env, vars, lets }];
    });
  }

  private binary(op: string, left: Expr, right: Expr, env: Env): Value {
    if (op === 'and') return this.truthy(this.eval(left, env)) && this.truthy(this.eval(right, env));
    if (op === 'or') return this.truthy(this.eval(left, env)) || this.truthy(this.eval(right, env));
    if (op === '=>') return !this.truthy(this.eval(left, env)) || this.truthy(this.eval(right, env));
    const a = this.eval(left, env);
    const b = this.eval(right, env);
    switch (op) {
      case '==': return sameThing(a, b);
      case '!=': return !sameThing(a, b);
      case '~=': {
        if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tolerance;
        // Close to a thousandth of the unit it is shown in.
        if (isAmount(a) || isAmount(b)) {
          const [x, y] = this.amounts.compare(a, b, `${left.src} ~= ${right.src}`);
          return Math.abs(x - y) <= tolerance * this.amounts.near((isAmount(a) ? a : b) as Amount);
        }
        const pa = this.pointOrNone(a, env);
        const pb = this.pointOrNone(b, env);
        return pa !== null && pb !== null && distance(pa, pb) <= tolerance;
      }
      case 'in': {
        if (isSpan(b)) {
          if (a === null || b.span[0] === null || b.span[1] === null) return false;
          const src = `${left.src} in ${right.src}`;
          const [x, lo] = this.amounts.compare(a, b.span[0], src);
          const [, hi] = this.amounts.compare(a, b.span[1], src);
          // The run finds the moment a value reaches an end to a millionth of a second, and it can be that much past it.
          const room = 1e-9 * Math.max(Math.abs(lo), Math.abs(hi));
          return x >= lo - room && x <= hi + room;
        }
        if (isInterval(b)) {
          const [from, to] = isInterval(a) ? a.interval : [baseOf(a), baseOf(a)];
          if (typeof from !== 'number' || typeof to !== 'number') return false;
          return from >= b.interval[0] && (isInterval(a) ? to <= b.interval[1] : from < b.interval[1]);
        }
        if (Array.isArray(b)) return b.some((item) => sameThing(item, a));
        if (isRef(b) && isRef(a)) {
          const sub = this.deviceNodes.get(a.ref);
          if (sub) return sub.device === b.ref;
          const entity = env.view.state.get(a.ref);
          if (entity?.kind === 'Transit') return deepEqual(entity.fields.device, b);
          return false;
        }
        if (isObject(b)) return Object.values(b).some((item) => deepEqual(item, a));
        return false;
      }
    }
    // `items + [Lamp]`: a list with one more; none is an empty list.
    if (op === '+' && (Array.isArray(a) || Array.isArray(b))) return [...(Array.isArray(a) ? a : a === null ? [] : [a]), ...(Array.isArray(b) ? b : b === null ? [] : [b])];
    if ((op === '+' || op === '-') && isDict(a) && isDict(b)) return this.together(op, a, b, `${left.src} ${op} ${right.src}`);
    // Worked out from something that is not there yet is not there either.
    this.none(a, left, env);
    this.none(b, right, env);
    if (a === null || b === null) return ['+', '-', '*', '/'].includes(op) ? null : false;
    const src = `${left.src} ${op} ${right.src}`;
    switch (op) {
      case '+': case '-': return this.amounts.add(op, a, b, src);
      case '*': case '/': return this.amounts.times(op, this.measured(a, left), this.measured(b, right), src);
    }
    const [x, y] = this.amounts.compare(a, b, src);
    switch (op) {
      case '<': return x < y;
      case '<=': return x <= y;
      case '>': return x > y;
      case '>=': return x >= y;
    }
    throw new EvalError(`unknown operator ${op}`);
  }

  /** Two dicts, key by key: a key that only one of them has counts as nothing in the other. */
  private together(op: '+' | '-', a: Record<string, Value>, b: Record<string, Value>, src: string): Value {
    const one = (x: Value | undefined, y: Value | undefined): Value => {
      if (x === undefined && Array.isArray(y)) return op === '+' ? y : [];
      if (x === undefined) return op === '+' || y === null || y === undefined ? y ?? null : isDict(y) ? this.together(op, {}, y, src) : this.amounts.negate(y);
      if (y === undefined) return x;
      if (x === null || y === null) return null;
      if (op === '+' && Array.isArray(x) && Array.isArray(y)) return [...x, ...y];
      return isDict(x) && isDict(y) ? this.together(op, x, y, src) : this.amounts.add(op, x, y, src);
    };
    return dictOf([...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => [key, one(a[key], b[key])]));
  }

  /** A key of a dict as text: a quarter by its start, a moment as it is written. */
  /** A key of a Dict as the value it was: the quarter that starts at `14:30`, a choice, a thing. */
  private keyValue(key: string, type: string): Value {
    const split = splitNamed(this.model, type);
    const at = clockOf(key);
    if (split && at !== undefined) return { interval: around(split, at) };
    const as = known(this.model, { t: 'named', name: type });
    if (as && 'quantity' in as) return as.quantity.moment && at !== undefined ? this.amounts.moment(at) : Number(key);
    return this.state.has(key) ? ref(key) : key;
  }

  private dictKey(key: Value, e: Expr): string {
    const as = this.model.measures.get(e);
    if (isInterval(key) && as && 'interval' in as && as.split) return clockText(key.interval[0]);
    const moment = as && 'quantity' in as && as.quantity.moment ? baseOf(key) : undefined;
    return moment === undefined ? show(key) : clockText(moment);
  }

  /** The smaller or the larger of two values that measure the same. */
  private lessOf(a: Value, b: Value, fn: 'min' | 'max', src: string): Value {
    const [x, y] = this.amounts.compare(a, b, src);
    return (fn === 'min' ? x <= y : x >= y) ? a : b;
  }

  /** A plain 0 with the unit the checks found: a sum of no powers is 0 MW, and times 15min it is an energy. */
  private measured(v: Value, e: Expr): Value {
    const as = v === 0 ? this.model.measures.get(e) : undefined;
    return as && 'quantity' in as && !as.quantity.zero ? this.amounts.of(0, as.quantity) : v;
  }

  private call(fn: string, args: Expr[], env: Env, e?: Expr): Value {
    const arg = (k: number) => this.eval(args[k], env);
    switch (fn) {
      case 'point': return this.pointOrNone(arg(0), env);
      case 'lyingAt': return args[0].k === 'name' ? this.lyingAt(args[0].name, arg(1), env, `${args[0].src} at ${args[1].src}`) : null;
      // The time of the state being judged: the event's instant, or a past instant under `at`.
      case 'now':
        if (this.reading) { this.reading.timed = true; this.reading.flowing = true; this.reading.curved = true; }
        return this.amounts.moment(env.view.time);
      case 'abs': { const v = arg(0); return v === null ? null : this.lessOf(v, this.amounts.negate(v), 'max', `abs(${args[0].src})`); }
      case 'floor': return Math.floor(this.num(arg(0)));
      // One that is not there makes the whole not there, and not smaller.
      case 'sum': {
        const values = this.items(arg(0), env);
        if (values.includes(null) && !this.nothing.length) this.none(null, args[0].k === 'map' ? args[0].body : args[0], env);
        const as = e && this.model.measures.get(e);
        if (!values.includes(null) && (values.length ? values.every(isDict) : as && 'map' in as)) return (values as Record<string, Value>[]).reduce((total, v) => this.together('+', total, v, `sum(${args[0].src})`) as Record<string, Value>, {});
        return values.includes(null) ? null : values.reduce<Value>((total, v) => this.amounts.add('+', total, v, `sum(${args[0].src})`), 0);
      }
      case 'min': case 'max': {
        const values = args.length === 1 ? this.items(arg(0), env) : args.map((_, k) => arg(k));
        if (values.includes(null) && !this.nothing.length) {
          const which = args.length === 1 ? args[0] : args[values.indexOf(null)];
          this.none(null, which.k === 'map' ? which.body : which, env);
        }
        if (!values.length || values.includes(null)) return null;
        return values.slice(1).reduce<Value>((a, b) => this.lessOf(a, b, fn, `${fn}(${args.map((x) => x.src).join(', ')})`), values[0]);
      }
      case 'clamp': {
        const [v, lo, hi] = [arg(0), arg(1), arg(2)];
        if (v === null) return null;
        const src = `clamp(${args.map((x) => x.src).join(', ')})`;
        const above = lo === null ? v : this.lessOf(v, lo, 'max', src);
        return hi === null ? above : this.lessOf(above, hi, 'min', src);
      }
      case 'distance': {
        const a = this.pointOrNone(arg(0), env);
        const b = this.pointOrNone(arg(1), env);
        return this.amounts.length(a && b ? distance(a, b) : Infinity);
      }
      case 'length': {
        const v = arg(0);
        if (Array.isArray(v)) return v.length;
        if (isObject(v)) return Object.keys(v).length;
        return 0;
      }
      case 'pathLength': {
        const v = arg(0);
        if (!Array.isArray(v) || !v.every(isPoint)) return this.amounts.length(0);
        return this.amounts.length(v.slice(1).reduce<number>((sum, p, k) => sum + distance(v[k] as Point, p as Point), 0));
      }
      case 'first': { const v = arg(0); return Array.isArray(v) ? v[0] ?? null : null; }
      case 'one': {
        const v = arg(0);
        if (!Array.isArray(v)) return null;
        if (v.length > 1) throw new EvalError(`${args[0].src}: there are ${v.length}, not one`);
        return v[0] ?? null;
      }
      case 'last': { const v = arg(0); return Array.isArray(v) ? v[v.length - 1] ?? null : null; }
      case 'overlap': {
        const [a, b] = [arg(0), arg(1)];
        return this.amounts.duration(isInterval(a) && isInterval(b) ? Math.max(0, Math.min(a.interval[1], b.interval[1]) - Math.max(a.interval[0], b.interval[0])) : 0);
      }
      case 'became': {
        if (this.reading) this.reading.timed = true;
        const now = this.truthy(arg(0));
        const before = this.truthy(this.eval(args[0], { ...env, view: { ...env.view, index: env.view.index - 1, state: env.prev } }));
        return now && !before && env.view.index > 0;
      }
    }
    const split = splitNamed(this.model, fn);
    if (split) {
      const time = arg(0);
      // `Quarter(q)` of a quarter is that quarter.
      return time === null ? null : { interval: around(split, isInterval(time) ? time.interval[0] : this.seconds(time)) };
    }
    throw new EvalError(`unknown function ${fn}`);
  }
}

/** Short name for a quantified item: a record with an id shows as its id. */
function label(item: Value): string {
  return isObject(item) && !isRef(item) && 'id' in item ? show(item.id) : show(item);
}

/** The kind a condition gives a variable with a top-level `$x is Kind` term. */

// ------------------------------------------------------------ helpers for reports and the player

/** What a reader follows: what is said and what comes into being, not each step of a device in between. */
export const isTold = (event: TraceEvent): boolean => event.kind !== 'action' && event.kind !== 'physics' && event.kind !== 'transition';

export interface NodeArea { center: Point; size: Point }

/**
 * The node whose area a point lies in: of those that have one, the first in the map; else a node whose
 * own point it is. None between nodes.
 */
function nodeAtPoint(model: Model, areas: Map<string, NodeArea>, state: State, deviceNodes: Iterable<string>, point: Point, pointOf: (node: string) => Point | null): string | null {
  for (const [name, { center, size }] of areas) {
    if (Math.abs(point[0] - center[0]) <= size[0] / 2 + 1e-9 && Math.abs(point[1] - center[1]) <= size[1] / 2 + 1e-9) return name;
  }
  const nodes = [...state.values()].filter((e) => model.kinds.get(e.kind)?.tag === 'node').map((e) => e.id);
  for (const name of [...nodes, ...deviceNodes]) {
    if (areas.has(name)) continue;
    const at = pointOf(name);
    if (at && distance(at, point) < 1e-6) return name;
  }
  return null;
}

/** A thing's `location` at a time; an object's is the node whose area it lies in, or what it lies on. */
export function locationAt(run: Run, id: string, time: number): Value {
  const view = viewAt(run, time);
  const stored = fieldAt(run, id, 'location', time);
  if (!run.model.kinds.get(view.state.get(id)?.kind ?? '')?.object || !isPoint(stored)) return stored;
  const node = nodeAtPoint(run.model, run.nodeAreas, view.state, run.deviceNodes.keys(), stored, (name) => pointIn(run, view, ref(name)));
  return node ? ref(node) : null;
}

/** State and positions at any time, interpolating moves in progress. `last`: no event after this one, when several share the time. */
export function viewAt(run: Run, time: number, last = Infinity): View {
  let view = run.views[0];
  for (const candidate of run.views) {
    if (candidate.time <= time + 1e-9 && candidate.index <= last) view = candidate;
    else break;
  }
  return { ...view, time };
}

export function positionOf(run: Run, id: string, time: number): Point | null {
  return pointIn(run, viewAt(run, time), ref(id));
}

function pointIn(run: Run, view: View, v: Value, depth = 0): Point | null {
  if (depth > 10) return null;
  if (isPoint(v)) return v;
  if (isMotion(v)) return motionAt(v.motion, view.time);
  if (!isRef(v)) return null;
  const element = run.elements.get(v.ref);
  if (element) {
    const fields = view.state.get(element.device)?.fields ?? {};
    const base = pointIn(run, view, fields.base ?? null, depth + 1);
    const offset = pointIn(run, view, fields[element.name] ?? null, depth + 1);
    return base && offset ? [base[0] + offset[0], base[1] + offset[1]] : null;
  }
  const sub = run.deviceNodes.get(v.ref);
  if (sub) {
    const device = view.state.get(sub.device);
    if (!device) return null;
    const decl = run.model.kinds.get(device.kind)!.nodes.find((p) => p.name === sub.name)!;
    if (!decl.at) return pointIn(run, view, ref(sub.device), depth + 1);
    return pointIn(run, view, placePoint(run, view, sub.device, decl.at), depth + 1);
  }
  const entity = view.state.get(v.ref);
  if (!entity) return null;
  if (entity.kind === 'Transit') return pointIn(run, view, entity.fields.motion ?? null, depth + 1);
  const kind = run.model.kinds.get(entity.kind);
  if (kind?.located) return pointIn(run, view, entity.fields.location ?? null, depth + 1);
  if (kind?.carryAt) return pointIn(run, view, placePoint(run, view, entity.id, kind.carryAt), depth + 1);
  for (const field of ['at', 'pos', 'base']) {
    if (entity.fields[field] != null) return pointIn(run, view, entity.fields[field], depth + 1);
  }
  return null;
}

/** Device node and carry positions use a tiny subset of expressions: a field, first(field) or last(field). */
function placePoint(run: Run, view: View, device: string, at: Expr): Value {
  const fields = view.state.get(device)?.fields ?? {};
  if (at.k === 'name') return fields[at.name] ?? null;
  if (at.k === 'call' && at.args[0]?.k === 'name') {
    const list = fields[at.args[0].name];
    if (Array.isArray(list)) return at.fn === 'first' ? list[0] : at.fn === 'last' ? list[list.length - 1] : null;
  }
  return null;
}


/** A field's value at any time; a simulated transition in progress is interpolated. */
export function fieldAt(run: Run, id: string, field: string, time: number, last = Infinity): Value {
  const value = viewAt(run, time, last).state.get(id)?.fields[field] ?? null;
  return isMotion(value) ? motionValue(value.motion, time) : value;
}

