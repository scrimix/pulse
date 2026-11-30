import type { Run, Snapshot, TraceEntry, Violation } from '../core/sim';
import { factoryLayout, factoryRobotPositions, palletizingZones } from '../models/factoryLayout';

type Point = { x: number; y: number };
type Location = { section?: string; position?: string; device?: string; slot?: string; source?: string; package?: string };
type Motion = { start: number; end: number; path?: Point[] };
type ChariotTrip = Motion & { from: string; to: string };
type PalletTransfer = Motion & { fromZone?: string; chariot?: string };
type Delivery = TraceEntry & { message: NonNullable<TraceEntry['message']> };

export const escape = (value: unknown) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const devices: Record<string, Point> = { ...factoryLayout.centers };
factoryLayout.shieldStacks.forEach(({ id, x, y }) => { devices[id] = { x, y }; });
factoryLayout.racks.forEach(({ id, x, y }) => { devices[id] = { x, y }; });
factoryLayout.cncLanes.forEach(({ id, x, y }) => { devices[id] = { x: x + 125, y: y + 45 }; });
palletizingZones.forEach(({ id, x, y }) => { devices[id] = { x, y }; });

function line(a: Point, b: Point, k: number): Point {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function progress({ start, end }: Motion, t: number): number {
  return start === end ? 1 : Math.min(1, Math.max(0, (t - start) / (end - start)));
}

function alongPath(path: Point[], fraction: number): Point | undefined {
  const lengths = path.slice(1).map((to, i) => Math.hypot(to.x - path[i].x, to.y - path[i].y));
  let travelled = fraction * lengths.reduce((total, length) => total + length, 0);
  for (const [i, length] of lengths.entries()) {
    if (travelled <= length && length > 0) return line(path[i], path[i + 1], travelled / length);
    travelled -= length;
  }
  return path.at(-1);
}

function chariotBerth(snapshot: Snapshot, id: string): Point | undefined {
  const station = snapshot.state[id];
  return (station?.dock ?? station?.point) as Point | undefined;
}

function chariotPosition(snapshot: Snapshot, id: string, t: number): Point | undefined {
  const state = snapshot.state[id];
  const location = state?.location as { at?: string } | null;
  if (!location?.at) return;
  const berth = chariotBerth(snapshot, location.at);
  const trip = state.motion as ChariotTrip | null;
  if (!trip) return berth;
  const from = chariotBerth(snapshot, trip.from);
  const to = chariotBerth(snapshot, trip.to);
  return from && to ? line(from, to, progress(trip, t)) : berth;
}

function locationOf(snapshot: Snapshot, entity: string): Location | null {
  return snapshot.state[entity]?.location as Location | null ?? null;
}

function transportPosition(snapshot: Snapshot, id: string, t: number): Point | undefined {
  const location = locationOf(snapshot, id);
  if (!location) return;
  const motion = snapshot.state[id].motion as PalletTransfer | null;
  if (location.device) {
    if (motion?.fromZone && motion.chariot) {
      const from = (snapshot.state[motion.fromZone]?.point as Point | undefined) ?? devices[motion.fromZone];
      const to = chariotPosition(snapshot, motion.chariot, t);
      if (from && to) return line(from, to, progress(motion, t));
    }
    return devices[location.device] ?? chariotPosition(snapshot, location.device, t);
  }
  if (!location.section) return;
  const conveyor = snapshot.state[location.section];
  const path = conveyor?.path as Point[] | undefined;
  if (!path) return;
  if (motion) return alongPath(motion.path ?? path, progress(motion, t));
  if (location.position === 'work') return path[conveyor.workIndex as number];
  return location.position === 'end' ? path.at(-1) : path[0];
}

function token(id: string, position: Point, caption: string, color: string, warning = false): string {
  const width = Math.max(42, id.length * 7 + 10);
  const { x, y } = position;
  return `<g><title>${escape(caption)}</title>
    <rect x="${x - width / 2}" y="${y - 11}" width="${width}" height="22" rx="4" fill="${warning ? '#ac3027' : color}" stroke="#f9f9e9" stroke-width="1.5"/>
    <text x="${x}" y="${y + 4}" font-size="13" text-anchor="middle" font-weight="750" fill="#fff" stroke="none">${escape(id)}</text></g>`;
}

export function renderWorldState(run: Run, snapshot: Snapshot, t: number, active: Violation[]): string {
  const parts = run.model.entities.filter(({ kind }) => kind === 'Part');
  const shields = run.model.entities.filter(({ kind }) => kind === 'Shield');
  const gantries = new Set(run.model.entities.filter(({ kind }) => kind === 'Gantry').map(({ id }) => id));
  const packages = run.model.entities.filter(({ kind }) => kind === 'Package');
  const chariots = run.model.entities.filter(({ kind }) => kind === 'Chariot');
  const robots = factoryRobotPositions(run.model.entities);
  const robotPositions = new Map([...robots.palletizing, ...robots.warehouse].map(({ id, x, y, facesDown }) =>
    [id, { x, y: y + (facesDown ? 26 : -26) }]));
  const bad = new Set(active.flatMap((violation) => violation.entities));
  const positions = new Map<string, number>();
  const spaced = (p: Point): Point => {
    const key = `${Math.round(p.x)}:${Math.round(p.y)}`;
    const index = positions.get(key) ?? 0;
    positions.set(key, index + 1);
    return { x: p.x, y: p.y + index * 40 };
  };

  const highlights = [...bad].flatMap((id) => {
    const entity = snapshot.state[id];
    const path = entity?.path as Point[] | undefined;
    if (path) return [`<polyline points="${path.map(({ x, y }) => `${x},${y}`).join(' ')}" fill="none" stroke="#ad352d" stroke-opacity=".65" stroke-width="25" stroke-linecap="round"/>`];
    const origin = entity?.point as Point | undefined;
    return origin && typeof entity.reach === 'number' ? [`<circle cx="${origin.x}" cy="${origin.y}" r="${entity.reach}" fill="none" stroke="#ad352d" stroke-width="3" stroke-dasharray="5 5"/>`] : [];
  });
  const vehicles = chariots.flatMap(({ id }) => {
    const position = chariotPosition(snapshot, id, t);
    if (!position) return [];
    const { x, y } = position;
    const trip = snapshot.state[id].motion as ChariotTrip | null;
    const { at } = snapshot.state[id].location as { at: string };
    const description = trip ? `${id} travelling to ${trip.to}` : `${id} at ${at}`;
    return [`<g><title>${escape(description)}</title>
      <rect x="${x - 31}" y="${y - 26}" width="62" height="52" rx="6" fill="#425a55" stroke="#213c32" stroke-width="2"/>
      <rect x="${x - 25}" y="${y - 17}" width="50" height="34" rx="4" fill="#8ca39b" stroke="#334a42"/>
      ${[-17, -8, 1, 10, 19].map((dx) => `<path d="M${x + dx} ${y - 14}v28" stroke="#d2e1dc" stroke-width="2"/>`).join('')}
      ${[-8, 8].flatMap((dx) => [-24, 24].map((dy) => `<rect x="${x + dx - 4}" y="${y + dy - 4}" width="8" height="8" rx="2" fill="#253b35"/>`)).join('')}
      <text x="${x}" y="${y + 39}" text-anchor="middle" font-size="13" font-weight="750" fill="#233c35" stroke="none">${escape(id)}</text>
    </g>`];
  });
  const packageTokens = packages.flatMap(({ id }) => {
    const p = transportPosition(snapshot, id, t);
    if (!p) return [];
    const contents = parts.filter((part) => locationOf(snapshot, part.id)?.package === id).map((part) => part.id);
    const complete = snapshot.state[id].complete === true;
    const state = locationOf(snapshot, id);
    const position = spaced(p);
    const label = state?.section && contents.length === 1 ? contents[0] : '';
    const transfer = snapshot.state[id].motion as PalletTransfer | null;
    const where = transfer?.fromZone && transfer.chariot ? `sliding from ${transfer.fromZone} onto ${transfer.chariot}`
      : `at ${state?.section ?? state?.device}`;
    const caption = `${id} ${where}. Contains ${contents.join(', ') || 'no parts'}`;
    if (Array.isArray(snapshot.state[id].packingHistory)) {
      const { x, y } = position;
      return [`<g><title>${escape(caption)}</title>
        <rect x="${x - 23}" y="${y - 13}" width="46" height="26" rx="3" fill="${complete ? '#507d58' : '#b78655'}" stroke="${bad.has(id) ? '#ad352d' : '#4b6048'}" stroke-width="2"/>
        <path d="M${x - 17} ${y - 6}h34 M${x - 17} ${y}h34 M${x - 17} ${y + 6}h34" stroke="#e6d5a7" stroke-width="2"/>
        <text x="${x}" y="${y + 26}" text-anchor="middle" font-size="12" font-weight="750" fill="#173929" stroke="none">${escape(id)}</text>
      </g>`];
    }
    return [token(id, position, caption,
      complete ? '#28644e' : '#29577a', bad.has(id)),
    ...(label ? [
      `<text x="${position.x}" y="${position.y + 25}" text-anchor="middle" font-size="12" font-weight="700" fill="#173929" stroke="none">${escape(label)}</text>`,
    ] : [])];
  });
  const partTokens = parts.flatMap(({ id }) => {
    const location = locationOf(snapshot, id);
    if (!location || location.package) return [];
    const device = location.source ?? location.device;
    let p = device && (robotPositions.get(device) ?? (snapshot.state[device]?.point as Point | undefined) ?? devices[device]);
    if (location.section) p = transportPosition(snapshot, id, t);
    if (location.slot) {
      const slot = snapshot.state[location.slot];
      const rack = devices[String(slot.rack)];
      p = (slot.point as Point | undefined) ?? (rack && { x: rack.x - 26 + (Number(slot.position) - 1) * 26, y: rack.y + 24 });
    }
    return p ? [token(id, spaced(p), `${id} at ${location.slot ?? location.section ?? device}${snapshot.state[id].actualMilling ? ' · machined' : ''}`,
      snapshot.state[id].actualMilling ? '#52448a' : '#216f72', bad.has(id))] : [];
  });
  const shieldTokens = shields.flatMap(({ id }) => {
    const device = locationOf(snapshot, id)?.device;
    if (!device) return [];
    const position = (endpoint: string) => (snapshot.state[endpoint]?.point as Point | undefined) ?? devices[endpoint] ?? chariotPosition(snapshot, endpoint, t);
    const motion = snapshot.state[id].motion as ChariotTrip | null;
    if (motion) {
      const from = position(motion.from);
      const to = position(motion.to);
      if (!from || !to) return [];
      const p = line(from, to, progress(motion, t));
      const carriage = gantries.has(device) ? `<rect x="${p.x - 7}" y="${p.y - 31}" width="14" height="62" rx="3" fill="#655976" stroke="#41394b"/>` : '';
      return [carriage, token(id, spaced(p), `${id} moving from ${motion.from} to ${motion.to}`, '#615981', bad.has(id))];
    }
    const p = position(device);
    if (!p) return [];
    const staged = palletizingZones.some((zone) => zone.id === device);
    return [token(id, spaced({ x: p.x, y: p.y - (staged ? 25 : 0) }), `${id} at ${device}`, '#615981', bad.has(id))];
  });
  return `<g font-family="system-ui, sans-serif">${highlights.join('')}${vehicles.join('')}${packageTokens.join('')}${partTokens.join('')}${shieldTokens.join('')}</g>`;
}

const nodes: Record<string, Point> = {
  SetCatalog: { x: 540, y: 96 },
  Warehouse: { x: 205, y: 195 },
  Palletization: { x: 740, y: 218 },
  Conveyors: { x: 205, y: 370 },
  Machining: { x: 558, y: 389 },
  Shipping: { x: 915, y: 389 },
};

const groups: Record<string, string> = {
  SetCatalog: 'Set definitions',
  Warehouse: 'Storage',
  Palletization: 'Set assembly',
  Conveyors: 'Transport control',
  Machining: 'CNC control',
  Shipping: 'Pallet output',
};

const tones: Record<string, string> = {
  SetCatalog: '#e9ae76',
  Warehouse: '#80d7bb',
  Palletization: '#c9acfa',
  Conveyors: '#6abdf8',
  Machining: '#f0cc7e',
  Shipping: '#9cdb8b',
};

type LayoutNode = Point & { width: number; height: number };

function curve(a: LayoutNode, b: LayoutNode) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const boundary = (point: LayoutNode) => Math.min(point.width / (2 * Math.abs(dx)), point.height / (2 * Math.abs(dy)));
  const start = line(a, b, boundary(a));
  const end = line(b, a, boundary(b));
  const mid = line(start, end, 0.5);
  const control = { x: mid.x - dy / length * 44, y: mid.y + dx / length * 44 };
  return { start, end, control, path: `M${start.x} ${start.y}Q${control.x} ${control.y} ${end.x} ${end.y}` };
}

const route = (from: string, to: string) => `${from}/${to}`;

export function systemChannels(deliveries: Delivery[], moduleIds: string[]) {
  const layout = new Map<string, LayoutNode>(moduleIds.map((id, index) => [id, {
    ...(nodes[id] ?? { x: 20 + (index + 0.5) * 1040 / moduleIds.length, y: 468 }), width: 168, height: 62,
  }]));
  const channels = new Map<string, ReturnType<typeof curve>>();
  for (const { message } of deliveries) {
    const { from, to } = message;
    if (from === to || !layout.has(from) || !layout.has(to) || channels.has(route(from, to))) continue;
    channels.set(route(from, to), curve(layout.get(from)!, layout.get(to)!));
  }
  return { channels, layout };
}

const PULSE_SECONDS = 0.4;
const lattice = [
  ...Array.from({ length: 38 }, (_, i) => `<path d="M${(i + 1) * 28} 0v526"/>`),
  ...Array.from({ length: 18 }, (_, i) => `<path d="M0 ${(i + 1) * 28}h1080"/>`),
].join('');

export function renderSystemLayout(
  { channels, layout }: ReturnType<typeof systemChannels>,
  recent: Delivery[],
  time: number,
  selected: number | null,
  affected: ReadonlySet<string>,
): string {
  const lanes = [...channels.values()].map(({ path }) =>
    `<path d="${path}" fill="none" stroke="#50616d" stroke-width="1.5" marker-end="url(#layout-arrow)"/>`);
  const pulses = new Map<string, { event: Delivery; count: number }>();
  const active = new Set<string>();
  for (const event of recent) {
    const { from, to } = event.message;
    if (layout.has(from)) active.add(from);
    if (layout.has(to)) active.add(to);
    const key = route(from, to);
    if (!channels.has(key)) continue;
    const previous = pulses.get(key);
    pulses.set(key, { event: event.id === selected || previous?.event.id !== selected ? event : previous.event, count: (previous?.count ?? 0) + 1 });
  }
  const lit = [...pulses.values()].flatMap(({ event, count }) => {
    const { from, to, type } = event.message;
    const channel = channels.get(route(from, to));
    if (!channel) return [];
    const k = Math.min(0.92, Math.max(0.08, (time - event.time) / PULSE_SECONDS));
    const p = line(line(channel.start, channel.control, k), line(channel.control, channel.end, k), k);
    const caption = line(line(channel.start, channel.control, 0.5), line(channel.control, channel.end, 0.5), 0.5);
    const col = tones[from] ?? '#c6d4db';
    const label = count > 1 ? `${type} +${count - 1}` : type;
    const width = label.length * 7.1 + 17;
    const opacity = event.id === selected ? 1 : 1 - k * 0.4;
    return [`<g opacity="${opacity}">
      <path d="${channel.path}" fill="none" stroke="${col}" stroke-width="2.8"/>
      <circle cx="${p.x}" cy="${p.y}" r="12" fill="${col}" opacity=".2"/>
      <circle cx="${p.x}" cy="${p.y}" r="5" fill="${col}"/>
      <rect x="${caption.x - width / 2}" y="${caption.y - 29}" width="${width}" height="21" rx="4" fill="#172528" stroke="${col}" stroke-opacity=".6"/>
      <text x="${caption.x}" y="${caption.y - 14}" text-anchor="middle" font-size="13" font-weight="650" fill="${col}" stroke="none">${escape(label)}</text>
    </g>`];
  });
  const boxes = [...layout].map(([id, { x, y, width, height }]) => {
    const col = affected.has(id) ? '#ff8e86' : tones[id] ?? '#c6d4db';
    const start = x - width / 2;
    return `<g>
      <rect x="${start}" y="${y - height / 2}" width="${width}" height="${height}" rx="11" fill="#1b282d" stroke="${col}" stroke-width="${active.has(id) || affected.has(id) ? 2 : 1}" stroke-opacity="${active.has(id) || affected.has(id) ? 1 : 0.54}"/>
      <circle cx="${start + 22}" cy="${y - 10}" r="4" fill="${col}"/>
      <text x="${start + 34}" y="${y - 5}" font-size="16" font-weight="700" fill="#ebf2ed" stroke="none">${escape(id)}</text>
      <text x="${start + 34}" y="${y + 15}" font-size="13" fill="#9baeb2" stroke="none">${groups[id] ?? ''}</text>
    </g>`;
  });
  return `<title id="system-layout-title">Module layout and recorded message deliveries</title>
    <defs>
      <marker id="layout-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#687a86"/></marker>
    </defs>
    <rect width="1080" height="526" fill="#131d21"/><g fill="none" stroke="#223036">${lattice}</g>
    <g font-family="system-ui, sans-serif">${lanes.join('')}${lit.join('')}${boxes.join('')}</g>`;
}

export function recentDeliveries(deliveries: Delivery[], time: number): Delivery[] {
  return deliveries.filter((event) => event.time <= time && event.time >= time - PULSE_SECONDS);
}

export function getDeliveries(run: Run): Delivery[] {
  return run.trace.filter((event): event is Delivery => !!event.message);
}
