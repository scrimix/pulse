import type { ConstraintDef, Ctx, EntityDef, Message } from '../core/sim.ts';
import type { FurnitureSet, readFurnitureSeed } from './furnitureSeed.ts';
import { materialPoint, type Carry, type MaterialLocation } from './materialGeometry.ts';

type Seed = ReturnType<typeof readFurnitureSeed>;
type StartingState = NonNullable<ReturnType<Seed['states']['get']>>;
type PartLocation = MaterialLocation;
type PalletState = {
  started: boolean;
  complete: boolean;
  storedAtStart: string[];
  packingHistory: string[];
};

function componentsInOrder(recipe: FurnitureSet) {
  return recipe.packingOrder.length
    ? recipe.packingOrder.map((component) => recipe.components.find(({ id }) => id === component)!)
    : recipe.components;
}

function sameBlank(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// The script supplies all work choices. These handlers record their physical results.
export const palletCommands = {
  StorePart: 'Robot',
  FeedWarehouse: 'Robot',
  PartOnWarehouseFeed: 'ConveyorSection',
  FeedCnc: 'Robot',
  PartOnCncFeed: 'ConveyorSection',
  RunOutfeed: 'ConveyorSection',
  MovePart: 'ConveyorSection',
  StartTransferredPart: 'ConveyorSection',
  PickShield: 'Gantry',
  SlideShieldToZone: 'Chariot',
  BeginPallet: 'PalletizingZone',
  Mill: 'Cnc',
  PlaceOnPallet: 'Robot',
  CompletePackage: 'PalletizingZone',
  EnableChariot: 'Chariot',
  LoadPallet: 'Chariot',
} as const;

export function palletEntities(start: StartingState): EntityDef[] {
  return [...start.pallets].flatMap(([id, pallet]) => [
    {
      id,
      kind: 'Package',
      owner: 'PhysicalLine',
      state: { location: { device: pallet.zone }, started: false, complete: false, storedAtStart: [], packingHistory: [] },
    },
    {
      id: `${id}Plan`,
      kind: 'PackingPlan',
      owner: 'Palletization',
      state: { package: id, set: pallet.set, parts: pallet.parts, shield: pallet.shield },
    },
  ]);
}

export function installPalletCommands(ctx: Ctx, kind: string, seed: Seed, start: StartingState, observe: (ctx: Ctx, message: Message) => void) {
  function on(type: keyof typeof palletCommands, handle: (payload: Record<string, string>, sender: string) => void) {
    if (palletCommands[type] !== kind) return;
    ctx.on(type, (msg) => {
      handle(msg.payload as Record<string, string>, msg.from);
      observe(ctx, msg);
    });
  }

  const checkPart = (id: string) => {
    if (!seed.parts.has(id)) throw new Error(`unknown part ${id}`);
  };
  const checkPallet = (id: string) => {
    const pallet = start.pallets.get(id);
    if (!pallet) throw new Error(`unknown pallet ${id}`);
    const location = ctx.see(id).location as { device: string };
    if (kind === 'PalletizingZone' && location.device !== ctx.module) throw new Error(`${id} is at ${location.device}, not ${ctx.module}`);
  };

  function take(part: string, target: PartLocation) {
    const robot = ctx.module;
    if (ctx.see(robot).phase !== 'Idle') throw new Error(`${robot} is busy`);
    const pick = materialPoint(seed, ctx.see(part).location as PartLocation | null, ctx.see);
    const place = materialPoint(seed, target, ctx.see);
    ctx.set(robot, { phase: 'Placing' });
    ctx.set(part, { location: { device: robot }, carry: { robot, pick, place } satisfies Carry });
  }

  function ride(part: string, from: 'entry' | 'work', to: 'work' | 'end', done: () => void) {
    const section = ctx.module;
    const belt = seed.devices.get(section)?.section;
    if (!belt?.enabled || !belt.path) throw new Error(`${section} cannot carry material without an enabled path`);
    const fromIndex = from === 'entry' ? 0 : belt.workIndex!;
    const toIndex = to === 'end' ? belt.path.length - 1 : belt.workIndex!;
    const duration = belt.travelSeconds;
    ctx.set(part, { motion: { path: belt.path.slice(fromIndex, toIndex + 1), start: ctx.now(), end: ctx.now() + duration } });
    ctx.after(duration, `${part} reaches ${section}.${to}`, () => {
      ctx.set(part, { location: { section, position: to }, motion: null });
      done();
    });
  }

  on('FeedWarehouse', ({ part, section }) => {
    checkPart(part);
    const robot = seed.devices.get(ctx.module);
    if (robot?.role !== 'warehouse') throw new Error(`${ctx.module} is not a warehouse robot`);
    if (section !== 'rackFeed' || !seed.devices.get(section)?.section) throw new Error(`${section} is not the warehouse feed`);
    const location = ctx.see(part).location as { source?: string } | null;
    if (location?.source !== 'mll') throw new Error(`${part} is not at the MLL pickup`);
    take(part, { section, position: 'entry' });
    ctx.after(robot.processSeconds ?? 0, `${ctx.module} places ${part} on ${section}`, () => {
      ctx.set(ctx.module, { phase: 'Idle' });
      ctx.send(section, 'PartOnWarehouseFeed', { part });
    });
  });

  on('PartOnWarehouseFeed', ({ part }, robot) => {
    checkPart(part);
    const section = ctx.module;
    if (section !== 'rackFeed') throw new Error(`${section} is not the warehouse feed`);
    const location = ctx.see(part).location as PartLocation;
    if (location.device !== robot) throw new Error(`${robot} does not hold ${part}`);
    ctx.set(part, { location: { section, position: 'entry' }, carry: null });
    ride(part, 'entry', 'end', () => ctx.send('Warehouse', 'WarehouseFeedReady', { part }));
  });

  on('StorePart', ({ part, slot }, sender) => {
    checkPart(part);
    if (seed.devices.get(ctx.module)?.role !== 'warehouse') throw new Error(`${ctx.module} is not a warehouse robot`);
    if (seed.devices.get(slot)?.kind !== 'ShelfSlot') throw new Error(`unknown shelf slot ${slot}`);
    const location = ctx.see(part).location as PartLocation | null;
    if (location?.section !== 'rackFeed' || location.position !== 'end') throw new Error(`${part} is not ready at the warehouse feed`);
    take(part, { slot });
    ctx.after(0, `${ctx.module} places ${part} in ${slot}`, () => {
      ctx.set(part, { location: { slot }, carry: null });
      ctx.set(ctx.module, { phase: 'Idle' });
      ctx.send(sender, 'PartStored', { part, slot });
    });
  });

  on('PickShield', ({ shield, chariot }, sender) => {
    const stock = seed.shields.get(shield);
    if (!stock) throw new Error(`unknown shield ${shield}`);
    if (!seed.devices.get(chariot)?.rail) throw new Error(`unknown rail chariot ${chariot}`);
    const vehicle = ctx.see(chariot);
    if (vehicle.enabled || vehicle.deckEnabled || vehicle.loading || (vehicle.location as { at: string }).at !== 'shieldPickup') {
      throw new Error(`${chariot} is not ready at shieldPickup`);
    }
    if ((ctx.see(shield).location as PartLocation).device !== stock.stack) throw new Error(`${shield} is not on ${stock.stack}`);
    if (ctx.see(ctx.module).holding) throw new Error(`${ctx.module} is busy`);
    const duration = seed.devices.get(ctx.module)?.processSeconds ?? 0;
    ctx.set(ctx.module, { holding: shield });
    ctx.set(chariot, { loading: shield });
    ctx.set(shield, { location: { device: ctx.module }, motion: { from: stock.stack, to: chariot, start: ctx.now(), end: ctx.now() + duration } });
    ctx.after(duration, `${ctx.module} loads ${shield} onto ${chariot}`, () => {
      ctx.set(shield, { location: { device: chariot }, motion: null });
      ctx.set(ctx.module, { holding: null });
      ctx.set(chariot, { loading: null });
      ctx.send(sender, 'ShieldLoaded', { shield, chariot });
    });
  });

  on('BeginPallet', ({ package: id }, sender) => {
    checkPallet(id);
    if (ctx.see(id).started) throw new Error(`pallet ${id} has already started`);
    const storedAtStart = [...seed.parts.keys()].filter((part) => (ctx.see(part).location as PartLocation | null)?.slot);
    ctx.set(id, { started: true, storedAtStart });
    ctx.send(sender, 'PalletStarted', { package: id });
  });

  on('FeedCnc', ({ part, lane }) => {
    checkPart(part);
    const robot = seed.devices.get(ctx.module);
    if (robot?.role !== 'warehouse') throw new Error(`${ctx.module} is not a warehouse robot`);
    if (!seed.devices.get(lane)?.section?.workIndex) throw new Error(`${lane} is not a CNC lane`);
    const location = ctx.see(part).location as PartLocation | null;
    if (!location?.slot) throw new Error(`${part} is not in a shelf slot`);
    take(part, { section: lane, position: 'entry' });
    ctx.after(robot.processSeconds ?? 0, `${ctx.module} places ${part} on ${lane}`, () => {
      ctx.set(ctx.module, { phase: 'Idle' });
      ctx.send(lane, 'PartOnCncFeed', { part });
    });
  });

  on('PartOnCncFeed', ({ part }, robot) => {
    checkPart(part);
    if (!seed.devices.get(ctx.module)?.section?.workIndex) throw new Error(`${ctx.module} is not a CNC lane`);
    if ((ctx.see(part).location as PartLocation | null)?.device !== robot) throw new Error(`${robot} does not hold ${part}`);
    ctx.set(part, { location: { section: ctx.module, position: 'entry' }, carry: null });
    ride(part, 'entry', 'work', () => ctx.send('Machining', 'AtCnc', { part }));
  });

  on('Mill', ({ part, layout }, sender) => {
    checkPart(part);
    const machine = seed.devices.get(ctx.module)!;
    const material = ctx.see(part);
    const location = material.location as PartLocation | null;
    if (location?.section !== machine.lane || location?.position !== 'work' || material.motion) {
      throw new Error(`${part} is not stopped at ${ctx.module}'s work point`);
    }
    ctx.after(machine.processSeconds ?? 0, `${part} finishes CNC`, () => {
      ctx.set(part, { actualMilling: layout });
      ctx.send(sender, 'Milled', { part, actualLayout: layout });
    });
  });

  on('RunOutfeed', ({ part }) => {
    checkPart(part);
    const material = ctx.see(part);
    const location = material.location as PartLocation | null;
    if (location?.section !== ctx.module || location.position !== 'work' || material.motion || !material.actualMilling) {
      throw new Error(`${part} is not ready on ${ctx.module}`);
    }
    ride(part, 'work', 'end', () => ctx.send('Conveyors', 'OutfeedReady', { part }));
  });

  on('MovePart', ({ part, to }) => {
    checkPart(part);
    if (!seed.devices.get(to)?.section?.path) throw new Error(`${to} has no conveyor path`);
    ctx.set(part, { location: { section: to, position: 'entry' }, motion: null });
    ctx.send(to, 'StartTransferredPart', { part });
  });

  on('StartTransferredPart', ({ part }) => {
    checkPart(part);
    const location = ctx.see(part).location as PartLocation | null;
    if (location?.section !== ctx.module || location.position !== 'entry') throw new Error(`${part} is not at the entry of ${ctx.module}`);
    if (seed.devices.get(ctx.module)?.section?.workIndex) {
      ride(part, 'entry', 'work', () => ctx.send('Machining', 'AtCnc', { part }));
    } else {
      ride(part, 'entry', 'end', () => ctx.send('Palletization', 'PartAtPickup', { part }));
    }
  });

  on('PlaceOnPallet', ({ part, package: id }, sender) => {
    checkPart(part);
    checkPallet(id);
    const robot = seed.devices.get(ctx.module);
    const palletLocation = ctx.see(id).location as PartLocation;
    if (robot?.role !== 'palletizing' || seed.devices.get(palletLocation.device ?? '')?.kind !== 'PalletizingZone') {
      throw new Error(`${ctx.module} needs a palletizing zone to place ${id}`);
    }
    const pick = ctx.see(part).location as PartLocation | null;
    if (pick?.section !== 'central' || pick.position !== 'end') throw new Error(`${part} is not at the central pickup`);
    take(part, { package: id });
    ctx.after(robot.processSeconds ?? 0, `${ctx.module} places ${part} on ${id}`, () => {
      const packingHistory = ctx.see(id).packingHistory as string[];
      ctx.set(part, { location: { package: id }, carry: null });
      ctx.set(id, { packingHistory: [...packingHistory, part] });
      ctx.set(ctx.module, { phase: 'Idle' });
      ctx.send(sender, 'PartPacked', { part, package: id });
    });
  });

  on('CompletePackage', ({ package: id }, sender) => {
    checkPallet(id);
    ctx.set(id, { complete: true });
    ctx.send(sender, 'PackageCompleted', { package: id });
  });

  on('EnableChariot', ({ stop }, sender) => {
    const rail = seed.devices.get(ctx.module)?.rail;
    if (!rail?.stops.includes(stop)) throw new Error(`${stop} is not on ${ctx.module}'s rail`);
    const chariot = ctx.see(ctx.module);
    if (chariot.enabled) throw new Error(`${ctx.module} is already moving`);
    if (chariot.deckEnabled) throw new Error(`${ctx.module}'s deck is running`);
    if (chariot.loading) throw new Error(`${ctx.module} is still loading ${chariot.loading}`);
    const { at: from } = chariot.location as { at: string };
    const duration = seed.devices.get(ctx.module)?.processSeconds ?? 0;
    ctx.set(ctx.module, { enabled: true, motion: { from, to: stop, start: ctx.now(), end: ctx.now() + duration } });
    ctx.after(duration, `${ctx.module} reaches rail stop ${stop}`, () => {
      ctx.set(ctx.module, { enabled: false, location: { at: stop }, motion: null });
      ctx.send(sender, 'ChariotArrived', { stop });
    });
  });

  on('SlideShieldToZone', ({ shield, zone }) => {
    if (!seed.shields.has(shield)) throw new Error(`unknown shield ${shield}`);
    if (seed.devices.get(zone)?.kind !== 'PalletizingZone') throw new Error(`unknown palletizing zone ${zone}`);
    const vehicle = ctx.see(ctx.module);
    if (vehicle.enabled || vehicle.deckEnabled || vehicle.loading || (vehicle.location as { at: string }).at !== zone) {
      throw new Error(`${ctx.module} is not ready to unload at ${zone}`);
    }
    if ((ctx.see(shield).location as PartLocation).device !== ctx.module) throw new Error(`${shield} is not on ${ctx.module}`);
    const duration = seed.devices.get(ctx.module)!.rail!.deckSeconds;
    ctx.set(ctx.module, { deckEnabled: true });
    ctx.set(shield, { motion: { from: ctx.module, to: zone, start: ctx.now(), end: ctx.now() + duration } });
    ctx.after(duration, `${ctx.module} slides ${shield} into ${zone}`, () => {
      ctx.set(ctx.module, { deckEnabled: false });
      ctx.set(shield, { location: { device: zone }, arrivedAt: ctx.now(), motion: null });
      ctx.send('Palletization', 'ShieldArrived', { shield, zone });
    });
  });

  on('LoadPallet', ({ package: id, zone }, sender) => {
    checkPallet(id);
    const chariot = ctx.module;
    const pallet = ctx.see(id);
    if (!pallet.complete || (pallet.location as PartLocation).device !== zone) {
      throw new Error(`${id} is not a completed pallet at ${zone}`);
    }
    const chariotState = ctx.see(chariot);
    if (chariotState.enabled || chariotState.deckEnabled || (chariotState.location as { at: string }).at !== zone) {
      throw new Error(`${chariot} must be docked at ${zone} for ${ctx.module} to load ${id}`);
    }
    if (chariotState.loading) throw new Error(`${chariot} is already loading ${chariotState.loading}`);
    const duration = seed.devices.get(chariot)!.rail!.deckSeconds;
    ctx.set(chariot, { deckEnabled: true, loading: id });
    ctx.set(id, { motion: { fromZone: zone, chariot, start: ctx.now(), end: ctx.now() + duration } });
    ctx.after(duration, `${ctx.module} slides ${id} onto ${chariot}`, () => {
      ctx.set(id, { location: { device: chariot }, motion: null });
      ctx.set(chariot, { deckEnabled: false, loading: null });
      ctx.send(sender, 'PalletLoaded', { package: id, chariot });
    });
  });

}

export function palletConstraints(seed: Seed, start: StartingState): ConstraintDef[] {
  const parts = [...seed.parts.keys()];
  const pallets = [...start.pallets.keys()];
  return [
    {
      id: 'NoPartOverlap', label: 'One part per shelf slot', kind: 'physical', entities: parts,
      check(get) {
        const slots = new Map<string, string[]>();
        for (const part of parts) {
          const slot = (get(part).location as PartLocation | null)?.slot;
          if (!slot) continue;
          const occupants = slots.get(slot) ?? [];
          occupants.push(part);
          slots.set(slot, occupants);
        }
        return [...slots].flatMap(([slot, occupants]) => occupants.length > 1
          ? [{ key: slot, detail: `${slot} contains ${occupants.join(', ')}`, entities: [slot, ...occupants] }] : []);
      },
    },
    {
      id: 'ShieldBeforeParts', label: 'Shield arrives before furniture parts', kind: 'obligation', entities: pallets,
      check(get) {
        return [...start.pallets].flatMap(([id, plan]) => {
          const arrivals = plan.parts.map((part) => get(part).arrivedAt).filter((time): time is number => typeof time === 'number');
          if (!arrivals.length) return [];
          const shield = get(plan.shield);
          const first = Math.min(...arrivals);
          if ((shield.location as PartLocation | null)?.device === plan.zone &&
            typeof shield.arrivedAt === 'number' && shield.arrivedAt < first) return [];
          return [{ key: id, detail: `${plan.shield} was missing from ${plan.zone} before the first part arrived at ${first}s`, entities: [id, plan.zone, plan.shield] }];
        });
      },
    },
    {
      id: 'FullSetBeforePalletizing', label: 'Full set stored before palletizing', kind: 'obligation', entities: pallets,
      check(get) {
        return pallets.flatMap((id) => {
          const { parts: plan, set } = get(`${id}Plan`) as { parts: string[]; set: string };
          const pallet = get(id) as unknown as PalletState;
          if (!pallet.started && !pallet.packingHistory.length) return [];
          const missing = plan.filter((part) => !pallet.storedAtStart.includes(part));
          if (missing.length) return [{ key: id, detail: `${id} started before ${missing.join(', ')} reached the shelves`, entities: [id, ...missing] }];
          const requirements = componentsInOrder(get(set) as unknown as FurnitureSet);
          const mismatched = plan.filter((part, i) => !sameBlank(get(part).blank, requirements[i].blank));
          return mismatched.length ? [{ key: id, detail: `${id} started with mismatched blanks ${mismatched.join(', ')}`, entities: [id, ...mismatched] }] : [];
        });
      },
    },
    {
      id: 'CorrectFurnitureSet', label: 'Correct furniture set and packing sequence', kind: 'quality', entities: pallets,
      check(get) {
        return pallets.flatMap((id) => {
          const { parts: planned, set } = get(`${id}Plan`) as { parts: string[]; set: string };
          const recipe = get(set) as unknown as FurnitureSet;
          const { packingHistory, complete } = get(id) as unknown as PalletState;
          const components = componentsInOrder(recipe);
          const matches = (part: string, position: number) => {
            const expected = recipe.packingOrder.length ? position : planned.indexOf(part);
            const component = components[expected];
            const actual = get(part);
            return planned[expected] === part && !!component &&
              actual.actualMilling === component.millingLayout &&
              sameBlank(actual.blank, component.blank) &&
              (actual.location as PartLocation | null)?.package === id;
          };
          const wrong = packingHistory.findIndex((part, i) => packingHistory.indexOf(part) !== i || !matches(part, i));
          if (wrong < 0 && (!complete || packingHistory.length === components.length)) return [];
          const detail = wrong >= 0 ? `${id} has the wrong part or machining at position ${wrong + 1}`
            : `${id} was completed with ${packingHistory.length}/${components.length} parts`;
          return [{ key: id, detail, entities: [id, ...packingHistory] }];
        });
      },
    },
  ];
}
