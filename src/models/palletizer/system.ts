import type { Ctx, Model, ModuleDef } from '../../core/sim';
import { LINK, LOCS, PATTERN, REACH, TRACK_FOR } from './world';
import type { Command, PalletState, PartType, Result, RobotId, RobotState, TrackId, TrackState } from './world';

function command(ctx: Ctx, payload: Command) {
  ctx.send('cell', 'cmd', payload, LINK);
}

function robotController(id: RobotId): ModuleDef {
  const robot = `robot${id}`;
  const tracks = REACH[id].filter((loc): loc is TrackId => loc.startsWith('track'));
  return {
    id: `ctl${id}`,
    label: `Robot ${id} controller`,
    notes: [`Controls robot ${id}`, 'Reads the pallet and reachable tracks to choose a pick', 'Places the held part when it matches the next slot'],
    setup(ctx: Ctx) {
      ctx.on('result', () => {}); // This sketch polls physical state for its next decision.
      ctx.every(0.5, 'decide', () => {
        const r = ctx.see(robot) as unknown as RobotState;
        if (r.busy) return;
        const p = ctx.see('pallet') as unknown as PalletState;
        const n = p.stack.length;
        const next = p.pattern[n % p.pattern.length];
        if (r.holding) {
          if (r.holding.type === next) command(ctx, { robot: id, op: 'place' });
          return;
        }
        // Fetch the part needed next, otherwise prefetch the one after.
        for (const want of [next, p.pattern[(n + 1) % p.pattern.length]]) {
          const track = tracks.find((t) => (ctx.see(t) as unknown as TrackState).queue[0]?.type === want);
          if (track) {
            command(ctx, { robot: id, op: 'pick', track });
            return;
          }
        }
      });
    },
  };
}

interface Plan {
  nextSlot: number; // next pattern slot to assign
  placed: number; // slots confirmed placed
  robots: Record<RobotId, { busy: boolean; job: { slot: number; type: PartType } | null }>;
  overlap: RobotId | null; // who holds the overlap reservation
  fault: string | null;
}

const sequencer: ModuleDef = {
  id: 'sequencer',
  label: 'Sequencer',
  notes: ['Assigns pattern slots to both robots', 'Reserves the overlap zone for one robot at a time', 'Advances slots from confirmed cell results'],
  setup(ctx) {
    // Reading the fields through see() records which facts the sequencer uses.
    const plan = () => ({ ...ctx.see('plan') }) as unknown as Plan;
    const dispatch = () => {
      const pl = plan();
      if (pl.fault) return;
      let changed = false;
      for (const id of ['A', 'B'] as RobotId[]) {
        const rs = pl.robots[id];
        if (rs.busy) continue;
        if (rs.job) {
          if (rs.job.slot === pl.placed && pl.overlap === null) {
            pl.overlap = id;
            rs.busy = true;
            command(ctx, { robot: id, op: 'place' });
            changed = true;
          }
          continue;
        }
        const slot = pl.nextSlot;
        const type = PATTERN[slot % PATTERN.length];
        const track = TRACK_FOR[type];
        if (!REACH[id].includes(track)) continue;
        if (!(ctx.see(track) as unknown as TrackState).queue.length) continue;
        if (LOCS[track].zone === 'X') {
          if (pl.overlap !== null) continue;
          pl.overlap = id;
        }
        pl.nextSlot++;
        rs.busy = true;
        rs.job = { slot, type };
        command(ctx, { robot: id, op: 'pick', track });
        changed = true;
      }
      if (changed) ctx.set('plan', { ...pl });
    };
    ctx.on('result', (msg) => {
      const result = msg.payload as Result;
      const { robot: id, op } = result;
      const pl = plan();
      const rs = pl.robots[id];
      rs.busy = false;
      if (pl.overlap === id) pl.overlap = null;
      if (result.status === 'rejected') {
        pl.fault ??= `Robot ${id} ${op} rejected (${result.reason})`;
      } else if (!result.part || result.part.type !== rs.job?.type) {
        pl.fault ??= `Robot ${id} ${op} reported ${result.part?.id ?? 'no part'}`;
      } else if (op === 'place') {
        rs.job = null;
        pl.placed++;
      }
      ctx.set('plan', { ...pl });
      dispatch();
    });
    ctx.every(0.5, 'dispatch', dispatch);
  },
};

const initialPlan: Plan = {
  nextSlot: 0,
  placed: 0,
  robots: { A: { busy: false, job: null }, B: { busy: false, job: null } },
  overlap: null,
  fault: null,
};

type SystemDefinition = Pick<Model, 'summary' | 'modules' | 'entities' | 'assumptions'>;

export const independentControllers: SystemDefinition = {
  summary: 'Each controller chooses what its robot picks and places from shared track and pallet state.',
  modules: [robotController('A'), robotController('B')],
  entities: [],
  assumptions: [
    { kind: 'policy', status: 'assumed', text: 'Each controller prefetches the part needed after the next one.' },
  ],
};

export const coordinatedSequencer: SystemDefinition = {
  summary: 'One sequencer assigns slots, reserves the overlap zone, and advances the plan from cell feedback.',
  modules: [sequencer],
  entities: [{ id: 'plan', kind: 'Plan', owner: 'sequencer', state: { ...initialPlan } }],
  assumptions: [
    { kind: 'policy', status: 'assumed', text: 'Slots are assigned strictly in order; a robot that cannot serve the next slot waits.' },
    { kind: 'policy', status: 'hole', text: 'Recovery after a rejected command or unexpected part is undecided. The sequencer records the fault and stops dispatching.' },
  ],
};
