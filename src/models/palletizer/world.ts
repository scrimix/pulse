import type { Assumption, ConstraintDef, EntityDef, ModuleDef } from '../../core/sim';

export type PartType = 'A' | 'B' | 'C';
export interface Part {
  id: string;
  type: PartType;
}
export interface Point {
  x: number;
  y: number;
}
export type Zone = 'A' | 'X' | 'B';
export type Loc = 'homeA' | 'homeB' | 'track1' | 'track2' | 'track3' | 'pallet';
export type RobotId = 'A' | 'B';
export type TrackId = 'track1' | 'track2' | 'track3';
export type Command = { robot: RobotId } & ({ op: 'pick'; track: TrackId } | { op: 'place' });
export type Result =
  | { robot: RobotId; op: Command['op']; status: 'done'; part: Part | null }
  | { robot: RobotId; op: Command['op']; status: 'rejected'; reason: string };

export interface RobotState {
  base: Point;
  pos: Point;
  at: Loc | null;
  motion: { from: Point; to: Point; t0: number; t1: number } | null;
  zones: Zone[];
  holding: Part | null;
  busy: boolean;
  op: string | null;
}
export interface TrackState {
  type: PartType;
  queue: Part[];
  capacity: number;
  arrived: number;
}
export interface PalletState {
  pattern: PartType[];
  stack: Part[];
  waitingSince: number | null;
}

export const PATTERN: PartType[] = ['A', 'B', 'C', 'B'];

export const LOCS: Record<Loc, { p: Point; zone: Zone }> = {
  homeA: { p: { x: 300, y: 350 }, zone: 'A' },
  homeB: { p: { x: 700, y: 350 }, zone: 'B' },
  track1: { p: { x: 200, y: 262 }, zone: 'A' },
  track2: { p: { x: 500, y: 262 }, zone: 'X' },
  track3: { p: { x: 800, y: 262 }, zone: 'B' },
  pallet: { p: { x: 500, y: 490 }, zone: 'X' },
};
export const REACH: Record<RobotId, Loc[]> = {
  A: ['homeA', 'track1', 'track2', 'pallet'],
  B: ['homeB', 'track2', 'track3', 'pallet'],
};
const HOME: Record<RobotId, Loc> = { A: 'homeA', B: 'homeB' };
export const TRACK_FOR: Record<PartType, TrackId> = { A: 'track1', B: 'track2', C: 'track3' };
const TRACKS: TrackId[] = ['track1', 'track2', 'track3'];
const ARRIVAL_MEAN: Record<TrackId, number> = { track1: 30, track2: 15, track3: 30 };
const PROGRESS_LIMIT = 60;
const SPEED = 260; // px/s
const GRAB = 0.8;
const RELEASE = 1.0;
export const LINK = 0.1; // command/feedback latency

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// ── World ───────────────────────────────────────────────────────────────────────

function entities(): EntityDef[] {
  const robot = (id: RobotId): EntityDef => ({
    id: `robot${id}`,
    kind: 'Robot',
    owner: 'cell',
    state: {
      base: id === 'A' ? { x: 300, y: 460 } : { x: 700, y: 460 },
      pos: LOCS[HOME[id]].p,
      at: HOME[id],
      motion: null,
      zones: [LOCS[HOME[id]].zone],
      holding: null,
      busy: false,
      op: null,
    } satisfies RobotState,
  });
  const track = (id: string, type: PartType): EntityDef => ({
    id,
    kind: 'Track',
    owner: 'cell',
    state: { type, queue: [], capacity: 5, arrived: 0 } satisfies TrackState,
  });
  return [
    track('track1', 'A'),
    track('track2', 'B'),
    track('track3', 'C'),
    robot('A'),
    robot('B'),
    { id: 'pallet', kind: 'Pallet', owner: 'cell', state: { pattern: PATTERN, stack: [], waitingSince: null } satisfies PalletState },
  ];
}

/** Physical cell: feeders bring parts, robots execute commands. It does what it is told, even if that breaks a constraint. */
const cell: ModuleDef = {
  id: 'cell',
  label: 'Cell (physical)',
  world: true,
  notes: ['Feeds parts into three FIFO tracks', 'Executes pick and place commands', 'Reports which part moved or why a command was rejected'],
  setup(ctx) {
    function updateWaitingClock(placed = false) {
      const { waitingSince } = ctx.see('pallet') as unknown as PalletState;
      const waiting = TRACKS.some((track) => (ctx.see(track) as unknown as TrackState).queue.length > 0);
      if (!waiting) {
        ctx.set('pallet', { waitingSince: null });
      } else if (waitingSince === null || placed) {
        ctx.set('pallet', { waitingSince: ctx.now() });
        ctx.after(PROGRESS_LIMIT, 'pallet progress deadline', () => {});
      }
    }

    for (const track of TRACKS) {
      const arrive = () => {
        const t = ctx.see(track) as unknown as TrackState;
        const part: Part = { id: `${t.type}${t.arrived + 1}`, type: t.type };
        ctx.set(track, { queue: [...t.queue, part], arrived: t.arrived + 1 });
        updateWaitingClock();
        ctx.after(ARRIVAL_MEAN[track] * (0.6 + 0.8 * ctx.random()), `part arrives on ${track}`, arrive);
      };
      ctx.after(ARRIVAL_MEAN[track] * ctx.random(), `part arrives on ${track}`, arrive);
    }

    const move = (robot: string, to: Loc, then: () => void) => {
      const r = ctx.see(robot) as unknown as RobotState;
      const target = LOCS[to];
      const fromZone = r.at ? LOCS[r.at].zone : r.zones[0];
      const d = dist(r.pos, target.p) / SPEED + 0.15;
      ctx.set(robot, {
        at: null,
        motion: { from: r.pos, to: target.p, t0: ctx.now(), t1: ctx.now() + d },
        // Assumption: a moving robot occupies both its origin and destination zone.
        zones: [...new Set([fromZone, target.zone])],
      });
      ctx.after(d, `${robot} arrives at ${to}`, () => {
        ctx.set(robot, { pos: target.p, at: to, motion: null, zones: [target.zone] });
        then();
      });
    };

    ctx.on('cmd', (msg) => {
      const command = msg.payload as Command;
      const { robot: id, op } = command;
      const robot = `robot${id}`;
      const r = ctx.see(robot) as unknown as RobotState;
      const target = command.op === 'pick' ? command.track : 'pallet';
      const reject = (reason: string) =>
        ctx.send(msg.from, 'result', { robot: id, op, status: 'rejected', reason } satisfies Result, LINK);
      if (r.busy) {
        reject('busy');
        return;
      }
      if (!REACH[id].includes(target)) {
        reject('out of reach');
        return;
      }
      if (op === 'pick' && r.holding) {
        reject('gripper occupied');
        return;
      }
      ctx.set(robot, { busy: true, op: op === 'pick' ? `pick ${target}` : 'place' });
      const finish = (part: Part | null) =>
        move(robot, HOME[id], () => {
          ctx.set(robot, { busy: false, op: null });
          ctx.send(msg.from, 'result', { robot: id, op, status: 'done', part } satisfies Result, LINK);
        });
      move(robot, target, () => {
        if (op === 'pick') {
          ctx.after(GRAB, `${robot} grabs`, () => {
            const t = ctx.see(target) as unknown as TrackState;
            // Grabs whatever is at the head of the track, or nothing.
            ctx.set(target, { queue: t.queue.slice(1) });
            const part = t.queue[0] ?? null;
            ctx.set(robot, { holding: part });
            updateWaitingClock();
            finish(part);
          });
        } else {
          ctx.after(RELEASE, `${robot} releases`, () => {
            const p = ctx.see('pallet') as unknown as PalletState;
            const cur = ctx.see(robot) as unknown as RobotState;
            if (cur.holding) {
              ctx.set('pallet', { stack: [...p.stack, cur.holding] });
              updateWaitingClock(true);
            }
            ctx.set(robot, { holding: null });
            finish(cur.holding);
          });
        }
      });
    });
  },
};

const constraints: ConstraintDef[] = [
  {
    id: 'overlap',
    label: 'At most one robot in the overlap zone',
    kind: 'physical',
    entities: ['robotA', 'robotB'],
    check(get) {
      const inX = ['robotA', 'robotB'].filter((r) => (get(r) as unknown as RobotState).zones.includes('X'));
      return inX.length > 1 ? [{ key: 'X', detail: 'both robots are in the overlap zone', entities: inX }] : [];
    },
  },
  {
    id: 'buffer',
    label: 'Track buffer within capacity',
    kind: 'resource',
    entities: ['track1', 'track2', 'track3'],
    check(get) {
      return ['track1', 'track2', 'track3'].flatMap((id) => {
        const t = get(id) as unknown as TrackState;
        return t.queue.length > t.capacity
          ? [{ key: id, detail: `${id} holds ${t.queue.length} parts, capacity ${t.capacity}`, entities: [id] }]
          : [];
      });
    },
  },
  {
    id: 'progress',
    label: 'Place a part before 60 s of continuous track backlog',
    kind: 'obligation',
    entities: ['pallet', 'track1', 'track2', 'track3'],
    check(get, time) {
      const { waitingSince } = get('pallet') as unknown as PalletState;
      return waitingSince !== null && Math.round((time - waitingSince) * 1e6) >= PROGRESS_LIMIT * 1e6
        ? [{ key: `since${waitingSince}`, detail: `tracks have had a backlog since t=${waitingSince.toFixed(1)}s without another placement` }]
        : [];
    },
  },
  {
    id: 'pattern',
    label: 'Pallet follows the stacking pattern',
    kind: 'quality',
    entities: ['pallet'],
    check(get) {
      const p = get('pallet') as unknown as PalletState;
      return p.stack.flatMap((part, i) => {
        const want = p.pattern[i % p.pattern.length];
        return part.type === want
          ? []
          : [{ key: `slot${i}`, detail: `slot ${i} has ${part.id}, pattern wants ${want}`, entities: ['pallet'] }];
      });
    },
  },
];

const worldAssumptions: Assumption[] = [
  { kind: 'world', status: 'assumed', text: 'Each track carries one part type (T1=A, T2=B, T3=C) and is strictly FIFO.' },
  { kind: 'world', status: 'assumed', text: 'Arrivals are independent of the cell: uniform around 30s / 15s / 30s per track.' },
  { kind: 'physics', status: 'assumed', text: 'Robots move in straight lines at constant speed; a move occupies both origin and destination zone.' },
  { kind: 'physics', status: 'assumed', text: 'A grab takes the first queued part when one is available. An empty track yields an empty grab.' },
  { kind: 'information', status: 'assumed', text: 'Modules see world state instantly and exactly (no sensor delay or error).' },
  { kind: 'policy', status: 'assumed', text: 'Pattern A B C B repeats forever; pallet change is not modeled.' },
  { kind: 'policy', status: 'assumed', text: 'The 60 s progress clock starts with a queued part, restarts on placement, and clears when all tracks are empty.' },
  { kind: 'policy', status: 'hole', text: 'What happens when a track buffer is full is undecided: the queue just grows and the buffer constraint flags it.' },
  { kind: 'runtime', status: 'assumed', text: 'Simultaneous events run in the order they were scheduled.' },
];

export const palletizerWorld = {
  modules: [cell],
  entities: entities(),
  constraints,
  assumptions: worldAssumptions,
};
