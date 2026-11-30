// Architecture projection: modules (system on top, world below), the entities in between,
// measured read/write edges, and messages that are actually in flight at time t.

import type { Run, TraceEntry } from '../core/sim';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GraphIndex {
  boxes: Map<string, Box>;
  messages: { from: string; to: string; type: string; sent: number; at: number }[];
  width: number;
  height: number;
}

export function indexGraph(run: Run): GraphIndex {
  const width = 760;
  const boxes = new Map<string, Box>();
  const row = (ids: string[], y: number, w: number, h: (id: string) => number) =>
    ids.forEach((id, i) => {
      const cx = ((i + 0.5) * width) / ids.length;
      boxes.set(id, { x: cx - w / 2, y, w, h: h(id) });
    });
  const notes = (id: string) => run.model.modules.find((m) => m.id === id)?.notes?.length ?? 0;
  const sys = run.model.modules.filter((m) => !m.world).map((m) => m.id);
  const world = run.model.modules.filter((m) => m.world).map((m) => m.id);
  const modH = Math.max(...run.model.modules.map((m) => 34 + 15 * (m.notes?.length ?? 0)));
  row(sys, 14, Math.min(220, width / sys.length - 20), (id) => 34 + 15 * notes(id));
  const entY = 14 + modH + 70;
  row(run.model.entities.map((e) => e.id), entY, Math.min(96, width / run.model.entities.length - 10), () => 26);
  row(world, entY + 26 + 70, 260, (id) => 34 + 15 * notes(id));
  const height = entY + 26 + 70 + modH + 14;

  const messages = run.trace
    .filter((e): e is TraceEntry & { message: NonNullable<TraceEntry['message']> } => !!e.message)
    .map((e) => ({
      from: e.message.from,
      to: e.message.to,
      type: e.message.type,
      sent: e.cause !== null ? run.trace[e.cause].time : e.time,
      at: e.time,
    }));
  return { boxes, messages, width, height };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function renderGraph(run: Run, g: GraphIndex, t: number, badEntities: Set<string>, badModules: Set<string>): string {
  const out: string[] = [];
  const owner = new Map(run.model.entities.map((e) => [e.id, e.owner]));
  const world = new Map(run.model.modules.map((m) => [m.id, !!m.world]));
  const B = (id: string) => g.boxes.get(id)!;

  // read/write edges, measured
  for (const m of run.model.modules) {
    const mb = B(m.id);
    const perEntity = new Map<string, { r: boolean; w: boolean }>();
    for (const [field, a] of Object.entries(run.access[m.id])) {
      const e = field.split('.')[0];
      const cur = perEntity.get(e) ?? { r: false, w: false };
      perEntity.set(e, { r: cur.r || a.reads > 0, w: cur.w || a.writes > 0 });
    }
    for (const [e, a] of perEntity) {
      const eb = B(e);
      const top = mb.y < eb.y;
      const x1 = mb.x + mb.w / 2;
      const y1 = top ? mb.y + mb.h : mb.y;
      const x2 = eb.x + eb.w / 2;
      const y2 = top ? eb.y : eb.y + eb.h;
      const own = owner.get(e) === m.id;
      const foreign = a.w && !own && !(world.get(m.id) && world.get(owner.get(e)!));
      const col = foreign ? '#ff5d5d' : a.w ? '#f0b445' : '#5aa9ff';
      out.push(`<path d="M${x1} ${y1} C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}" fill="none"
        stroke="${col}" stroke-width="${own ? 2 : 1.2}" stroke-opacity="${a.w ? 0.6 : 0.35}" ${a.w ? '' : 'stroke-dasharray="4 4"'}/>`);
    }
  }

  // message channels (aggregated), and messages in flight / just delivered
  const pairs = new Map<string, string[]>();
  for (const msg of g.messages) {
    const k = `${msg.from}>${msg.to}`;
    const types = pairs.get(k) ?? [];
    if (!types.includes(msg.type)) types.push(msg.type);
    pairs.set(k, types);
  }
  const curve = (from: string, to: string) => {
    const a = B(from);
    const b = B(to);
    // Downward messages leave from the left edge, upward ones from the right, so the two directions never overlap.
    const down = a.y < b.y;
    const p0 = { x: down ? a.x : a.x + a.w, y: a.y + a.h / 2 };
    const p2 = { x: down ? b.x : b.x + b.w, y: b.y + b.h / 2 };
    const c = { x: down ? Math.min(p0.x, p2.x) - 70 : Math.max(p0.x, p2.x) + 70, y: (p0.y + p2.y) / 2 };
    return { p0, c, p2 };
  };
  const at = (q: ReturnType<typeof curve>, k: number) => ({
    x: (1 - k) ** 2 * q.p0.x + 2 * (1 - k) * k * q.c.x + k * k * q.p2.x,
    y: (1 - k) ** 2 * q.p0.y + 2 * (1 - k) * k * q.c.y + k * k * q.p2.y,
  });
  for (const [k, types] of pairs) {
    const [from, to] = k.split('>');
    const q = curve(from, to);
    const mid = at(q, 0.5);
    out.push(`<path d="M${q.p0.x} ${q.p0.y} Q${q.c.x} ${q.c.y} ${q.p2.x} ${q.p2.y}" fill="none" stroke="#a68bff" stroke-opacity="0.5" stroke-width="1.5" marker-end="url(#arrow)"/>
      <text x="${mid.x + (q.c.x < q.p0.x ? -6 : 6)}" y="${mid.y}" text-anchor="${q.c.x < q.p0.x ? 'end' : 'start'}" font-size="11" fill="#a68bff">${esc(types.join(', '))}</text>`);
  }
  for (const msg of g.messages) {
    if (msg.at < t - 0.5 || msg.sent > t) continue;
    const q = curve(msg.from, msg.to);
    const k = msg.at === msg.sent ? 1 : Math.min(1, (t - msg.sent) / (msg.at - msg.sent));
    const p = at(q, k);
    const fade = t > msg.at ? 1 - (t - msg.at) / 0.5 : 1;
    out.push(`<circle cx="${p.x}" cy="${p.y}" r="5" fill="#a68bff" opacity="${fade}"/>`);
  }

  // boxes
  for (const m of run.model.modules) {
    const b = B(m.id);
    const bad = badModules.has(m.id);
    out.push(`<g><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8" fill="#1c1d21"
        stroke="${bad ? '#ff5d5d' : m.world ? '#4a4d55' : '#e6e6e6'}" stroke-width="${m.world ? 1 : 1.5}" ${m.world ? 'stroke-dasharray="5 4"' : ''}/>
      <text x="${b.x + 10}" y="${b.y + 20}" font-size="13" font-weight="600" fill="${m.world ? '#8b8e96' : '#e6e6e6'}">${esc(m.label)}${m.world ? ' · world' : ''}</text>
      ${(m.notes ?? []).map((n, i) => `<text x="${b.x + 12}" y="${b.y + 38 + i * 15}" font-size="11" fill="#8b8e96">· ${esc(n)}</text>`).join('')}
    </g>`);
  }
  for (const e of run.model.entities) {
    const b = B(e.id);
    const bad = badEntities.has(e.id);
    const sys = !world.get(e.owner);
    out.push(`<g><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="13" fill="${bad ? '#3a1f22' : '#23252a'}"
        stroke="${bad ? '#ff5d5d' : sys ? '#f0b445' : '#4a4d55'}"/>
      <text x="${b.x + b.w / 2}" y="${b.y + 17}" text-anchor="middle" font-size="11" fill="${bad ? '#ffb3b3' : '#e6e6e6'}">${esc(e.id)}</text></g>`);
  }

  return `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" fill="#a68bff"/></marker></defs>` + out.join('\n');
}
