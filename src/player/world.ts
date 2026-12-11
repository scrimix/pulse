// World view: the plant floor drawn from the layout and the recorded state. Only what the run
// recorded is shown; positions between transitions are interpolated as the runtime defines them.
// Robots are drawn as two fixed-length links (they bend, never stretch); gantries ride their rails.

import type { Entity, Run } from '../core/runtime';
import { fieldAt, positionOf, viewAt } from '../core/runtime';
import { distance, isPoint, isRef, type Point } from '../core/values';

const palette = ['#5aa9ff', '#a68bff', '#f0b445', '#3fd0c9', '#e86fb0', '#5fd38d'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const pts = (path: Point[]) => path.map((p) => `${p[0]},${p[1]}`).join(' ');

/** Area → color, in layout order. */
export function areaColors(run: Run): Map<string, string> {
  return new Map([...run.model.areas.keys()].map((name, k) => [name, palette[k % palette.length]]));
}

function areaOf(run: Run): (id: string) => string | undefined {
  const members = new Map<string, string>();
  for (const [area, exprs] of run.model.areas) for (const e of exprs) if (!members.has(e.src)) members.set(e.src, area);
  return (id) => members.get(id) ?? members.get(run.deviceNodes.get(id)?.device ?? '');
}

function bounds(run: Run): string {
  const points: Point[] = [];
  for (const entity of run.views[0].state.values()) {
    for (const field of ['at', 'base', 'pos', 'carriage']) if (isPoint(entity.fields[field])) points.push(entity.fields[field] as Point);
    for (const field of ['path', 'rail']) if (Array.isArray(entity.fields[field])) points.push(...(entity.fields[field] as Point[]));
  }
  for (const outline of run.nodeOutlines.values()) points.push(...outline);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs) - 90, Math.max(...xs) + 90, Math.min(...ys) - 80, Math.max(...ys) + 60];
  return `${x0} ${y0} ${x1 - x0} ${y1 - y0}`;
}

const label = (x: number, y: number, s: string, anchor = 'middle', cls = 'lbl') =>
  `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${esc(s)}</text>`;

/** Unit vector perpendicular to a path's first segment. */
function normal(path: Point[]): Point {
  const [a, b] = [path[0], path[path.length - 1]];
  const len = distance(a, b) || 1;
  return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
}

function belt(path: Point[], body: string, roller: string, width = 62): string {
  const [a, b] = [path[path.length - 2], path[path.length - 1]];
  const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const mid: Point = [(path[0][0] + b[0]) / 2, (path[0][1] + b[1]) / 2];
  return `<polyline points="${pts(path)}" fill="none" stroke="${body}" stroke-width="${width}" stroke-linejoin="round"/>`
    + `<polyline points="${pts(path)}" fill="none" stroke="${roller}" stroke-width="${width - 8}" stroke-dasharray="2 9" stroke-linejoin="round"/>`
    + `<path d="M-9,-10 L5,0 L-9,10" fill="none" stroke="${roller}" stroke-width="3" transform="translate(${mid[0]},${mid[1]}) rotate(${angle})"/>`;
}

/** Whether the layout has geometry to draw (a floor); records-only systems have none. */
export function hasFloor(run: Run): boolean {
  if (run.nodeOutlines.size) return true;
  for (const entity of run.views[0].state.values()) {
    for (const field of ['at', 'base', 'pos', 'carriage', 'path', 'rail']) {
      const v = entity.fields[field];
      if (isPoint(v) || (Array.isArray(v) && v.length && isPoint(v[0]))) return true;
    }
  }
  return false;
}

/** Static plant: racks, belts, CNC lines, rails, palletization zones, shield zones, robot bases. */
export function renderStatic(run: Run, svg: SVGSVGElement): void {
  svg.setAttribute('viewBox', bounds(run));
  const state = run.views[0].state;
  const under: string[] = [];
  const out: string[] = [];
  const labels: string[] = [];
  const areas: string[] = [];
  const colors = areaColors(run);
  const area = areaOf(run);
  const halo = (id: string, shape: string) => {
    const color = colors.get(area(id) ?? '');
    if (color) areas.push(shape.replace(/STROKE/g, color));
  };
  const stops: Point[] = [];
  const entities = [...state.values()].filter((e) => !run.model.kinds.get(e.kind)?.located);
  // Grouped map nodes with an outline (racks): drawn under everything, from the layout's map.
  for (const [node, outline] of run.nodeOutlines) {
    under.push(`<polyline points="${pts(outline)}" fill="none" stroke="#5a1a14" stroke-width="56"/>`);
    under.push(`<polyline points="${pts(outline)}" fill="none" stroke="#7a2a20" stroke-width="48" stroke-dasharray="1 14"/>`);
    const mid = outline[Math.floor(outline.length / 2)];
    labels.push(label(mid[0], mid[1] + 4, node, 'middle', 'lbl dim'));
  }
  // Belts that share a footprint (one above the other): draw the later-declared one on top.
  for (const entity of entities) {
    const f = entity.fields;
    const kind = entity.kind;
    if (kind === 'CncLine' && Array.isArray(f.path)) {
      const path = f.path as Point[];
      out.push(belt(path, '#55531f', '#8c8a3c', 66));
      const mid: Point = [(path[0][0] + path[path.length - 1][0]) / 2, (path[0][1] + path[path.length - 1][1]) / 2];
      const [nx, ny] = normal(path);
      out.push(`<line x1="${mid[0] + nx * 75}" y1="${mid[1] + ny * 75}" x2="${mid[0] - nx * 75}" y2="${mid[1] - ny * 75}" stroke="#3a3d44" stroke-width="46"/>`);
      labels.push(label(mid[0], mid[1] - 80 * Math.sign(ny || 1) + 4, entity.id));
      halo(entity.id, `<polyline points="${pts(path)}" fill="none" stroke="STROKE" stroke-opacity="0.35" stroke-width="84"/>`);
    } else if (kind === 'Conveyor' && Array.isArray(f.path)) {
      const path = f.path as Point[];
      const z = /return/i.test(entity.id) ? under : out;
      const storage = area(entity.id) === 'storage';
      z.push(storage ? belt(path, '#7a4a2c', '#b07a52') : /return/i.test(entity.id) ? belt(path, '#3c3850', '#6a6385', 70) : belt(path, '#1f5d62', '#3fa3aa'));
      const end = path[path.length - 1];
      const start = path[0];
      const horizontal = start[1] === end[1];
      if (!/return/i.test(entity.id)) {
        labels.push(horizontal ? label((start[0] + end[0]) / 2, start[1] - 38, entity.id) : label(start[0] + 40, (start[1] + end[1]) / 2, entity.id, 'start'));
      }
      halo(entity.id, `<polyline points="${pts(path)}" fill="none" stroke="STROKE" stroke-opacity="0.35" stroke-width="80"/>`);
    } else if (Array.isArray(f.rail)) {
      const rail = f.rail as Point[];
      const [nx, ny] = normal(rail);
      for (const side of [-1, 1]) {
        const shifted = rail.map((p) => [p[0] + nx * 34 * side, p[1] + ny * 34 * side] as Point);
        out.push(`<polyline points="${pts(shifted)}" fill="none" stroke="#5b6270" stroke-width="5"/>`);
      }
      labels.push(label(rail[0][0] - 10, rail[0][1] + 4, entity.id, 'end'));
      halo(entity.id, `<polyline points="${pts(rail)}" fill="none" stroke="STROKE" stroke-opacity="0.3" stroke-width="80"/>`);
    } else if (isPoint(f.base) && typeof f.reach === 'number') {
      out.push(`<circle cx="${f.base[0]}" cy="${f.base[1]}" r="20" fill="#2a2f38" stroke="#6b7280" stroke-width="3"/>`);
      labels.push(label(f.base[0], f.base[1] + 38, entity.id));
      halo(entity.id, `<circle cx="${f.base[0]}" cy="${f.base[1]}" r="34" fill="STROKE" fill-opacity="0.3"/>`);
    } else if (isPoint(f.at)) {
      const p = f.at as Point;
      switch (kind) {
        case 'ShelfSlot':
          out.push(`<rect x="${p[0] - 14}" y="${p[1] - 14}" width="28" height="28" rx="3" fill="#2a1512" stroke="#c0574a" stroke-width="2"/>`);
          labels.push(label(p[0], p[1] + 4, entity.id, 'middle', 'lbl small'));
          break;
        case 'PalletizationZone':
          out.push(`<rect x="${p[0] - 70}" y="${p[1] - 36}" width="140" height="72" rx="4" fill="#c07ac8" fill-opacity="0.18" stroke="#c07ac8" stroke-opacity="0.7" stroke-width="2"/>`);
          labels.push(label(p[0] + 60, p[1] - 22, entity.id, 'end', 'lbl dim'));
          halo(entity.id, `<rect x="${p[0] - 80}" y="${p[1] - 46}" width="160" height="92" fill="STROKE" fill-opacity="0.25"/>`);
          break;
        case 'ShieldZone':
          out.push(`<rect x="${p[0] - 55}" y="${p[1] - 28}" width="110" height="56" rx="3" fill="#4a3424" stroke="#8a6440" stroke-width="2"/>`);
          labels.push(label(p[0], p[1] + 46, entity.id, 'middle', 'lbl dim'));
          break;
        case 'RailStop':
          stops.push(p);
          out.push(`<line x1="${p[0] - 38}" y1="${p[1]}" x2="${p[0] + 38}" y2="${p[1]}" stroke="#7c8696" stroke-width="2" stroke-dasharray="4 4"/>`);
          labels.push(label(p[0] - 48, p[1] + 4, entity.id, 'end', 'lbl dim'));
          break;
        default:
          out.push(`<rect x="${p[0] - 40}" y="${p[1] - 30}" width="80" height="60" rx="8" fill="#26313a" stroke="#5fd38d" stroke-width="2"/>`);
          labels.push(label(p[0], p[1] + 5, entity.id));
      }
      halo(entity.id, `<circle cx="${p[0]}" cy="${p[1]}" r="30" fill="STROKE" fill-opacity="0.25"/>`);
    }
  }
  if (stops.length > 1) {
    const ys = stops.map((p) => p[1]);
    const x = stops[0][0];
    for (const dx of [-40, 40]) {
      under.unshift(`<line x1="${x + dx}" y1="${Math.min(...ys) - 40}" x2="${x + dx}" y2="${Math.max(...ys) + 40}" stroke="#5b6270" stroke-width="6"/>`);
    }
  }
  svg.innerHTML = `<g id="world-areas">${areas.join('')}</g><g>${under.join('')}</g><g>${out.join('')}</g>`
    + `<g id="world-reach"></g><g id="world-live"></g><g class="labels">${labels.join('')}</g>`;
}

/**
 * The logical map at time t (nodes on devices, like the chariot deck, move): one arrow per edge,
 * coloured by the device that serves it, used edges brighter. Edges between coinciding nodes (a belt
 * handing over to the next) have no length and are not drawn.
 */
function mapEdges(run: Run, t: number): string {
  const used = new Set(run.hops.filter((h) => h.time <= t).map((h) => `${h.from}|${h.to}|${h.device}`));
  const devices = [...new Set(run.edges.map((e) => e.device))];
  const hue = (device: string) => Math.round((devices.indexOf(device) * 137.5) % 360);
  const out: string[] = [];
  const nodes = new Map<string, Point>();
  // A node standing for several nodes (a rack) is drawn at their middle.
  const at = (node: string): Point | null => {
    const members = run.nodeMembers.get(node);
    if (!members) return positionOf(run, node, t);
    const points = members.map((m) => positionOf(run, m, t)).filter((p): p is Point => p !== null);
    if (!points.length) return null;
    return [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
  };
  for (const e of run.edges) {
    const a = at(e.from);
    const b = at(e.to);
    if (!a || !b) continue;
    nodes.set(e.from, a);
    nodes.set(e.to, b);
    const d = distance(a, b);
    if (d < 1) continue;
    // Stop short of the node so the arrowhead stays visible next to the node dot.
    const end: Point = [b[0] - ((b[0] - a[0]) * 10) / d, b[1] - ((b[1] - a[1]) * 10) / d];
    const on = used.has(`${e.from}|${e.to}|${e.device}`);
    out.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${end[0]}" y2="${end[1]}" stroke="hsl(${hue(e.device)} 70% 62%)" stroke-opacity="${on ? 0.95 : 0.4}" stroke-width="${on ? 3.5 : 2}" marker-end="url(#map-arrow)"><title>${e.from} → ${e.to} by ${e.device}</title></line>`);
  }
  for (const [id, p] of nodes) out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="#e6e6e6" fill-opacity="0.85"><title>${id}</title></circle>`);
  return `<defs><marker id="map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>${out.join('')}`;
}

/** Robot arm as two equal links from the base to the tool; a target beyond reach shows as a red gap. */
function arm(base: Point, tool: Point, reach: number, active: boolean): string {
  const link = reach / 2;
  const d = Math.min(distance(base, tool), reach - 0.01);
  const angle = Math.atan2(tool[1] - base[1], tool[0] - base[0]);
  const bend = Math.acos(Math.max(-1, Math.min(1, d / (2 * link))));
  const elbow: Point = [base[0] + link * Math.cos(angle + bend), base[1] + link * Math.sin(angle + bend)];
  const wrist: Point = [base[0] + d * Math.cos(angle), base[1] + d * Math.sin(angle)];
  const color = active ? '#8fb8f0' : '#59626f';
  const out = [
    `<line x1="${base[0]}" y1="${base[1]}" x2="${elbow[0]}" y2="${elbow[1]}" stroke="${color}" stroke-width="18" stroke-linecap="round"/>`,
    `<line x1="${elbow[0]}" y1="${elbow[1]}" x2="${wrist[0]}" y2="${wrist[1]}" stroke="${color}" stroke-width="12" stroke-linecap="round"/>`,
    `<circle cx="${base[0]}" cy="${base[1]}" r="13" fill="#1c2027" stroke="${color}" stroke-width="3"/>`,
    `<circle cx="${elbow[0]}" cy="${elbow[1]}" r="8" fill="#1c2027" stroke="${color}" stroke-width="3"/>`,
    `<rect x="${wrist[0] - 9}" y="${wrist[1] - 9}" width="18" height="18" rx="3" fill="${color}"/>`,
  ];
  if (distance(base, tool) > reach) {
    out.push(`<line x1="${wrist[0]}" y1="${wrist[1]}" x2="${tool[0]}" y2="${tool[1]}" stroke="#ff5d5d" stroke-width="3" stroke-dasharray="6 5"/>`);
  }
  return out.join('');
}

function gantry(entity: Entity, carriage: Point, lift: number, active: boolean): string {
  const rail = entity.fields.rail as Point[];
  const [nx, ny] = normal(rail);
  const color = active ? '#8fb8f0' : '#59626f';
  const size = 26 - lift * 8;
  return `<line x1="${carriage[0] + nx * 46}" y1="${carriage[1] + ny * 46}" x2="${carriage[0] - nx * 46}" y2="${carriage[1] - ny * 46}" stroke="${color}" stroke-width="14" stroke-linecap="square" opacity="0.9"/>`
    + `<rect x="${carriage[0] - 18}" y="${carriage[1] - 18}" width="36" height="36" rx="4" fill="#1c2027" stroke="${color}" stroke-width="3"/>`
    + `<rect x="${carriage[0] - size / 2}" y="${carriage[1] - size / 2}" width="${size}" height="${size}" rx="2" fill="${color}" opacity="${0.4 + lift * 0.6}"/>`;
}

/** Moving things at time t: robots, gantries, the chariot, located entities, and active violations. */
export function renderLive(run: Run, svg: SVGSVGElement, t: number): void {
  const layer = svg.querySelector('#world-live');
  const reachLayer = svg.querySelector('#world-reach');
  if (!layer) return;
  const view = viewAt(run, t);
  const below: string[] = [];
  const above: string[] = [];
  const reach: string[] = [];
  const running = new Set(run.actions.filter((a) => a.start.time <= t && (!a.end || a.end.time > t)).map((a) => a.device));
  for (const entity of view.state.values()) {
    const f = entity.fields;
    const active = running.has(entity.id);
    if (isPoint(f.base) && typeof f.reach === 'number' && f.tool !== undefined) {
      const tool = fieldAt(run, entity.id, 'tool', t) as Point;
      if (active) reach.push(`<circle cx="${f.base[0]}" cy="${f.base[1]}" r="${f.reach}" fill="#5aa9ff" fill-opacity="0.04" stroke="#5aa9ff" stroke-opacity="0.3" stroke-dasharray="6 8"/>`);
      above.push(arm(f.base as Point, tool, f.reach, active));
    } else if (Array.isArray(f.rail) && f.carriage !== undefined) {
      above.push(gantry(entity, fieldAt(run, entity.id, 'carriage', t) as Point, Number(fieldAt(run, entity.id, 'lift', t) ?? 0), active));
    } else if (f.pos !== undefined && f.deckReach !== undefined) {
      const p = fieldAt(run, entity.id, 'pos', t) as Point;
      below.push(`<rect x="${p[0] - 36}" y="${p[1] - 52}" width="72" height="104" rx="6" fill="#15302e" stroke="#3fd0c9" stroke-width="${active ? 4 : 2}"/>`);
      below.push(`<rect x="${p[0] - 26}" y="${p[1] - 42}" width="52" height="84" rx="3" fill="none" stroke="#3fd0c9" stroke-opacity="0.4" stroke-dasharray="4 4"/>`);
      below.push(label(p[0], p[1] + 70, entity.id, 'middle', 'lbl dim'));
    }
  }
  const located = [...view.state.values()].filter((e) => run.model.kinds.get(e.kind)?.located);
  const depth = (kind: string) => (run.model.kinds.get(kind)?.carries ? 0 : kind === 'Shield' ? 1 : 2);
  const items: string[] = [];
  for (const m of located.sort((a, b) => depth(a.kind) - depth(b.kind))) {
    const p = positionOf(run, m.id, t);
    if (!p) continue;
    if (run.model.kinds.get(m.kind)!.carries) {
      items.push(`<rect x="${p[0] - 60}" y="${p[1] - 32}" width="120" height="64" rx="3" fill="#5a4026" stroke="#c09060" stroke-width="2"/>`);
      items.push(`<path d="M${p[0] - 60},${p[1] - 10} h120 M${p[0] - 60},${p[1] + 10} h120" stroke="#c09060" stroke-opacity="0.5"/>`);
    } else if (m.kind === 'Shield') {
      items.push(`<rect x="${p[0] - 54}" y="${p[1] - 28}" width="108" height="56" rx="2" fill="#7a828f" stroke="#c3cad4" stroke-width="1.5" opacity="0.92"/>`);
    } else {
      const milled = m.fields.milled != null;
      items.push(`<rect x="${p[0] - 30}" y="${p[1] - 20}" width="60" height="40" rx="2" fill="${milled ? '#9fe0b4' : '#eceff3'}" stroke="#20242b" stroke-width="2"/>`);
      if (milled) items.push(`<path d="M${p[0] - 18},${p[1] - 8} h36 M${p[0] - 18},${p[1] + 8} h36" stroke="#2f7a4a" stroke-width="3"/>`);
      items.push(label(p[0], p[1] - 26, m.id, 'middle', 'lbl part'));
    }
  }
  for (const v of run.violations.filter((x) => x.start.time <= t && (!x.end || x.end.time > t))) {
    const p = positionOf(run, v.key, t);
    if (p) items.push(`<circle cx="${p[0]}" cy="${p[1]}" r="48" fill="none" stroke="#ff5d5d" stroke-width="4"><title>${esc(v.constraint)}: ${esc(v.detail)}</title></circle>`);
  }
  layer.innerHTML = `<g class="map-edges">${mapEdges(run, t)}</g>` + below.join('') + items.join('') + above.join('');
  if (reachLayer) reachLayer.innerHTML = reach.join('');
}
