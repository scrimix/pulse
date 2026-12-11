// System view: a sequence diagram. One lifeline per module; rows are what happened up to the
// current time (messages as arrows, commands and own-state writes on the deciding module,
// knowledge and constraint alerts in red). The newest row is at the bottom; older rows scroll up.

import type { Run } from '../core/runtime';
import { show } from '../core/values';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Drawn in screen pixels: the view box is the element's own size, so text keeps its real size. */
const FALLBACK = { w: 560, h: 760 };
const GUTTER = 50;
const HEAD = 44;
const ROW = 30;
const CHAR = 6.8;
/** Rows younger than this (simulated seconds) are drawn bright. */
const FRESH = 3;

type Row = { time: number; order: number; kind: 'message' | 'signal' | 'command' | 'write' | 'knowledge' | 'constraint'; from: string; to?: string; text: string; title: string };

function args(values: Record<string, unknown>, keys?: Set<string>): string {
  return Object.entries(values).map(([k, v]) => `${k}: ${show(v, keys)}`).join(', ');
}

function rows(run: Run): Row[] {
  const out: Row[] = [];
  const decisions = new Map(run.events.filter((e) => e.kind === 'decision').map((e) => [e.index, e]));
  for (const e of run.events) {
    if (e.kind === 'message' && e.message !== undefined) {
      const m = run.messages.find((x) => x.id === e.message);
      const text = m && `${m.type}(${args(m.payload, run.model.keyFields)})`;
      // A signal comes from the world (a device or node), drawn from the left edge.
      // A message a world step sends (a person, a fault) is drawn like a signal, from the world.
      if (m?.emitter || m?.from === 'world') out.push({ time: e.time, order: e.index, kind: 'signal', from: m.emitter ?? 'world', to: m.to, text: `${m.emitter ?? 'world'}: ${text}`, title: `${m.emitter ? `signal from ${m.emitter}` : 'from the modelled world'} → ${m.to}: ${text}` });
      else if (m) out.push({ time: e.time, order: e.index, kind: 'message', from: m.from, to: m.to, text: text!, title: `${m.from} → ${m.to}: ${text}` });
    }
    if (e.kind === 'decision' && e.module) {
      // Only what the module's step wrote; device changes come from its commands, defaults from nobody.
      const own = e.writes.filter((w) => w.module === e.module);
      for (const w of own) out.push({ time: e.time, order: e.index + 0.2, kind: 'write', from: e.module, text: `${w.entity}.${w.field} = ${show(w.after)}`, title: e.label });
    }
  }
  for (const a of run.actions) {
    if (!a.module || !decisions.has(a.start.moment)) continue;
    const text = `${a.device}.${a.action}(${Object.values(a.args).map((v) => show(v)).join(', ')})`;
    out.push({ time: a.start.time, order: a.start.moment + 0.1, kind: 'command', from: a.module, text, title: decisions.get(a.start.moment)!.label });
  }
  for (const v of run.knowledgeViolations) {
    out.push({ time: v.time, order: v.event + 0.3, kind: 'knowledge', from: v.module, text: `outside declared knowledge: ${v.problems[0]}${v.problems.length > 1 ? ` (+${v.problems.length - 1})` : ''}`, title: [v.rule, ...v.problems].join('\n') });
  }
  for (const v of run.driftDecisions) {
    out.push({ time: v.time, order: v.event + 0.33, kind: 'knowledge', from: v.module, text: `decided on drift: ${v.drifts[0]}`, title: [v.rule, ...v.drifts].join('\n') });
  }
  for (const v of run.transitions.filter((x) => x.problems.length)) {
    out.push({ time: v.time, order: v.event + 0.35, kind: 'knowledge', from: v.module ?? '', text: `lifecycle: ${v.problems[0]}`, title: [v.rule ?? '', ...v.problems].join('\n') });
  }
  for (const v of run.violations) {
    out.push({ time: v.start.time, order: v.start.moment + 0.4, kind: 'constraint', from: '', text: `⚠ ${v.constraint} [${v.key}] ${v.detail}`, title: v.detail });
  }
  return out.sort((a, b) => a.order - b.order);
}

const cut = (text: string, room: number) => {
  const n = Math.max(4, Math.floor(room / CHAR));
  return text.length > n ? text.slice(0, n - 1) + '…' : text;
};

export function renderSystem(run: Run, svg: SVGSVGElement, t: number): void {
  const W = svg.clientWidth || FALLBACK.w;
  const H = svg.clientHeight || FALLBACK.h;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const modules = [...run.model.modules.keys()];
  const span = (W - GUTTER) / modules.length;
  const x = new Map(modules.map((m, k) => [m, GUTTER + span * (k + 0.5)]));

  const out: string[] = [
    '<style>.sh{fill:#e6e6e6;font-size:13px;font-weight:650}.st{fill:#7d838d;font-size:11px;font-variant-numeric:tabular-nums}',
    '.sl{font-size:12px;paint-order:stroke;stroke:#16181c;stroke-width:4px;stroke-linejoin:round}</style>',
    `<defs><marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>`,
  ];

  // Lifelines and headers.
  for (const m of modules) {
    const cx = x.get(m)!;
    const active = run.events.some((e) => e.kind === 'decision' && e.module === m && e.time <= t && t - e.time < FRESH);
    const bad = run.knowledgeViolations.some((v) => v.module === m && v.time <= t)
      || run.transitions.some((v) => v.module === m && v.problems.length && v.time <= t)
      || run.driftDecisions.some((v) => v.module === m && v.time <= t);
    const def = run.model.modules.get(m)!;
    const knowledge = [...def.owns.map((k) => `■ ${k}`), ...def.needs.map((k) => `□ ${k}`)].join('\n');
    out.push(`<line x1="${cx}" y1="${HEAD}" x2="${cx}" y2="${H}" stroke="#2f3a40" stroke-dasharray="3 4"/>`);
    out.push(`<rect x="${cx - span / 2 + 3}" y="4" width="${span - 6}" height="${HEAD - 12}" rx="6" fill="#1d2326" stroke="${bad ? '#ff9f43' : active ? '#f0b445' : '#43534f'}" stroke-width="${bad || active ? 2 : 1}"><title>${esc(`${def.doc}\n\n${knowledge}`)}</title></rect>`);
    out.push(`<text x="${cx}" y="${HEAD / 2 + 2}" class="sh" text-anchor="middle">${esc(cut(m, span - 10))}</text>`);
  }

  // Rows up to now, newest at the bottom.
  const visible = rows(run).filter((r) => r.time <= t + 1e-9);
  const fit = Math.max(1, Math.floor((H - HEAD - 8) / ROW));
  const shown = visible.slice(-fit);
  let lastTime = NaN;
  shown.forEach((r, k) => {
    const y = H - 8 - (shown.length - 1 - k) * ROW - ROW / 2;
    const fresh = t - r.time < FRESH;
    const opacity = fresh ? 1 : 0.62;
    if (r.time !== lastTime) out.push(`<text x="6" y="${y + 4}" class="st">${r.time.toFixed(1)}s</text>`);
    lastTime = r.time;
    const g = (body: string) => out.push(`<g opacity="${opacity}" data-t="${r.time}"><title>${esc(r.title)}</title>${body}</g>`);
    if (r.kind === 'message' && r.to) {
      const [a, b] = [x.get(r.from)!, x.get(r.to)!];
      const left = Math.min(a, b);
      const color = fresh ? '#3fd0c9' : '#5f8f8c';
      g(`<line x1="${a}" y1="${y + 6}" x2="${b}" y2="${y + 6}" stroke="${color}" stroke-width="${fresh ? 2 : 1.4}" marker-end="url(#seq-arrow)"/>`
        + `<text x="${left + 6}" y="${y + 1}" class="sl" fill="${color}">${esc(cut(r.text, W - left - 10))}</text>`);
    } else if (r.kind === 'signal' && r.to) {
      const b = x.get(r.to)!;
      const color = fresh ? '#9fb4c8' : '#66727f';
      g(`<line x1="${GUTTER}" y1="${y + 6}" x2="${b}" y2="${y + 6}" stroke="${color}" stroke-width="${fresh ? 1.8 : 1.2}" stroke-dasharray="5 4" marker-end="url(#seq-arrow)"/>`
        + `<text x="${GUTTER + 6}" y="${y + 1}" class="sl" fill="${color}">${esc(cut(r.text, W - GUTTER - 10))}</text>`);
    } else if (r.kind === 'constraint') {
      g(`<rect x="${GUTTER}" y="${y - 10}" width="${W - GUTTER - 4}" height="${ROW - 8}" rx="4" fill="#3a1d1f" stroke="#ff5d5d"/>`
        + `<text x="${GUTTER + 8}" y="${y + 5}" class="sl" fill="#ff8a8a" style="stroke:#3a1d1f">${esc(cut(r.text, W - GUTTER - 20))}</text>`);
    } else {
      const cx = x.get(r.from)!;
      const color = r.kind === 'knowledge' ? '#ff9f43' : r.kind === 'command' ? '#f0b445' : '#c3a6ff';
      const mark = r.kind === 'command' ? `<rect x="${cx - 5}" y="${y - 3}" width="10" height="10" fill="${color}"/>` : `<circle cx="${cx}" cy="${y + 2}" r="5" fill="${color}"/>`;
      // Text goes to whichever side of the lifeline has more room.
      const right = W - cx > cx - GUTTER;
      const tx = right ? cx + 10 : cx - 10;
      g(`${mark}<text x="${tx}" y="${y + 6}" class="sl" fill="${color}" text-anchor="${right ? 'start' : 'end'}">${esc(cut(r.text, right ? W - tx - 4 : tx - GUTTER))}</text>`);
    }
  });
  if (!shown.length) out.push(`<text x="${GUTTER + 8}" y="${HEAD + 24}" class="st">No decisions yet.</text>`);
  svg.innerHTML = out.join('');
}
