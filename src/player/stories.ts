// Data flow: people, devices and modules, a line between those who talk, and
// the message of the moment with its values. What the modules keep is in the state view, beside it.

import { isSubtype, madeFrom, partyOf, refersTo, type IssueDef, type Model } from '../core/model.ts';
import { isModule, moduleOf } from '../core/parties.ts';
import { isTold, type Run, type State, type TraceEvent } from '../core/runtime.ts';
import { known, knownField, showAs, type Known } from '../core/units.ts';
import { deepEqual, isAmount, isRef, type Value } from '../core/values.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CARD = { w: 130, h: 44, pad: 10, column: 16 };
const PERSON = { w: 84, h: 44 };
const CHAR = 6.75;
type P = [number, number];
interface Box { x: number; y: number; w: number; h: number }
/** A value as a reader wants it: deliveries as a sum (10 + 5), things in a cart counted (Lamp ×2, Chair). */
export function showList(model: Model, value: Value, as: Known): string {
  const text = (v: Value): string => showAs(model, v, as && 'list' in as && !Array.isArray(v) ? as.list : as);
  if (!Array.isArray(value)) return text(value);
  if (!value.length) return 'none';
  if (value.every((x) => typeof x === 'number' || isAmount(x))) return showAs(model, value, as).replace(/^\[|\]/g, '');
  const counts = new Map<string, number>();
  for (const item of value) counts.set(text(item), (counts.get(text(item)) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(', ');
}

const carried = (model: Model, message: string, field: string): Known => known(model, model.messages.get(message)?.fields.find((f) => f.name === field)?.type);

/** The message with what it carried, by field. */
export function messageText(run: Run, event: TraceEvent): string {
  const message = run.messages[event.message!];
  return `${message.type} { ${Object.entries(message.payload).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${showList(run.model, v, carried(run.model, message.type, k))}`).join(', ')} }`;
}

/** A line of the message box. `from`: whose data it was read from for this message. */
interface Line { name: string; value: string; kind: 'sent' | 'inside' | 'read'; from?: string }

/** What modules read from the data of others at this event. */
function lookups(run: Run, event: TraceEvent): { reader: string; keeper: string; kind: string; field: string }[] {
  const { model } = run;
  return (event.reads ?? []).flatMap((read) => {
    const keeper = read.item === undefined ? undefined : model.data.get(read.item)?.owner;
    if (!keeper || keeper === read.module || !model.modules.has(keeper) || !read.issue) return [];
    const [kind, ...field] = read.fact.split('.');
    return [{ reader: read.module, keeper, kind, field: field.join('.') }];
  });
}

/** What the message carried, with what is in the things it carried whole. Of an id, nothing more is sent. */
function messageLines(run: Run, event: TraceEvent): Line[] {
  const { model } = run;
  const message = event.message === undefined ? undefined : run.messages[event.message];
  const state = run.views[event.index].state;
  const text = (v: Value, as: Known) => showList(model, v, as);
  const left = new Set(lookups(run, event));
  // Each lookup is shown once, at the field that it filled.
  const source = (matches: (kind: string, field: string) => boolean): string | undefined => {
    const found = [...left].filter((l) => matches(l.kind, l.field));
    for (const l of found) left.delete(l);
    return found[0]?.keeper;
  };
  const quotes = [...(event.label ?? '').matchAll(/(\w+(?:\[[^\]]*\])?)\.(\w+)/g)].map(([, id, field]) => ({ kind: state.get(id)?.kind, field, value: state.get(id)?.fields[field] }));
  // Something new or changed: how each value it was given was worked out, and whose data that took.
  const { born, changed } = event;
  const given = born ?? (changed && { ...changed, fields: changed.fields.map(({ name, text: now, was }) => ({ name, text: `${now}, was ${was}` })) });
  const lines = given ? given.fields.map(({ name, text }): Line => {
    const sources = madeFrom(model, given.kind, name);
    return { name, value: text, kind: 'sent', from: source((kind, field) => sources.includes(`${kind}.${field}`)) };
  }) : Object.entries(message?.payload ?? {}).filter(([, v]) => v !== null).flatMap(([name, value]): Line[] => {
    const id = model.messages.get(message!.type)?.fields.find((f) => f.name === name)?.type.t === 'id';
    const thing = isRef(value) ? state.get(value.ref) : undefined;
    return [
      { name, value: `${id ? 'id ' : ''}${text(value, carried(model, message!.type, name))}`, kind: 'sent', from: source((kind, field) => quotes.some((q) => deepEqual(q.value ?? null, value) && ((q.kind === kind && q.field === field) || madeFrom(model, q.kind, q.field).includes(`${kind}.${field}`)))) },
      ...Object.entries((!id && thing?.fields) || {}).filter(([, v]) => v !== null).map(([k, v]): Line => ({ name: k, value: text(v, knownField(model, thing?.kind, k)), kind: 'inside', from: source((kind, field) => kind === thing!.kind && field === k) })),
    ];
  });
  // What was read for something that is not in the message: a line per module it came from.
  const others = new Map<string, Line>();
  let before = '';
  for (const { reader, keeper, kind, field } of [...left].sort((a, b) => `${a.reader}|${a.keeper}|${a.kind}`.localeCompare(`${b.reader}|${b.keeper}|${b.kind}`))) {
    const key = `${reader}|${keeper}`;
    const line = others.get(key);
    // The thing is named once: `Position.number, .sold`.
    const name = before === `${key}|${kind}` ? `.${field}` : `${kind}.${field}`;
    if (line) line.value += `, ${name}`;
    else others.set(key, { name: `from ${keeper}`, value: `${reader === (message?.from ?? event.module) ? '' : `${reader} reads `}${name}`, kind: 'read' });
    before = `${key}|${kind}`;
  }
  return [...lines, ...others.values()];
}

const indent = (l: Line) => (l.kind === 'sent' || l.kind === 'read' ? 0 : 2 * CHAR);
const sourceOf = (l: Line) => (l.from ? `  from ${l.from}` : '');
/** The size of a message box, and where its values start. */
function boxSize(type: string, lines: Line[]): { w: number; h: number; column: number } {
  const column = Math.max(0, ...lines.map((l) => indent(l) + l.name.length * CHAR)) + CARD.column;
  return { column, w: 2 * CARD.pad + Math.max(type.length * 7.6, ...lines.map((l) => column + (l.value + sourceOf(l)).length * CHAR)), h: 26 + lines.length * 15 + 5 };
}

const people = (run: Run) => [...new Set(run.messages.flatMap((m) => [m.from, m.to]))].filter((end) => !isModule(run.model, end));

/** The module cards: one for each module, and one for each of a module for each (`Monitor[North]`, `Monitor[South]`). */
const moduleCards = (model: Model): string[] => [...model.modules.values()].flatMap((module) => (module.per
  ? model.instances.filter((thing) => isSubtype(model, thing.kind, refersTo(module.per!.type))).map((thing) => `${module.name}[${thing.name}]`)
  : [module.name]));

/** The data a module works with: what it writes, and what it looks up in other modules. */
function dataOf(model: Model, module: string): string[] {
  // Single fields by name, since the rest of the thing is not this module's: `Parcel.order, .status`.
  // Wrapped, so that a module with much data gets a taller card, not a wide one.
  const wrapped = (verb: string, items: string[]) => items.map((w, k) => { const [kind, field] = w.split('.'); return field && items[k - 1]?.startsWith(`${kind}.`) ? `.${field}` : w; }).reduce<string[]>((lines, name, k, all) => {
    const word = k < all.length - 1 ? `${name},` : name;
    const last = lines[lines.length - 1];
    if (k && `${last} ${word}`.length > 28) return [...lines, word];
    return [...lines.slice(0, -1), `${last} ${word}`];
  }, [verb]);
  const { writes, mayRead: reads } = moduleOf(model, module)!;
  return [...(writes.length ? wrapped('writes', writes) : []), ...(reads.length ? wrapped('reads', reads) : [])];
}
const cardOf = (model: Model, module: string) => {
  const data = dataOf(model, module);
  return { w: Math.max(CARD.w, module.length * 9 + 2 * CARD.pad, ...data.map((line) => line.length * 5.6 + 2 * CARD.pad)), h: CARD.h + Math.max(0, data.length - 1) * 14 };
};

const personOf = (name: string) => ({ ...PERSON, w: Math.max(PERSON.w, name.length * 8.5 + 2 * CARD.pad) });

const center = (b: Box): P => [b.x + b.w / 2, b.y + b.h / 2];

/** Does a segment pass through the box around a point? */
function through(a: P, b: P, [x, y]: P, w: number, h: number): boolean {
  let [from, to] = [0, 1];
  for (const [s, d, lo, hi] of [[a[0], b[0] - a[0], x - w, x + w], [a[1], b[1] - a[1], y - h, y + h]]) {
    if (Math.abs(d) < 1e-9) { if (s < lo || s > hi) return false; continue; }
    const [f, g] = [(lo - s) / d, (hi - s) / d];
    from = Math.max(from, Math.min(f, g));
    to = Math.min(to, Math.max(f, g));
  }
  return from <= to;
}

interface Layout { boxes: Map<string, Box>; width: number; height: number; links: [string, string][] }

/** The pairs that send each other messages, each once. */
function linksOf(run: Run): [string, string][] {
  const pairs = new Map<string, [string, string]>();
  for (const m of run.messages) {
    if (m.from === m.to) continue; // done unasked
    const pair = [m.from, m.to].sort() as [string, string];
    pairs.set(pair.join('|'), pair);
  }
  return [...pairs.values()];
}

/** What known issues say modules read of other modules' things: each pair once per issue, with what it reads. */
function lookupsOf(model: Model): { reader: string; keeper: string; items: string[]; issue: IssueDef }[] {
  const lines = new Map<string, { reader: string; keeper: string; items: string[]; issue: IssueDef }>();
  for (const issue of model.issues) for (const reader of issue.by) if (model.modules.has(reader)) for (const item of issue.reads) {
    const keeper = (model.data.get(item) ?? model.data.get(item.split('.')[0]))?.owner;
    if (!keeper || keeper === reader || !model.modules.has(keeper)) continue;
    const key = `${reader}|${keeper}|${issue.name}`;
    if (!lines.has(key)) lines.set(key, { reader, keeper, items: [], issue });
    lines.get(key)!.items.push(item);
  }
  return [...lines.values()];
}

/**
 * Places come from the diagram in the model's layout file, in percent of the pane: for a module, a person or
 * device, or a kind of them, who then stand below each other. Without a file: people on the left, modules in a ring.
 */
function layout(run: Run, paneW: number, paneH: number): Layout {
  const W = Math.max(760, paneW);
  const H = Math.max(560, (paneH * W) / paneW);
  const { model } = run;
  const boxes = new Map<string, Box>();
  const put = (name: string, [x, y]: P, { w, h }: { w: number; h: number }) => boxes.set(name, {
    x: Math.max(8, Math.min(W - w - 8, (x / 100) * W - w / 2)), y: Math.max(8, Math.min(H - h - 8, (y / 100) * H - h / 2)), w, h,
  });
  const kinds = new Map<string, string[]>();
  for (const name of people(run)) {
    const own = model.places.get(name);
    if (own) { put(name, own, personOf(name)); continue; }
    const kind = partyOf(model, name); kinds.set(kind, [...(kinds.get(kind) ?? []), name]);
  }
  [...kinds].forEach(([kind, names], g) => {
    const [x, y] = model.places.get(kind) ?? [7, (100 * (g + 0.5)) / kinds.size];
    names.forEach((name, k) => put(name, [x, y + (k - (names.length - 1) / 2) * 24], personOf(name)));
  });
  const modules = [...model.modules.keys()];
  modules.forEach((name, k) => {
    const angle = (2 * Math.PI * k) / modules.length;
    const [x, y] = model.places.get(name) ?? [58 - 32 * Math.cos(angle), 50 - 40 * Math.sin(angle)];
    // One for each: side by side around the module's place.
    const cards = moduleCards(model).filter((card) => partyOf(model, card) === name);
    const apart = (100 * (Math.max(...cards.map((card) => cardOf(model, card).w)) + 24)) / W;
    cards.forEach((card, c) => put(card, [x + (c - (cards.length - 1) / 2) * apart, y], cardOf(model, card)));
  });
  return { boxes, width: W, height: H, links: linksOf(run) };
}

/** Where the line from a box's middle towards a point leaves the box. */
function edge(b: Box, to: P, gap = 0): P {
  const [cx, cy] = center(b);
  const [dx, dy] = [to[0] - cx, to[1] - cy];
  const f = Math.min((b.w / 2 + gap) / (Math.abs(dx) || 1e-9), (b.h / 2 + gap) / (Math.abs(dy) || 1e-9), 1);
  return [cx + dx * f, cy + dy * f];
}

const mix = (a: P, b: P, f: number): P => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

function tooltip(model: Model, module: string): string {
  const def = moduleOf(model, module)!;
  return [def.doc, `knows: ${def.knows.join(', ') || 'nothing declared'}`, `writes: ${def.writes.join(', ') || 'nothing'}`, ...(['receives', 'sends'] as const).filter((verb) => def.declared[verb].length).map((verb) => `${verb}: ${def.declared[verb].join(', ')}`)].filter(Boolean).join('\n');
}

/** `last`: the last event that has happened, when several share the time. `along`: how far the message has got. */
export function renderStories(run: Run, svg: SVGSVGElement, t: number, focus: string[] = [], last = Infinity, along = 0): void {
  const { boxes, width, height, links } = layout(run, svg.clientWidth || 900, svg.clientHeight || 640);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const event = run.events.filter((e) => isTold(e) && e.time <= t + 1e-9 && e.index <= last).at(-1);
  const message = event?.message !== undefined ? run.messages[event.message] : undefined;
  const talking = new Set(message ? [message.from, ...(event!.to ?? [message.to])] : event?.born || event?.changed ? [event.module ?? event.device ?? ''] : []);
  const out: string[] = [
    '<style>.sn{fill:#e6e6e6;font-size:13px;font-weight:650}.sk{fill:#8b8e96;font-size:10px}.sr{font:11px ui-monospace,monospace;fill:#c9ccd2}.sf{fill:#7fb5b1}',
    '.sm{font:600 11.5px ui-monospace,monospace;fill:#eafffd}.dim{opacity:.15}.mod{cursor:pointer}</style>',
    '<defs><marker id="st-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#3fd0c9"/></marker></defs>',
  ];

  for (const [a, b] of links) {
    const [from, to] = [boxes.get(a)!, boxes.get(b)!];
    const [s, e] = [edge(from, center(to)), edge(to, center(from))];
    const said = run.messages.filter((m) => (m.from === a && m.to === b) || (m.from === b && m.to === a));
    const tip = [`${a} – ${b}`, ...said.map((m) => `${m.from} → ${m.to}: ${m.type}`)].join('\n');
    const mine = focus.includes(a) || focus.includes(b);
    out.push(`<path d="M${s[0]},${s[1]} L${e[0]},${e[1]}" stroke="${mine ? '#8b95a1' : '#3a4048'}" stroke-width="${mine ? 2 : 1.4}"${focus.length && !mine ? ' class="dim"' : ''}><title>${esc(tip)}</title></path>`);
  }

  // What a known issue says a module reads of another's: dashed, and lit when this message used it. No
  // arrow, since nothing is sent: the message box says what was read. Where they also talk, the line is there already.
  const lookedUp = event ? lookups(run, event) : [];
  for (const { reader, keeper, items, issue } of lookupsOf(run.model)) {
    if (links.some((l) => l.includes(reader) && l.includes(keeper))) continue;
    const used = lookedUp.some((l) => l.reader === reader && l.keeper === keeper);
    const [from, to] = [boxes.get(keeper), boxes.get(reader)];
    if (!from || !to) continue; // a module for each has a card for each, and an issue names the module
    const [s, e] = [edge(from, center(to)), edge(to, center(from))];
    const mine = focus.includes(reader) || focus.includes(keeper);
    const tip = `${reader} reads ${items.join(', ')}, which ${keeper} owns: known issue ${issue.name}${issue.doc ? `\n${issue.doc}` : ''}`;
    out.push(`<path d="M${s[0]},${s[1]} L${e[0]},${e[1]}" class="read${focus.length && !mine ? ' dim' : ''}" stroke="${used ? '#f0b445' : mine ? '#8b95a1' : '#4a525c'}" stroke-width="${used ? 2.2 : 1.4}" stroke-dasharray="6 5"><title>${esc(tip)}</title></path>`);
  }

  // The message of the moment, under the cards except for its text; or the new thing, next to who makes it.
  let label = '';
  const box = (title: string, along: [P, P]) => {
    const [s, e] = along;
    const lines = messageLines(run, event!);
    const { w, h, column } = boxSize(title, lines);
    const covers = (b: Box) => [...boxes.values()].reduce((sum, c) => sum + Math.max(0, Math.min(b.x + b.w, c.x + c.w + 4) - Math.max(b.x, c.x - 4)) * Math.max(0, Math.min(b.y + b.h, c.y + c.h + 4) - Math.max(b.y, c.y - 4)), 0);
    const middle = mix(s, e, 0.5);
    let b: Box = { x: 0, y: 0, w, h };
    let least = Infinity;
    // By its line, where it covers no card and not the arrow, if there is such a place.
    for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) for (let dx = -6; dx <= 6; dx += 0.25) for (let dy = -3; dy <= 3; dy += 0.25) {
      const p = mix(s, e, f);
      const c: P = [p[0] + dx * (w / 2 + 10), p[1] + dy * (h / 2 + 10)];
      const at: Box = { x: Math.max(4, Math.min(width - w - 4, c[0] - w / 2)), y: Math.max(4, Math.min(height - h - 4, c[1] - h / 2)), w, h };
      const cost = 20 * covers(at) + (through(s, e, center(at), w / 2, h / 2) ? 300 : 0) + Math.hypot(center(at)[0] - middle[0], center(at)[1] - middle[1]);
      if (cost < least) [b, least] = [at, cost];
    }
    out.push(`<path d="M${middle[0]},${middle[1]} L${center(b)[0]},${center(b)[1]}" class="now" stroke="#3fd0c9" stroke-dasharray="3 3"/>`);
    label = `<g class="now"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" fill="#173836" stroke="#3fd0c9"/><text x="${b.x + CARD.pad}" y="${b.y + 17}" class="sm">${esc(title)}</text>`
      + lines.map((l, n) => {
        const y = b.y + 34 + n * 15;
        return `<text x="${b.x + CARD.pad + indent(l)}" y="${y}" class="sr sf"${l.kind === 'read' ? ' style="fill:#f0b445"' : ''}>${esc(l.name)}</text><text x="${b.x + CARD.pad + column}" y="${y}" class="sr">${esc(l.value)}${l.from ? `<tspan fill="#f0b445" xml:space="preserve">${esc(sourceOf(l))}</tspan>` : ''}</text>`;
      }).join('') + '</g>';
  };
  if (message && event) {
    const receivers = event.to ?? [message.to];
    receivers.forEach((to, k) => {
      const [from, into] = [boxes.get(message.from)!, boxes.get(to)!];
      const [s, e] = [edge(from, center(into)), edge(into, center(from), 3)];
      out.push(`<path class="now" d="M${s[0]},${s[1]} L${e[0]},${e[1]}" stroke="#3fd0c9" stroke-width="3" marker-end="url(#st-arrow)"/>`);
      if (along > 0 && along < 1) { const p = mix(s, e, along); out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="#3fd0c9"/>`); }
      if (!k) box(message.type, [s, e]);
    });
  } else if (event?.born || event?.changed) {
    const maker = boxes.get(event.module ?? event.device ?? '');
    const by: P = maker ? center(maker) : [width / 2, height / 2];
    const { name, kind, from } = (event.born ?? event.changed)!;
    box(`${event.born ? 'new ' : 'change '}${event.born && !run.model.kinds.get(kind)?.per ? `${kind} ` : ''}${name}${from ? ` from ${from.join(', ')}` : ''}`, [by, by]);
  }

  for (const name of people(run)) {
    const b = boxes.get(name)!;
    const kind = run.views.at(-1)!.state.get(name)?.kind ?? '';
    out.push(`<g><title>${esc(`${name}: ${kind}, outside the system`)}</title><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="22" fill="#20242b" stroke="${talking.has(name) ? '#3fd0c9' : '#5b6470'}" stroke-width="${talking.has(name) ? 2.4 : 1.2}"/>`
      + `<text x="${b.x + b.w / 2}" y="${b.y + 20}" class="sn" text-anchor="middle">${esc(name)}</text><text x="${b.x + b.w / 2}" y="${b.y + 34}" class="sk" text-anchor="middle">${esc(kind)}</text></g>`);
  }

  // Who sends and hears nothing in this scenario is faded.
  const taking = new Set(run.messages.flatMap((m) => [m.from, m.to]));
  for (const name of moduleCards(run.model)) {
    const b = boxes.get(name)!;
    const lit = talking.has(name);
    const bad = run.knowledgeViolations.some((v) => v.module === name && v.time <= t && v.event <= last);
    out.push(`<g class="mod" data-module="${esc(name)}"${taking.has(name) ? '' : ' opacity=".35"'}><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="10" fill="${lit ? '#1b2f2e' : '#1d2125'}" stroke="${bad ? '#ff9f43' : lit ? '#3fd0c9' : '#454c55'}" stroke-width="${lit || bad ? 2.4 : 1.2}"><title>${esc(tooltip(run.model, name))}</title></rect>`);
    const data = dataOf(run.model, name);
    out.push(`<text x="${b.x + b.w / 2}" y="${b.y + (data.length ? 20 : 27)}" class="sn" text-anchor="middle"><title>${esc(name)}</title>${esc(name)}</text>`);
    data.forEach((line, k) => out.push(`<text x="${b.x + b.w / 2}" y="${b.y + 35 + k * 14}" class="sk" text-anchor="middle">${esc(line)}</text>`));
    out.push('</g>');
  }
  out.push(label);
  svg.innerHTML = out.join('');
}
