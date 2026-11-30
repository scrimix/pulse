// Top-down projection of recorded cell state. Only gripper motion is simulated.
import type { State, Violation } from '../core/sim';
import type { PalletState, Part, Point, RobotState, TrackState, VIEW } from '../models/palletizer';

type View = typeof VIEW;

const PART_COLOR = { A: '#71baf0', B: '#f0bc5b', C: '#e799b8' };
const ROBOT_COLOR = { robotA: '#147a77', robotB: '#6b55a2' };
const ROBOTS = ['robotA', 'robotB'] as const;
const RED = '#ac3027';
const SEG = 148;

function effector(robot: RobotState, time: number): Point {
  if (!robot.motion) return robot.pos;
  const { from, to, t0, t1 } = robot.motion;
  const fraction = Math.min(1, Math.max(0, (time - t0) / (t1 - t0)));
  return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
}

function elbow(base: Point, tip: Point, side: number): Point {
  const dx = tip.x - base.x;
  const dy = tip.y - base.y;
  const angle = Math.atan2(dy, dx) + side * Math.acos(Math.min(1, Math.hypot(dx, dy) / (2 * SEG)));
  return { x: base.x + SEG * Math.cos(angle), y: base.y + SEG * Math.sin(angle) };
}

function part(x: number, y: number, item: Part, wrong = false): string {
  const border = wrong ? RED : '#34414a';
  return `<g>
    <rect x="${x - 13}" y="${y - 8}" width="31" height="23" rx="3" fill="#20231f" opacity=".24"/>
    <rect x="${x - 15}" y="${y - 11}" width="30" height="22" rx="3" fill="${PART_COLOR[item.type]}" stroke="${border}" stroke-width="${wrong ? 3 : 1.2}"/>
    <rect x="${x - 12}" y="${y - 8}" width="24" height="16" rx="1" fill="none" stroke="#38424b" stroke-opacity=".35"/>
    <path d="M${x - 11} ${y - 7}h22" stroke="#fff" stroke-opacity=".65"/>
    <text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="750" fill="#19272c">${item.id}</text>
  </g>`;
}

function floor(view: View, inShared: number, overlap: boolean): string {
  const { left, top, right, bottom } = view.floor;
  const { left: west, right: east } = view.shared;
  const width = right - left;
  const height = bottom - top;
  const center = (west + east) / 2;
  const joints = [115, 290, 465].map((y) => `<line x1="0" y1="${y}" x2="${view.width}" y2="${y}"/>`);
  const aisles = [80, 360, 640, 920].map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="${view.height}"/>`);
  const boundary = overlap ? RED : '#7b642b';
  return `<rect width="${view.width}" height="${view.height}" fill="#d4d9d5"/>
    <g stroke="#b4bdb8" stroke-width="1">${joints.join('')}${aisles.join('')}</g>
    <rect x="${left}" y="${top}" width="${width}" height="${height}" rx="5" fill="#f0f3ef" fill-opacity=".28" stroke="#7b8c87" stroke-width="2"/>
    <rect x="${west}" y="${top}" width="${east - west}" height="${height}" fill="${overlap ? '#f0c7bc' : '#e9dfbf'}" fill-opacity=".76" stroke="none"/>
    <line x1="${west}" y1="${top}" x2="${west}" y2="${bottom}" stroke="${boundary}" stroke-width="4" stroke-dasharray="12 6"/>
    <line x1="${east}" y1="${top}" x2="${east}" y2="${bottom}" stroke="${boundary}" stroke-width="4" stroke-dasharray="12 6"/>
    <line x1="${west}" y1="${bottom}" x2="${east}" y2="${bottom}" stroke="${boundary}" stroke-width="2"/>
    <text x="${left + 18}" y="${bottom - 16}" font-size="15" font-weight="750" fill="#286660">Robot A zone</text>
    <text x="${right - 18}" y="${bottom - 16}" text-anchor="end" font-size="15" font-weight="750" fill="#655486">Robot B zone</text>
    <text x="${center}" y="319" text-anchor="middle" font-size="17" font-weight="750" fill="#443b23">Shared zone</text>
    <text x="${center}" y="342" text-anchor="middle" font-size="14" font-weight="650" fill="${overlap ? RED : '#675934'}">${inShared}/1 robots${overlap ? ' · Overlap violation' : ''}</text>`;
}

function conveyor(id: string, pickup: Point, top: number, track: TrackState, overflow: boolean): string {
  const { x, y } = pickup;
  const bottom = y + 19;
  const railX = x - 36;
  const rollers: string[] = [];
  for (let row = top + 7; row < y - 14; row += 14) {
    rollers.push(`<rect x="${railX + 7}" y="${row}" width="58" height="8" rx="2" fill="#788a91"/>
      <line x1="${railX + 10}" y1="${row + 2}" x2="${railX + 62}" y2="${row + 2}" stroke="#c7d1d1" stroke-width="2"/>`);
  }
  const pitch = 27;
  const visible = Math.floor((y - top - 22) / pitch) + 1;
  const extra = Math.max(0, track.queue.length - visible);
  const crates = track.queue.slice(0, visible).map((item, i) => part(x, y - i * pitch, item, i >= track.capacity));
  return `<g>
    <rect x="${railX + 4}" y="${top + 6}" width="82" height="${bottom - top}" rx="4" fill="#293d38" opacity=".19"/>
    <rect x="${railX - 14}" y="${top + 18}" width="100" height="16" rx="3" fill="#85969a" stroke="#54666d" stroke-width="2"/>
    <rect x="${railX - 14}" y="${y - 34}" width="100" height="16" rx="3" fill="#85969a" stroke="#54666d" stroke-width="2"/>
    <rect x="${railX}" y="${top}" width="72" height="${bottom - top}" rx="4" fill="#35454e" stroke="${overflow ? RED : '#18282f'}" stroke-width="${overflow ? 4 : 2}"/>
    ${rollers.join('')}
    <rect x="${railX + 2}" y="${top + 3}" width="6" height="${bottom - top - 6}" rx="2" fill="#bac5c5"/>
    <rect x="${railX + 64}" y="${top + 3}" width="6" height="${bottom - top - 6}" rx="2" fill="#bac5c5"/>
    <path d="M${x - 8} ${top - 15}l8 8 8-8" fill="none" stroke="#526069" stroke-width="3"/>
    <rect x="${x - 22}" y="${y - 16}" width="44" height="32" rx="4" fill="#44555e" stroke="#f3d680" stroke-width="2"/>
    ${crates.join('')}
    <rect x="${x - 103}" y="23" width="206" height="45" rx="6" fill="#fff" stroke="${overflow ? RED : '#c9d1cc'}" stroke-width="${overflow ? 2 : 1}"/>
    <circle cx="${x - 81}" cy="45" r="11" fill="${PART_COLOR[track.type]}"/>
    <text x="${x - 81}" y="49" text-anchor="middle" font-size="12" font-weight="750" fill="#1c292d">${track.type}</text>
    <text x="${x - 61}" y="49" font-size="15" font-weight="750" fill="#26343a">${id.replace('track', 'Track ')}</text>
    <text x="${x + 88}" y="49" text-anchor="end" font-size="13" font-weight="650" fill="${overflow ? RED : '#43535b'}">${track.queue.length}/${track.capacity} queued</text>
    ${extra ? `<text x="${x + 48}" y="${top + 17}" font-size="13" font-weight="700" fill="${overflow ? RED : '#43535b'}">+${extra} upstream</text>` : ''}
    <text x="${x}" y="${bottom + 18}" text-anchor="middle" font-size="13" font-weight="650" fill="#415158">Pickup</text>
  </g>`;
}

function pallet(view: View['pallet'], state: PalletState): string {
  const { x, y, cols, rows, layer } = view;
  const colWidth = 37;
  const rowHeight = 27;
  const width = cols * colWidth + 12;
  const height = rows * rowHeight + 12;
  const left = x - width / 2;
  const top = y - height / 2;
  const layerIndex = Math.floor(Math.max(0, state.stack.length - 1) / layer);
  const slots: string[] = [];
  for (let i = 0; i < layer; i++) {
    const cx = left + 6 + (i % cols + 0.5) * colWidth;
    const cy = top + 6 + (Math.floor(i / cols) + 0.5) * rowHeight;
    const slot = layerIndex * layer + i;
    const item = state.stack[slot];
    const type = state.pattern[slot % state.pattern.length];
    if (item) {
      slots.push(part(cx, cy, item, item.type !== type));
    } else {
      const next = slot === state.stack.length;
      slots.push(`<rect x="${cx - 14}" y="${cy - 10}" width="28" height="20" rx="3" fill="#f4e8d0" stroke="${next ? '#3e4e55' : '#9f8869'}" stroke-width="${next ? 2 : 1}" stroke-dasharray="${next ? 'none' : '3 3'}"/>
        <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="${next ? 750 : 500}" fill="#534733">${type}</text>`);
    }
  }
  const slats = [0, 1, 2, 3, 4, 5, 6].map((index) => {
    const slat = left - 4 + index * 24;
    return `<rect x="${slat}" y="${top - 2}" width="21" height="${height + 4}" rx="2" fill="${index % 2 ? '#cba979' : '#b99363'}" stroke="#876749"/>
      <line x1="${slat + 4}" y1="${top + 3}" x2="${slat + 4}" y2="${top + height - 2}" stroke="#755335" stroke-opacity=".4"/>`;
  });
  return `<g>
    <text x="${x}" y="${top - 14}" text-anchor="middle" font-size="17" font-weight="750" fill="#3e3225">Pallet</text>
    <rect x="${left + 2}" y="${top + 4}" width="${width + 8}" height="${height + 6}" rx="4" fill="#413527" opacity=".25"/>
    <rect x="${left - 6}" y="${top + 5}" width="${width + 12}" height="${height - 10}" rx="3" fill="#795b3f" stroke="#5c432d" stroke-width="2"/>
    ${slats.join('')}
    ${slots.join('')}
    <text x="${x}" y="${top + height + 22}" text-anchor="middle" font-size="13" font-weight="650" fill="#514531">${state.stack.length} placed · Layer ${layerIndex + 1}</text>
  </g>`;
}

function casting(from: Point, to: Point, shoulder: boolean): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const at = orient(from, dx, dy);
  const width = shoulder ? 17 : 13;
  const shell = `M${at(6, -width)} L${at(length * 0.47, -width)} L${at(length - 10, -10)} Q${at(length + 4, -8)} ${at(length + 3, 0)} Q${at(length + 4, 8)} ${at(length - 10, 10)} L${at(length * 0.45, width)} L${at(6, width)} Q${at(-13, width - 2)} ${at(-13, 0)} Q${at(-13, 2 - width)} ${at(6, -width)}Z`;
  const ribs = [21, 27, 33].map((x) => `<path d="M${at(x, -5)} L${at(x, 5)}" stroke="#8f501f" stroke-width="3" stroke-linecap="round"/>`);
  return `<g>
    <path d="${shell}" fill="${shoulder ? '#cb701e' : '#df8933'}" stroke="#514031" stroke-width="2.5"/>
    <path d="M${at(10, 4 - width)} L${at(length * 0.47, 4 - width)} L${at(length - 13, -7)}" fill="none" stroke="#ffd79a" stroke-width="3" stroke-linecap="round"/>
    <path d="M${at(14, width - 5)} L${at(length * 0.43, width - 5)} L${at(length - 11, 7)}" fill="none" stroke="#985224" stroke-width="2"/>
    ${ribs.join('')}
  </g>`;
}

function orient(origin: Point, dx: number, dy: number) {
  const length = Math.hypot(dx, dy) || 1;
  const x = dx / length;
  const y = dy / length;
  return (along: number, across: number) => `${(origin.x + along * x - across * y).toFixed(2)} ${(origin.y + along * y + across * x).toFixed(2)}`;
}

function motor(x: number, y: number, radius: number): string {
  return `<circle cx="${x}" cy="${y}" r="${radius}" fill="#38464b" stroke="#202d31" stroke-width="2"/>
    <circle cx="${x}" cy="${y}" r="${radius - 4}" fill="#aeb9b9" stroke="#68777c" stroke-width="2"/>
    <circle cx="${x}" cy="${y}" r="${radius - 8}" fill="#68777c" stroke="#d5dbda" stroke-width="1.5"/>`;
}

function arm(id: typeof ROBOTS[number], robot: RobotState, time: number, overlap: boolean): string {
  const { base } = robot;
  const tip = effector(robot, time);
  const joint = elbow(base, tip, id === 'robotA' ? -1 : 1);
  const color = overlap ? RED : ROBOT_COLOR[id];
  const wrist = orient(tip, tip.x - joint.x, tip.y - joint.y);
  const labelY = base.y + 54;
  const bolts = [-22, 22].flatMap((dx) => [-22, 22].map((dy) =>
    `<circle cx="${base.x + dx}" cy="${base.y + dy}" r="3.5" fill="#d6ddda" stroke="#495a5d" stroke-width="1.5"/>`));
  return `<g>
    <rect x="${base.x - 26}" y="${base.y - 24}" width="63" height="63" rx="6" fill="#263730" opacity=".23"/>
    <rect x="${base.x - 31}" y="${base.y - 31}" width="62" height="62" rx="6" fill="#889899" stroke="#475859" stroke-width="2"/>
    <rect x="${base.x - 27}" y="${base.y - 27}" width="54" height="54" rx="4" fill="#a6b2b1" stroke="#c8d2ce"/>
    ${bolts.join('')}
    <circle cx="${base.x}" cy="${base.y}" r="24" fill="#626d70" stroke="#34454b" stroke-width="3"/>
    ${casting(base, joint, true)}
    ${casting(joint, tip, false)}
    ${motor(base.x, base.y, 19)}
    ${motor(joint.x, joint.y, 14)}
    <path d="M${wrist(-14, -13)} L${wrist(7, -13)} L${wrist(7, 13)} L${wrist(-14, 13)}Z" fill="#4c5e66" stroke="#253239" stroke-width="2" stroke-linejoin="round"/>
    <path d="M${wrist(-10, -10)} L${wrist(-10, 10)}" stroke="#99abad" stroke-width="5" stroke-linecap="round"/>
    <path d="M${wrist(4, -10)} L${wrist(15, -10)} L${wrist(15, -5)} L${wrist(11, -5)}" fill="none" stroke="#26373d" stroke-width="3" stroke-linejoin="round"/>
    <path d="M${wrist(4, 10)} L${wrist(15, 10)} L${wrist(15, 5)} L${wrist(11, 5)}" fill="none" stroke="#26373d" stroke-width="3" stroke-linejoin="round"/>
    ${robot.holding ? part(tip.x, tip.y, robot.holding) : ''}
    <rect x="${base.x - 65}" y="${labelY - 20}" width="130" height="42" rx="5" fill="#fcfdfa" stroke="${color}"/>
    <text x="${base.x}" y="${labelY - 3}" text-anchor="middle" font-size="15" font-weight="750" fill="${color}">${id.replace('robot', 'Robot ')}</text>
    <text x="${base.x}" y="${labelY + 14}" text-anchor="middle" font-size="13" fill="#34444a">${robot.op?.replace('track', 'track ') ?? 'Idle'}</text>
  </g>`;
}

export function renderCell(view: View, state: Record<string, State>, time: number, active: Violation[]): string {
  const robots = ROBOTS.map((id) => ({ id, state: state[id] as unknown as RobotState }));
  const shared = robots.filter((robot) => robot.state.zones.includes('X')).length;
  const overlap = active.some((violation) => violation.constraint === 'overlap');
  const overflowing = new Set(active.filter((violation) => violation.constraint === 'buffer').flatMap((violation) => violation.entities));
  return [
    '<title id="map-title">Three feed conveyors, two robots, and a pallet in the shared zone</title>',
    floor(view, shared, overlap),
    ...Object.entries(view.tracks).map(([id, pickup]) => conveyor(id, pickup, view.trackTop, state[id] as unknown as TrackState, overflowing.has(id))),
    pallet(view.pallet, state.pallet as unknown as PalletState),
    ...robots.map((robot) => arm(robot.id, robot.state, time, overlap && robot.state.zones.includes('X'))),
  ].join('\n');
}
