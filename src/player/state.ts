// State view: what every module writes, as it is now. A table per kind, a row per thing, a column per
// field. What just changed is marked; a module's copy that disagrees with the modelled world shows what
// the model says the world is.

import { itemFor } from '../core/model.ts';
import { fieldAt, isTold, locationAt, positionOf, viewAt, type Run, type State, type Violation } from '../core/runtime.ts';
import { driftValue } from '../core/report.ts';
import { knownField, type Known } from '../core/units.ts';
import { isPoint, isRef, type Value } from '../core/values.ts';
import { showList } from './stories.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Table { kind: string; fields: string[]; ids: string[]; widths: number[] }
const sections = new WeakMap<Run, Map<string, Table[]>>();

const valueText = (run: Run, value: Value | undefined, as: Known) => (value === null || value === undefined ? '–' : showList(run.model, value, as));
const changeText = (run: Run, before: Value, after: Value, as: Known) => (before === null || Array.isArray(after) ? valueText(run, after, as) : `${valueText(run, before, as)} → ${valueText(run, after, as)}`);

/** The tables of each owner, for the whole run. Columns are as wide as they ever get, so values stay put. */
function sectionsOf(run: Run): Map<string, Table[]> {
  const known = sections.get(run);
  if (known) return known;
  const { model } = run;
  const ids = new Map<string, Set<string>>();
  const held = new Map<string, Set<string>>(); // fields by kind, with those every located thing has
  for (const view of run.views) for (const e of view.state.values()) {
    if (e.kind === 'Transit') continue;
    if (!ids.has(e.kind)) { ids.set(e.kind, new Set()); held.set(e.kind, new Set(model.kinds.get(e.kind)?.fields.map((f) => f.name))); }
    ids.get(e.kind)!.add(e.id);
    for (const f of Object.keys(e.fields)) held.get(e.kind)!.add(f);
  }
  const widest = new Map<string, number>();
  const grow = (key: string, text: string) => widest.set(key, Math.max(widest.get(key) ?? 0, text.length));
  for (const view of run.views) for (const e of view.state.values()) for (const [f, v] of Object.entries(e.fields)) grow(`${e.kind}.${f}`, valueText(run, v, knownField(model, e.kind, f)));
  for (const event of run.events) for (const w of event.writes) {
    const { state } = run.views[event.index];
    const kind = state.get(w.entity)?.kind;
    grow(`${kind}.${w.field}`, changeText(run, w.before, w.after, knownField(model, kind, w.field)));
  }
  const owners = new Map<string, Table[]>([...model.modules.keys()].map((m) => [m, []]));
  for (const [kind, things] of ids) {
    const fields = new Map<string, string[]>();
    for (const name of held.get(kind)!) {
      const { tag, located } = model.kinds.get(kind)!;
      const owner = itemFor(model, kind, name)?.owner ?? (tag !== 'entity' || located ? 'world' : '');
      fields.set(owner, [...(fields.get(owner) ?? []), name]);
    }
    for (const [owner, names] of fields) {
      if (!owners.has(owner)) owners.set(owner, []);
      owners.get(owner)!.push({ kind, fields: names, ids: [...things], widths: names.map((f) => widest.get(`${kind}.${f}`) ?? 0) });
    }
  }
  sections.set(run, owners);
  return owners;
}

const ownerName = (run: Run, owner: string) => (run.model.modules.has(owner) ? owner : owner === 'world' ? 'The modelled world' : owner || 'Written by no module');

/** `last`: the last event that has happened, when several share the time. */
export function renderState(run: Run, el: HTMLElement, t: number, last = Infinity): void {
  const { model } = run;
  const current = viewAt(run, t, last);
  const past = run.events.filter((e) => e.time <= t + 1e-9 && e.index <= last);
  const event = past.filter(isTold).at(-1);
  // What this message changed, and what devices did since.
  const changes = new Map<string, Value>();
  for (const e of past.slice(event?.index ?? 0)) for (const w of e.writes) if (!changes.has(`${w.entity}.${w.field}`)) changes.set(`${w.entity}.${w.field}`, w.before);
  const named = new Set(event?.message !== undefined ? Object.values(run.messages[event.message].payload).flatMap((v) => (isRef(v) ? [v.ref] : [])) : event?.born ? [event.born.name] : event?.changed ? [event.changed.name] : []);
  const lasts = ({ start, end }: Pick<Violation, 'start' | 'end'>) => start.time <= t && start.moment <= last && (!end || end.time > t || end.moment > last);
  const broken = new Set(run.violations.filter(lasts).map((v) => v.key));
  const drift = new Map<string, string>();
  for (const d of run.drifts) if (lasts(d)) drift.set(`${d.entity}.${d.field}`, driftValue(run, d, d.actual));

  const fixed = new Map<string, string>();

  const tableHtml = ({ kind, fields, ids, widths }: Table): string => {
    const things = ids.filter((id) => current.state.has(id));
    if (!things.length) return '';
    const head = fields.map((f, k) => `<th${widths[k] ? ` style="min-width:calc(${Math.max(widths[k], f.length)}ch + 18px)"` : ''}>${esc(f)}</th>`).join('');
    const body = things.map((id) => {
      const cells = fields.map((f) => {
        const key = `${id}.${f}`;
        // An element keeps where it is from the base; the table says where it is.
        const element = model.kinds.get(kind)?.fields.some((d) => d.name === f && d.element);
        const value = element ? positionOf(run, key, t) : fieldAt(run, id, f, t, last);
        let text = changes.has(key) && !element ? changeText(run, changes.get(key)!, value, knownField(model, kind, f)) : valueText(run, value, knownField(model, kind, f));
        // An object lies at a point: which node's area that is, if any.
        if (f === 'location' && model.kinds.get(kind)?.object && isPoint(value)) {
          const node = locationAt(run, id, t);
          text += node ? `, in ${valueText(run, node, undefined)}` : ', in no node';
        }
        const cls = [changes.has(key) ? 'recent' : '', drift.has(key) ? 'drift' : ''].join(' ').trim();
        return `<td class="${cls}" title="${esc(fixed.has(key) ? `${key}: ${fixed.get(key)}` : key)}"><span>${esc(text)}</span>${fixed.has(key) ? ' <small>fixed</small>' : ''}${drift.has(key) ? ` <small>modelled world: ${esc(drift.get(key)!)}</small>` : ''}</td>`;
      }).join('');
      const cls = [named.has(id) ? 'named' : '', broken.has(id) ? 'broken' : ''].join(' ').trim();
      return `<tr class="${cls}"><th class="row">${esc(id)}</th>${cells}</tr>`;
    }).join('');
    const idWidth = ` style="min-width:calc(${Math.max(kind.length, ...ids.map((x) => x.length))}ch + 18px)"`;
    return `<table><tr><th${idWidth}>${esc(kind)}</th>${head}</tr>${body}</table>`;
  };
  el.innerHTML = [...sectionsOf(run)].map(([owner, tables]) => {
    const html = tables.map(tableHtml).join('');
    if (!html && !tables.length) return '';
    return `<section><h3>${esc(ownerName(run, owner))}</h3>${html || '<p class="muted">nothing yet</p>'}</section>`;
  }).join('');
}
