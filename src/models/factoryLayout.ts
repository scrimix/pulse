import type { EntityDef } from '../core/sim';

// Schematic coordinates traced from the supplied plan. Unmapped transport routes remain illustrative.
export const factoryLayout = {
  width: 978,
  height: 697,
  storage: { x: 765, y: 176, width: 199, height: 331 },
  overheadStrip: { x: 363, y: 236, width: 55, height: 424 },
  racks: [
    { id: 'rack1', label: 'R1', x: 805, y: 262 },
    { id: 'rack2', label: 'R2', x: 894, y: 225 },
    { id: 'rack3', label: 'R3', x: 805, y: 424 },
    { id: 'rack4', label: 'R4', x: 895, y: 448 },
  ],
  cncLanes: [
    { id: 'cncUpper', label: 'CNC · upper line', x: 548, y: 220, height: 97 },
    { id: 'cncLower', label: 'CNC · lower line', x: 548, y: 369, height: 106 },
  ],
  centers: {
    mll: { x: 458, y: 174 },
    output: { x: 121, y: 597 },
  },
  rail: { x: 397, top: 253, bottom: 665 },
  shieldStacks: [
    { id: 'ShieldStack1', x: 86, y: 416 },
    { id: 'ShieldStack2', x: 142, y: 416 },
    { id: 'ShieldStack3', x: 198, y: 416 },
    { id: 'ShieldStack4', x: 254, y: 416 },
  ],
} as const;

export const palletizingZones = [
  { id: 'zone1', label: 'Z1', x: 451, y: 274 },
  { id: 'zone2', label: 'Z2', x: 516, y: 274 },
  { id: 'zone3', label: 'Z3', x: 451, y: 423 },
  { id: 'zone4', label: 'Z4', x: 516, y: 423 },
] as const;

export function factoryRobotPositions(entities: EntityDef[]) {
  const robots = entities.filter(({ kind }) => kind === 'Robot');
  const warehouse = robots.filter(({ state }) => state.role === 'warehouse');
  return {
    warehouse: warehouse.map(({ id, state }, i) => ({ id, ...(state.point as { x: number; y: number }), facesDown: i % 2 === 0 })),
    palletizing: robots.filter(({ state }) => state.role === 'palletizing').flatMap(({ id, state }) => {
      const zones = palletizingZones.filter((zone) => (state.zones as string[]).includes(zone.id));
      if (!zones.length) return [];
      const upper = zones[0].y < 344;
      return [{ id, ...(state.point as { x: number; y: number }), facesDown: upper, reach: state.reach as number }];
    }),
  };
}
