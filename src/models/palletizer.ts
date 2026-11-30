import type { Model } from '../core/sim';
import { coordinatedSequencer, independentControllers } from './palletizer/system';
import { LOCS, palletizerWorld } from './palletizer/world';

export { LOCS, PATTERN, REACH } from './palletizer/world';
export type { Loc, PalletState, Part, PartType, Point, RobotId, RobotState, TrackState, Zone } from './palletizer/world';

export const VIEW = {
  width: 1000,
  height: 600,
  floor: { left: 30, top: 212, right: 970, bottom: 574 },
  shared: { left: 388, right: 612 },
  tracks: { track1: LOCS.track1.p, track2: LOCS.track2.p, track3: LOCS.track3.p },
  trackTop: 90,
  pallet: { ...LOCS.pallet.p, cols: 4, rows: 3, layer: 12 },
};

export interface Step {
  model: Model;
  rationale: string;
}

function step(
  id: string,
  title: string,
  system: typeof independentControllers,
  rationale: string,
): Step {
  return {
    rationale,
    model: {
      id,
      title,
      summary: system.summary,
      modules: [...palletizerWorld.modules, ...system.modules],
      entities: [...palletizerWorld.entities, ...system.entities],
      constraints: palletizerWorld.constraints,
      assumptions: [...palletizerWorld.assumptions, ...system.assumptions],
      view: VIEW,
    },
  };
}

export function palletizerSteps(): Step[] {
  return [
    step(
      'pallet-1',
      '1 · Independent robot controllers',
      independentControllers,
      'First sketch. Each controller decides what its own robot should do by looking at the pallet and reachable tracks.',
    ),
    step(
      'pallet-2',
      '2 · Sequencer owns slots and overlap',
      coordinatedSequencer,
      'Step 1 sent both robots into the overlap and let both prefetch parts while the next slot was waiting. Step 2 gives one sequencer responsibility for assigning slots and reserving the overlap.',
    ),
  ];
}
