type Blank = {
  type: string;
  color: string;
  sizeMm: [number, number];
  lining: { material: string; side: string } | null;
};

export type FurnitureSet = {
  components: { id: string; blank: Blank; millingLayout: string }[];
  packingOrder: string[];
};

export type Position = { x: number; y: number };
type Section = { next: string | null; enabled: boolean; travelSeconds: number; path?: Position[]; workIndex?: number };
type Device = {
  kind: string; section?: Section; rack?: string; position?: number; processSeconds?: number;
  role?: string; zones?: string[]; point?: Position; dock?: Position; reach?: number; lane?: string;
  rail?: { startAt: string; stops: string[]; deckSeconds: number; deckReach: number };
};
type Batch = { source: string; parts: string[] };
type StartingPackage = { section: string; position: 'entry' | 'end'; parts: string[] };
type PalletPlan = { zone: string; set: string; parts: string[]; shield: string };
type StartingState = { packages: Map<string, StartingPackage>; pallets: Map<string, PalletPlan>; pendingParts: string[] };

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
}

function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a nonempty string`);
  return value;
}

function scalar(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error(`${label} must be positive`);
  return value;
}

function point(value: unknown, label: string): Position {
  const values = list(value, label);
  if (values.length !== 2 || !values.every((item) => typeof item === 'number' && Number.isFinite(item))) {
    throw new Error(`${label} needs two coordinates`);
  }
  return { x: values[0] as number, y: values[1] as number };
}

function ids(value: unknown, label: string): string[] {
  const entries = list(value, label).map((item, i) => text(item, `${label}[${i}]`));
  if (new Set(entries).size !== entries.length) throw new Error(`${label} contains a duplicate ID`);
  return entries;
}

function table<T>(value: unknown, label: string, read: (row: Record<string, unknown>, at: string) => T): Map<string, T> {
  return new Map(Object.entries(object(value, label)).map(([id, row]) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) throw new Error(`${label} has an invalid ID ${JSON.stringify(id)}`);
    const at = `${label}.${id}`;
    return [id, read(object(row, at), at)];
  }));
}

function blank(row: Record<string, unknown>, at: string): Blank {
  const size = list(row.sizeMm, `${at}.sizeMm`);
  if (size.length !== 2) throw new Error(`${at}.sizeMm needs two dimensions`);
  const lining = row.lining === null ? null : object(row.lining, `${at}.lining`);
  return {
    type: text(row.type, `${at}.type`),
    color: text(row.color, `${at}.color`),
    sizeMm: [scalar(size[0], `${at}.sizeMm[0]`), scalar(size[1], `${at}.sizeMm[1]`)],
    lining: lining && { material: text(lining.material, `${at}.lining.material`), side: text(lining.side, `${at}.lining.side`) },
  };
}

export function readFurnitureSeed(value: unknown) {
  const root = object(value, 'seed');
  const furnitureSets = table<FurnitureSet>(root.furnitureSets, 'furnitureSets', (row, at) => {
    const components = list(row.components, `${at}.components`).map((value, i) => {
      const label = `${at}.components[${i}]`;
      const component = object(value, label);
      return {
        id: text(component.id, `${label}.id`),
        blank: blank(object(component.blank, `${label}.blank`), `${label}.blank`),
        millingLayout: text(component.millingLayout, `${label}.millingLayout`),
      };
    });
    const packingOrder = ids(row.packingOrder ?? [], `${at}.packingOrder`);
    const componentIds = new Set(components.map((component) => component.id));
    if (componentIds.size !== components.length) throw new Error(`${at} contains a duplicate component ID`);
    if (packingOrder.some((id) => !componentIds.has(id))) throw new Error(`${at}.packingOrder references an unknown component`);
    if (packingOrder.length && packingOrder.length !== components.length) throw new Error(`${at}.packingOrder must list each component`);
    return { components, packingOrder };
  });

  const parts = table(root.parts, 'parts', blank);
  const devices = table<Device>(root.devices, 'devices', (row, at) => {
    const kind = text(row.kind, `${at}.kind`);
    const anchor = row.point === undefined ? undefined : point(row.point, `${at}.point`);
    if (kind === 'Chariot') {
      const startAt = text(row.startAt, `${at}.startAt`);
      const stops = ids(row.railStops, `${at}.railStops`);
      if (!stops.includes(startAt)) throw new Error(`${at}.startAt must be on its rail`);
      const deckSeconds = scalar(row.deckSeconds, `${at}.deckSeconds`);
      const deckReach = scalar(row.deckReach, `${at}.deckReach`);
      return { kind, processSeconds: scalar(row.processSeconds, `${at}.processSeconds`), rail: { startAt, stops, deckSeconds, deckReach } };
    }
    if (kind === 'Robot') {
      const role = text(row.role, `${at}.role`);
      if (role !== 'warehouse' && role !== 'palletizing') throw new Error(`${at}.role must be warehouse or palletizing`);
      const zones = role === 'palletizing' ? ids(row.zones, `${at}.zones`) : [];
      return { kind, role, zones, point: anchor, reach: scalar(row.reach, `${at}.reach`), processSeconds: row.processSeconds === undefined ? undefined : scalar(row.processSeconds, `${at}.processSeconds`) };
    }
    if (kind === 'ShelfSlot') {
      const position = scalar(row.position, `${at}.position`);
      if (!Number.isInteger(position)) throw new Error(`${at}.position must be an integer`);
      return { kind, rack: text(row.rack, `${at}.rack`), position, point: anchor };
    }
    if (kind === 'Cnc') {
      return { kind, lane: text(row.lane, `${at}.lane`), processSeconds: scalar(row.processSeconds, `${at}.processSeconds`) };
    }
    if (kind !== 'ConveyorSection') {
      return { kind, point: anchor, dock: row.dock === undefined ? undefined : point(row.dock, `${at}.dock`),
        processSeconds: row.processSeconds === undefined ? undefined : scalar(row.processSeconds, `${at}.processSeconds`) };
    }
    if (typeof row.enabled !== 'boolean') throw new Error(`${at}.enabled must be a boolean`);
    const next = row.next === null ? null : text(row.next, `${at}.next`);
    const path = row.path === undefined ? undefined : list(row.path, `${at}.path`).map((value, i) => point(value, `${at}.path[${i}]`));
    if (path && path.length < 2) throw new Error(`${at}.path needs at least two points`);
    const workIndex = row.workIndex === undefined ? undefined : scalar(row.workIndex, `${at}.workIndex`);
    if (workIndex !== undefined && (!path || !Number.isInteger(workIndex) || workIndex >= path.length - 1)) {
      throw new Error(`${at}.workIndex must refer to an interior path point`);
    }
    return { kind, section: { next, enabled: row.enabled, travelSeconds: scalar(row.travelSeconds, `${at}.travelSeconds`), path, workIndex } };
  });
  for (const [id, device] of devices) {
    const next = device.section?.next;
    if (next && !devices.get(next)?.section) throw new Error(`devices.${id}.next references unknown conveyor section ${next}`);
    if (device.rack && devices.get(device.rack)?.kind !== 'ShelfRack') throw new Error(`devices.${id}.rack references unknown rack ${device.rack}`);
    if (device.lane && !devices.get(device.lane)?.section?.workIndex) throw new Error(`devices.${id}.lane needs a conveyor work point`);
    for (const zone of device.zones ?? []) {
      if (devices.get(zone)?.kind !== 'PalletizingZone') throw new Error(`devices.${id}.zones references unknown palletizing zone ${zone}`);
    }
    const first = devices.get(device.rail?.startAt ?? '');
    const railX = (first?.dock ?? first?.point)?.x;
    for (const stop of device.rail?.stops ?? []) {
      const station = devices.get(stop);
      const berth = station?.kind === 'PalletizingZone' ? station.dock : station?.point;
      if (!['RailStop', 'PalletizingZone', 'Sink'].includes(station?.kind ?? '') || !berth || berth.x !== railX) {
        throw new Error(`devices.${id}.railStops references invalid stop ${stop}`);
      }
    }
  }

  const shields = table(root.shields, 'shields', (row, at) => {
    const stack = text(row.stack, `${at}.stack`);
    if (devices.get(stack)?.kind !== 'ShieldStack') throw new Error(`${at}.stack references unknown shield stack ${stack}`);
    return { stack };
  });

  function checkPartIds(partIds: string[], at: string) {
    for (const id of partIds) if (!parts.has(id)) throw new Error(`${at} references unknown part ${id}`);
  }

  const batches = table<Batch>(root.batches, 'batches', (row, at) => {
    const source = text(row.source, `${at}.source`);
    if (devices.get(source)?.kind !== 'Source') throw new Error(`${at}.source references unknown source device ${source}`);
    const partIds = ids(row.parts, `${at}.parts`);
    if (!partIds.length) throw new Error(`${at}.parts must include at least one part`);
    checkPartIds(partIds, `${at}.parts`);
    return { source, parts: partIds };
  });
  const states = table<StartingState>(root.states, 'states', (row, at) => {
    const pendingParts = ids(row.pendingParts, `${at}.pendingParts`);
    checkPartIds(pendingParts, `${at}.pendingParts`);
    const placed = new Set(pendingParts);
    const packages = table<StartingPackage>(row.packages, `${at}.packages`, (pkg, label) => {
      const section = text(pkg.section, `${label}.section`);
      if (!devices.get(section)?.section) throw new Error(`${label}.section references unknown conveyor section ${section}`);
      if (pkg.position !== 'entry' && pkg.position !== 'end') throw new Error(`${label}.position must be entry or end`);
      const partIds = ids(pkg.parts, `${label}.parts`);
      checkPartIds(partIds, `${label}.parts`);
      for (const part of partIds) {
        if (placed.has(part)) throw new Error(`${label} places part ${part} more than once`);
        placed.add(part);
      }
      return { section, position: pkg.position, parts: partIds };
    });
    const pallets = table<PalletPlan>(row.pallets ?? {}, `${at}.pallets`, (pallet, label) => {
      const zone = text(pallet.zone, `${label}.zone`);
      if (devices.get(zone)?.kind !== 'PalletizingZone') throw new Error(`${label}.zone references unknown palletizing zone ${zone}`);
      const set = text(pallet.set, `${label}.set`);
      const specification = furnitureSets.get(set);
      if (!specification) throw new Error(`${label}.set references unknown furniture set ${set}`);
      const partIds = ids(pallet.parts, `${label}.parts`);
      const shield = text(pallet.shield, `${label}.shield`);
      if (!shields.has(shield)) throw new Error(`${label}.shield references unknown shield ${shield}`);
      checkPartIds(partIds, `${label}.parts`);
      if (partIds.length !== specification.components.length) throw new Error(`${label}.parts needs one part per component`);
      return { zone, set, parts: partIds, shield };
    });
    return { packages, pallets, pendingParts };
  });
  return { furnitureSets, parts, shields, devices, batches, states };
}
