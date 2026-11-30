import type { ConstraintDef, State } from '../core/sim.ts';
import type { Position, readFurnitureSeed } from './furnitureSeed.ts';

type Seed = ReturnType<typeof readFurnitureSeed>;
export type MaterialLocation = {
  slot?: string; source?: string; device?: string; package?: string; section?: string; position?: 'entry' | 'work' | 'end';
};
type Read = (id: string) => Readonly<State>;
export type Carry = { robot: string; pick?: Position; place?: Position };

export function materialPoint(seed: Seed, location: MaterialLocation | null, get: Read): Position | undefined {
  if (!location) return;
  if (location.section) {
    const section = seed.devices.get(location.section)?.section;
    const path = section?.path;
    if (!path) return;
    const index = location.position === 'entry' ? 0 : location.position === 'work' ? section?.workIndex : path.length - 1;
    return index === undefined ? undefined : path[index];
  }
  if (location.package) {
    const container = get(location.package).location as MaterialLocation | null;
    if (container?.package) return;
    return materialPoint(seed, container, get);
  }
  const id = location.slot ?? location.source ?? location.device;
  return id ? seed.devices.get(id)?.point : undefined;
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
const equal = (a?: Position, b?: Position) => !!a && !!b && distance(a, b) <= 0.001;
const name = (location: MaterialLocation) =>
  location.section ? `${location.section}.${location.position}` :
    location.slot ?? location.device ?? location.source ?? location.package ?? 'unknown location';

export function materialConstraints(seed: Seed, material: Set<string>): ConstraintDef[] {
  return [
    {
      id: 'NoMaterialTeleport', label: 'Continuous material transfer', kind: 'physical', entities: [...material],
      check(get, time, event) {
        return event.writes.flatMap((write) => {
          if (write.field !== 'location' || !material.has(write.entity)) return [];
          const before = write.before as MaterialLocation | null;
          const after = write.after as MaterialLocation;
          if (!before && after?.source === event.module && seed.devices.get(event.module)?.kind === 'Source') return [];
          if (!before || !after) return breach('without physical endpoints');
          const oldMotion = event.writes.find((w) => w.entity === write.entity && w.field === 'motion')?.before as
            { to?: string; fromZone?: string; start?: number; end?: number; path?: Position[] } | undefined;
          const timedMotion = typeof oldMotion?.start === 'number' && typeof oldMotion?.end === 'number' &&
            oldMotion.end > oldMotion.start && Math.abs(oldMotion.end - time) < 1e-6;
          if (before.section && after.section) {
            if (event.module === before.section && before.section === after.section && timedMotion &&
              equal(oldMotion?.path?.[0], materialPoint(seed, before, get)) &&
              equal(oldMotion?.path?.at(-1), materialPoint(seed, after, get))) return [];
            const next = seed.devices.get(before.section)?.section?.next;
            if (event.module === before.section && next === after.section &&
              before.position === 'end' && after.position === 'entry' &&
              equal(materialPoint(seed, before, get), materialPoint(seed, after, get))) return [];
            return breach('without adjoining conveyor ports');
          }
          const carries = event.writes.find((w) => w.entity === write.entity && w.field === 'carry');
          const carry = (get(write.entity).carry ?? carries?.before) as Carry | null;
          if (carry) {
            if (after.device === carry.robot && event.module === carry.robot && equal(carry.pick, materialPoint(seed, before, get))) return [];
            if (before.device === carry.robot && (event.module === carry.robot || event.message?.from === carry.robot) &&
              equal(carry.place, materialPoint(seed, after, get))) return [];
          }
          const actor = seed.devices.get(event.module)?.kind;
          if (actor === 'Gantry') {
            const motion = get(write.entity).motion as { from?: string; to?: string } | undefined;
            if (after.device === event.module && before.device && motion?.from === before.device &&
              seed.devices.get(before.device)?.kind === 'ShieldStack') return [];
            if (before.device === event.module && after.device && oldMotion?.to === after.device && timedMotion) return [];
          }
          if (actor === 'Chariot' && timedMotion) {
            const chariot = get(event.module);
            const { at } = chariot.location as { at: string };
            const zone = seed.devices.get(at);
            const deckReach = seed.devices.get(event.module)?.rail?.deckReach;
            const dock = zone?.kind === 'PalletizingZone' && zone.dock && zone.point && deckReach && distance(zone.dock, zone.point) <= deckReach;
            if (dock && !chariot.enabled &&
              ((before.device === event.module && after.device === at && oldMotion?.to === at) ||
               (before.device === at && after.device === event.module && oldMotion?.fromZone === at))) return [];
          }
          return breach('without a modeled physical transfer');

          function breach(reason: string) {
            const from = before ? name(before) : 'unplaced';
            const to = after ? name(after) : 'unplaced';
            return [{
              key: `${event.id}/${write.entity}`,
              detail: `${write.entity} moved from ${from} to ${to} ${reason}`,
              entities: [write.entity],
            }];
          }
        });
      },
    },
    {
      id: 'RobotReach', label: 'Robot pick and place within reach', kind: 'physical', entities: [...material],
      check(_get, _time, event) {
        return event.writes.flatMap((write) => {
          if (write.field !== 'carry' || !write.after) return [];
          const { robot, pick, place } = write.after as Carry;
          const device = seed.devices.get(robot);
          const origin = device?.point;
          const reach = device?.reach;
          if (origin && reach && pick && place && distance(origin, pick) <= reach && distance(origin, place) <= reach) return [];
          const detail = origin && reach && pick && place
            ? `${robot} reach ${reach}: pickup at ${distance(origin, pick).toFixed(1)}, placement at ${distance(origin, place).toFixed(1)}`
            : `${robot} is missing geometry for a pick or place`;
          return [{ key: `${event.id}/${write.entity}`, detail, entities: [robot, write.entity] }];
        });
      },
    },
  ];
}
