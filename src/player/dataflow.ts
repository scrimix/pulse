// Data flow view: the system as a data flow diagram. Modules are processes, knowledge items are data
// stores (under the module that writes them; the world's along the top), the world is the one
// external entity (people, devices, operators). Flows are declared (sends/receives, writes/reads,
// commands) and measured: what the run actually sent, read and wrote up to the current time, with a
// dot travelling along each flow as it happens. Undeclared flows (reads and writes outside declared knowledge) are orange: for the designer to judge, not errors. The world box is the modelled world: the designer's assumptions about people, devices and the environment.
// Drawn in screen pixels, like the sequence diagram.

import { itemFor as ownerItem, partyOf, type Model } from '../core/model';
import type { Run } from '../core/runtime';
import { renderStories } from './stories';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const FALLBACK = { w: 900, h: 640 };
const MOD = { w: 128, h: 46 };
const STORE = { h: 26, gap: 8 };
const CHAR = 6.6;
/** Width of bold 13px text, roughly. */
const NAME_CHAR = 7.6;

/** A module name that fits its box: one line, else two split at a capital letter, shrunk only if still too wide. */
function nameLines(name: string, width: number): { lines: string[]; size: number } {
  const fits = (lines: string[]) => Math.max(...lines.map((l) => l.length)) * NAME_CHAR <= width;
  let lines = [name];
  if (!fits(lines)) {
    const cuts = [...name.matchAll(/(?<=[a-z])(?=[A-Z])/g)].map((m) => m.index!);
    const cut = cuts.sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2))[0];
    if (cut) lines = [name.slice(0, cut), name.slice(cut)];
  }
  const longest = Math.max(...lines.map((l) => l.length)) * NAME_CHAR;
  return { lines, size: Math.max(9, Math.min(13, (13 * width) / longest)) };
}

type Kind = 'message' | 'signal' | 'command' | 'write' | 'read';
interface Flow {
  from: string;
  to: string;
  kind: Kind;
  declared: boolean;
  /** Label → times it happened in the run. */
  uses: Map<string, number[]>;
  /** Labels it is declared with (messages). */
  labels: Set<string>;
  bad: boolean;
}

const WORLD = 'world';
const store = (item: string) => `store:${item}`;

const itemFor = (model: Model, kind: string, field: string) => ownerItem(model, kind, field)?.name;

/** The boxes outside the system: the kinds of people who talk to it when stories name them, else the world. */
function outside(model: Model): string[] {
  if (!model.flows.length) return [WORLD];
  return [...new Set(model.flows.flatMap((f) => [f.from, ...f.to]))].filter((end) => !model.modules.has(end));
}

function flows(run: Run): Flow[] {
  const { model } = run;
  const all = new Map<string, Flow>();
  const flow = (from: string, to: string, kind: Kind) => {
    const key = `${from}|${to}|${kind}`;
    if (!all.has(key)) all.set(key, { from, to, kind, declared: false, uses: new Map(), labels: new Set(), bad: false });
    return all.get(key)!;
  };
  const use = (f: Flow, label: string, time: number) => {
    if (!f.uses.has(label)) f.uses.set(label, []);
    f.uses.get(label)!.push(time);
  };
  const modules = [...model.modules.values()];

  // Declared.
  const people = new Set(outside(model));
  for (const declared of model.flows) for (const to of declared.to) {
    const f = flow(declared.from, to, people.has(declared.from) ? 'signal' : 'message');
    f.declared = true;
    f.labels.add(declared.message);
  }
  const sent = new Set(modules.flatMap((m) => m.sends));
  for (const m of modules) {
    if (!model.flows.length) for (const type of m.sends) for (const r of modules.filter((x) => x.receives.includes(type))) {
      const f = flow(m.name, r.name, 'message');
      f.declared = true;
      f.labels.add(type);
    }
    if (!model.flows.length) for (const type of m.receives.filter((x) => !sent.has(x))) {
      const f = flow(WORLD, m.name, 'signal');
      f.declared = true;
      f.labels.add(type);
    }
    if (m.commands.length) {
      const f = flow(m.name, WORLD, 'command');
      f.declared = true;
      for (const c of m.commands) f.labels.add(`${c.kind}.${c.action}`);
    }
    for (const item of m.writes) {
      flow(m.name, store(item), 'write').declared = true;
      flow(store(item), m.name, 'read').declared = true;
    }
    for (const item of m.reads) flow(store(item), m.name, 'read').declared = true;
  }

  // Measured.
  for (const msg of run.messages) {
    const [from, to] = model.flows.length ? [partyOf(model, msg.from), partyOf(model, msg.to)] : [msg.from, msg.to];
    const f = flow(from, to, people.has(from) ? 'signal' : 'message');
    if (!f.declared) f.bad = from !== WORLD;
    use(f, msg.emitter ? `${msg.type} (${msg.emitter})` : msg.type, msg.time);
  }
  for (const a of run.actions) if (a.module) use(flow(a.module, WORLD, 'command'), `${a.device}.${a.action}`, a.start.time);
  for (const e of run.events) {
    if (e.kind === 'decision' || e.kind === 'disturbance' || e.kind === 'message') {
      for (const w of e.writes) {
        // Only what a step wrote itself: not device actions it started, physics or defaults.
        const writer = e.kind === 'disturbance' ? WORLD : w.module;
        if (!writer) continue;
        const entity = run.views[e.index]?.state.get(w.entity);
        const item = entity && itemFor(model, entity.kind, w.field);
        if (!item) continue;
        const f = flow(writer, store(item), 'write');
        if (!f.declared && writer !== WORLD) f.bad = true;
        use(f, `${entity.kind}.${w.field}`, e.time);
      }
    }
    if (e.module) {
      for (const r of e.reads ?? []) {
        if (!r.item) continue;
        const f = flow(store(r.item), e.module, 'read');
        if (r.outside) f.bad = true;
        use(f, r.fact, e.time);
      }
    }
  }
  return [...all.values()];
}

type Box = { x: number; y: number; w: number; h: number };
type P = [number, number];

function layout(run: Run, W: number, H: number) {
  const { model } = run;
  const modules = [...model.modules.keys()];
  const boxes = new Map<string, Box>();
  // The world's stores along the top, either side of the world box, wrapping onto more rows.
  const worldStores = [...model.knowledge.values()].filter((k) => k.owner === WORLD).map((k) => k.name);
  const people = outside(model);
  const worldBox: Box = { x: W / 2 - 60 - (people.length - 1) * 80, y: 10, w: 120 + (people.length - 1) * 160, h: 40 };
  const SW = 150;
  const slots: number[] = [];
  for (let x = 8; x + SW <= W - 8; x += SW + 8) if (x + SW < worldBox.x - 4 || x > worldBox.x + worldBox.w + 4) slots.push(x);
  worldStores.forEach((n, k) => boxes.set(store(n), { x: slots[k % slots.length], y: 64 + Math.floor(k / slots.length) * (STORE.h + 8), w: SW, h: STORE.h }));
  const storeRows = Math.ceil(worldStores.length / Math.max(1, slots.length));
  const rowY = Math.max(Math.round(H * 0.42), 64 + storeRows * (STORE.h + 8) + 150);
  const span = W / modules.length;
  const mw = Math.min(MOD.w, span - 16);
  modules.forEach((m, k) => boxes.set(m, { x: span * (k + 0.5) - mw / 2, y: rowY - MOD.h / 2, w: mw, h: MOD.h }));
  people.forEach((p, k) => boxes.set(p, { ...worldBox, x: worldBox.x + k * 160, w: 120 }));
  // A module's stores in a column under it.
  for (const m of modules) {
    const mine = [...model.knowledge.values()].filter((k) => k.owner === m).map((k) => k.name);
    const b = boxes.get(m)!;
    const w = Math.min(150, span - 12);
    mine.forEach((n, k) => boxes.set(store(n), { x: b.x + b.w / 2 - w / 2, y: rowY + 120 + k * (STORE.h + STORE.gap), w, h: STORE.h }));
  }
  return { boxes, rowY, modules };
}

const quad = (a: P, c: P, b: P, f: number): P => [
  (1 - f) ** 2 * a[0] + 2 * (1 - f) * f * c[0] + f ** 2 * b[0],
  (1 - f) ** 2 * a[1] + 2 * (1 - f) * f * c[1] + f ** 2 * b[1],
];

/** Endpoints and control point of a flow's curve. */
function geometry(f: Flow, boxes: Map<string, Box>, order: string[]): [P, P, P] | undefined {
  const a = boxes.get(f.from);
  const b = boxes.get(f.to);
  if (!a || !b) return undefined;
  const cx = (x: Box) => x.x + x.w / 2;
  const top = (x: Box, dx = 0): P => [cx(x) + dx, x.y];
  const bottom = (x: Box, dx = 0): P => [cx(x) + dx, x.y + x.h];
  if (f.kind === 'message' && order.includes(f.to)) {
    const forward = order.indexOf(f.from) < order.indexOf(f.to);
    const d = Math.abs(cx(b) - cx(a));
    // Left to right above the row, right to left below it.
    if (forward) {
      const s = top(a, 12), e = top(b, -12);
      return [s, [(s[0] + e[0]) / 2, a.y - 24 - d * 0.22], e];
    }
    const s = bottom(a, -12), e = bottom(b, 12);
    return [s, [(s[0] + e[0]) / 2, a.y + a.h + 18 + Math.min(70, d * 0.12)], e];
  }
  if (f.kind === 'signal') { const s = bottom(a, -16), e = top(b, -26); return [s, [(s[0] + e[0]) / 2 - 20, (s[1] + e[1]) / 2], e]; }
  if (f.kind === 'command' || f.kind === 'message') { const s = top(a, 26), e = bottom(b, 16); return [s, [(s[0] + e[0]) / 2 + 20, (s[1] + e[1]) / 2], e]; }
  // Store flows: a store above the row (the world's) connects to the module's top, one below to its bottom.
  const storeBox = f.kind === 'write' ? b : a;
  const mod = f.kind === 'write' ? a : b;
  const above = storeBox.y < mod.y;
  const dx = f.kind === 'write' ? -8 : 8;
  const sp: P = above ? bottom(storeBox, dx) : top(storeBox, dx);
  const mp: P = above ? top(mod, dx * 3) : bottom(mod, dx * 3);
  const [s, e] = f.kind === 'write' ? [mp, sp] : [sp, mp];
  return [s, [(s[0] + e[0]) / 2 + dx * 2, (s[1] + e[1]) / 2], e];
}

const COLORS: Record<Kind, string> = { message: '#3fd0c9', signal: '#9fb4c8', command: '#f0b445', write: '#c3a6ff', read: '#7fa7d9' };

/** What to light up: flows used after `since` are fresh; `focus` dims everything not touching these modules. */
export interface DataflowOptions { since?: number; focus?: string[] }

export function renderDataflow(run: Run, svg: SVGSVGElement, t: number, opts: DataflowOptions = {}): void {
  if (run.model.flows.length) return renderStories(run, svg, t, opts.focus);
  const W = svg.clientWidth || FALLBACK.w;
  const H = svg.clientHeight || FALLBACK.h;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const { model } = run;
  const { boxes, modules } = layout(run, W, H);
  const since = opts.since ?? t - Math.max(2, run.until / 120);
  const isFresh = (x: number) => x <= t + 1e-9 && x > since - 1e-9;
  const focus = opts.focus?.length ? new Set(opts.focus) : undefined;
  const touches = (f: Flow) => !focus || focus.has(f.from) || focus.has(f.to) || focus.has(f.from.replace('store:', '')) || focus.has(f.to.replace('store:', ''));
  const all = flows(run);
  // Modules talking right now: either end of a fresh message, signal or command.
  const talking = new Set<string>();
  for (const f of all) if (f.kind !== 'read' && f.kind !== 'write' && [...f.uses.values()].flat().some(isFresh)) { talking.add(f.from); talking.add(f.to); }
  const out: string[] = [
    '<style>.dn{fill:#e6e6e6;font-size:13px;font-weight:650}.ds{fill:#c9ccd2;font-size:11.5px}.do{fill:#7d838d;font-size:10px}',
    '.dl{font-size:11px;paint-order:stroke;stroke:#16181c;stroke-width:4px;stroke-linejoin:round}.dim{opacity:.12}.mod{cursor:pointer}</style>',
    '<filter id="df-glow" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="5"/></filter>',
    '<defs>',
    ...Object.entries({ ...COLORS, bad: '#ff9f43', faint: '#3a4048' }).map(([k, c]) =>
      `<marker id="df-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`),
    '</defs>',
  ];

  // Flows under the boxes.
  const dots: string[] = [];
  const labels: string[] = [];
  for (const f of all) {
    const g = geometry(f, boxes, modules);
    if (!g) continue;
    const [a, c, b] = g;
    const past = [...f.uses].map(([label, times]) => [label, times.filter((x) => x <= t + 1e-9)] as const).filter(([, times]) => times.length);
    const fresh = [...f.uses.values()].flat().filter(isFresh);
    const dim = touches(f) ? '' : ' class="dim"';
    const hot = fresh.length > 0 && f.kind !== 'read' && f.kind !== 'write';
    const used = past.length > 0;
    const everUsed = f.uses.size > 0;
    const color = f.bad && used ? '#ff9f43' : used ? COLORS[f.kind] : '#3a4048';
    const marker = f.bad && used ? 'bad' : used ? f.kind : 'faint';
    const dash = !f.declared ? '6 4' : !everUsed ? '2 5' : '';
    const width = hot ? 3.4 : fresh.length ? 2.6 : used ? 1.6 : 1;
    const title = [
      `${f.from.replace('store:', '')} → ${f.to.replace('store:', '')} (${f.kind}${f.declared ? '' : ', outside declared knowledge'})`,
      ...past.map(([label, times]) => `${label} ×${times.length}`),
      ...(!everUsed ? ['declared, never used in this run'] : []),
    ].join('\n');
    const d = `M${a[0]},${a[1]} Q${c[0]},${c[1]} ${b[0]},${b[1]}`;
    if (hot) out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="9" opacity=".35" filter="url(#df-glow)"${dim}/>`);
    out.push(`<g${dim}><path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ''} marker-end="url(#df-${marker})" opacity="${used ? 1 : 0.7}"><title>${esc(title)}</title></path></g>`);
    for (const x of fresh) {
      const p = quad(a, c, b, Math.min(1, (t - x) / Math.max(1e-9, t - since)));
      if (dim) continue;
      dots.push(`<circle cx="${p[0]}" cy="${p[1]}" r="4.5" fill="${color}" stroke="#16181c" stroke-width="1.5"/>`);
    }
    // Labels on module-to-module and world flows: what crossed, how often.
    if (f.kind === 'message' || f.kind === 'signal' || f.kind === 'command') {
      const names = used ? past.map(([label, times]) => (times.length > 1 ? `${label} ×${times.length}` : label)) : [...f.labels];
      const text = names.join(', ');
      const m = quad(a, c, b, 0.5);
      const room = f.kind === 'message' ? Math.max(60, Math.abs(b[0] - a[0]) - 10) : 150;
      const n = Math.max(6, Math.floor(room / CHAR));
      const shown = text.length > n ? `${text.slice(0, n - 1)}…` : text;
      labels.push(`<text${dim} x="${m[0]}" y="${m[1] + (f.kind === 'message' && c[1] < a[1] ? -4 : 12)}" class="dl" text-anchor="middle" fill="${color}" opacity="${used ? 1 : 0.8}"${hot ? ' font-weight="700"' : ''}><title>${esc(title)}</title>${esc(shown)}</text>`);
    }
  }

  // The world, or the people who talk to the system.
  for (const p of outside(model)) {
    const b = boxes.get(p)!;
    const active = talking.has(p) || (p === WORLD && run.events.some((e) => e.kind === 'disturbance' && isFresh(e.time)));
    const tip = p === WORLD ? 'The modelled world: people, devices, operators, as the designer assumes them. External to the system being designed.' : `${p}: people outside the system`;
    out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#20242b" stroke="${active ? '#f0b445' : '#5b6470'}" stroke-width="${active ? 2 : 1.2}"><title>${esc(tip)}</title></rect>`);
    out.push(`<text x="${b.x + b.w / 2}" y="${b.y + 25}" class="dn" text-anchor="middle">${p === WORLD ? 'World <tspan class="do">(modelled)</tspan>' : esc(p)}</text>`);
  }

  // Modules (processes).
  for (const m of modules) {
    const b = boxes.get(m)!;
    const def = model.modules.get(m)!;
    const active = run.events.some((e) => e.kind === 'decision' && e.module === m && isFresh(e.time));
    const talks = talking.has(m);
    const faded = focus && !focus.has(m) ? ' opacity=".45"' : '';
    const bad = run.knowledgeViolations.some((v) => v.module === m && v.time <= t);
    const decisions = def.decides.map((d) => `${d} ×${run.events.filter((e) => e.kind === 'decision' && e.module === m && e.time <= t && e.label.startsWith(`${d} ·`)).length}`);
    const tip = `${def.doc}\n\ndecides: ${decisions.join(', ') || 'nothing declared'}`;
    const lit = talks || focus?.has(m);
    out.push(`<g class="mod" data-module="${esc(m)}"${faded}>`);
    if (lit) out.push(`<rect x="${b.x - 4}" y="${b.y - 4}" width="${b.w + 8}" height="${b.h + 8}" rx="18" fill="#3fd0c9" opacity=".45" filter="url(#df-glow)"/>`);
    out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14" fill="${lit ? '#1f3b3a' : '#1d2a2a'}" stroke="${bad ? '#ff9f43' : lit ? '#3fd0c9' : active ? '#f0b445' : '#4a6a66'}" stroke-width="${bad || active || lit ? 2.4 : 1.3}"><title>${esc(tip)}</title></rect>`);
    const name = nameLines(m, b.w - 8);
    const cx = b.x + b.w / 2;
    const top = name.lines.length > 1 ? b.y + 15 : b.y + 20;
    out.push(`<text x="${cx}" y="${top}" class="dn" text-anchor="middle" style="font-size:${name.size.toFixed(1)}px"><title>${esc(m)}</title>${name.lines.map((l, k) => `<tspan x="${cx}" dy="${k ? 12 : 0}">${esc(l)}</tspan>`).join('')}</text>`);
    if (name.lines.length === 1) out.push(`<text x="${cx}" y="${b.y + 36}" class="do" text-anchor="middle">${esc(def.decides.join(' · ').slice(0, Math.floor(b.w / 5.4)))}</text>`);
    out.push('</g>');
  }

  // Data stores: an open box (two lines and a left bar), amber while a copy in it disagrees with the modelled world.
  for (const item of model.knowledge.values()) {
    const b = boxes.get(store(item.name));
    if (!b) continue;
    const drifting = run.drifts.filter((d) => d.start.time <= t && (!d.end || d.end.time > t)).filter((d) => {
      const entity = run.views[0].state.get(d.entity) ?? run.views.at(-1)!.state.get(d.entity);
      return entity && itemFor(model, entity.kind, d.field) === item.name;
    });
    const stroke = drifting.length ? '#f0b445' : '#6f7782';
    const facts = item.facts.map((f) => f.src).join(', ');
    const tip = `${item.name} (owner: ${item.owner})\n${facts}${drifting.length ? `\n\ndrift: ${drifting.map((d) => `${d.entity}.${d.field}${d.key ? `[${d.key}]` : ''}`).join(', ')}` : ''}`;
    out.push(`<g><title>${esc(tip)}</title><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${drifting.length ? '#2a2417' : '#1a1c21'}"/>`
      + `<path d="M${b.x + b.w},${b.y} H${b.x} V${b.y + b.h} H${b.x + b.w} M${b.x + 18},${b.y} V${b.y + b.h}" fill="none" stroke="${stroke}" stroke-width="${drifting.length ? 2 : 1.2}"/>`
      + `<text x="${b.x + 9}" y="${b.y + 17}" class="do" text-anchor="middle">D</text>`
      + `<text x="${b.x + 24}" y="${b.y + 17}" class="ds">${esc(item.name.slice(0, Math.floor((b.w - 28) / 6.2)))}${drifting.length ? ' ≠' : ''}</text></g>`);
  }

  out.push(...labels, ...dots);
  // Legend.
  const legend: [string, string, string][] = [['message', COLORS.message, ''], ['signal / world', COLORS.signal, ''], ['command', COLORS.command, ''], ['write', COLORS.write, ''], ['read', COLORS.read, ''], ['outside declared', '#ff9f43', '6 4'], ['never used', '#3a4048', '2 5']];
  legend.forEach(([name, color, dash], k) => {
    const x = 8 + k * 104;
    out.push(`<line x1="${x}" y1="${H - 12}" x2="${x + 22}" y2="${H - 12}" stroke="${color}" stroke-width="2"${dash ? ` stroke-dasharray="${dash}"` : ''}/><text x="${x + 27}" y="${H - 8}" class="do">${name}</text>`);
  });
  svg.innerHTML = out.join('');
}
