// State view: what every module writes, as it is now. A table per kind, a row per thing, a column per
// field. What just changed is marked; a module's copy that disagrees with the modelled world shows what
// the model says the world is.

import { itemFor } from '../core/model';
import { fieldAt, type Run, type State } from '../core/runtime';
import { isRef, show, type Value } from '../core/values';
import { showList } from './stories';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Table { kind: string; fields: string[]; ids: string[]; widths: number[] }
const sections = new WeakMap<Run, Map<string, Table[]>>();

const valueText = (run: Run, value: Value | undefined, state: State) => (value === null || value === undefined ? '–' : showList(value, run.model.keyFields, state));
const changeText = (run: Run, before: Value, after: Value, state: State) => (before === null || Array.isArray(after) ? valueText(run, after, state) : `${valueText(run, before, state)} → ${valueText(run, after, state)}`);

/** The tables of each owner, for the whole run. In stories columns are as wide as they ever get, so values stay put. */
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
  if (model.flows.length) {
    const grow = (key: string, text: string) => widest.set(key, Math.max(widest.get(key) ?? 0, text.length));
    for (const view of run.views) for (const e of view.state.values()) for (const [f, v] of Object.entries(e.fields)) grow(`${e.kind}.${f}`, valueText(run, v, view.state));
    for (const event of run.events) for (const w of event.writes) grow(`${run.views[event.index].state.get(w.entity)?.kind}.${w.field}`, changeText(run, w.before, w.after, run.views[event.index].state));
  }
  const owners = new Map<string, Table[]>([...model.modules.keys()].map((m) => [m, []]));
  for (const [kind, things] of ids) {
    const fields = new Map<string, string[]>();
    for (const name of held.get(kind)!) {
      const owner = itemFor(model, kind, name)?.owner ?? '';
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

export function renderState(run: Run, el: HTMLElement, t: number): void {
  const { model } = run;
  const stories = model.flows.length > 0;
  let current = run.views[0];
  for (const v of run.views) if (v.time <= t + 1e-9) current = v;
  const past = run.events.filter((e) => e.time <= t + 1e-9);
  const event = past.at(-1);
  // Stories: what this message changed. Other runs: what changed in the last moments.
  const recentFor = Math.max(2, run.until / 120);
  const changes = new Map<string, Value>();
  for (const e of stories ? past.slice(-1) : past.filter((x) => t - x.time < recentFor)) for (const w of e.writes) changes.set(`${w.entity}.${w.field}`, w.before);
  const named = new Set(stories && event?.message !== undefined ? Object.values(run.messages[event.message].payload).flatMap((v) => (isRef(v) ? [v.ref] : [])) : []);
  const broken = new Set(run.violations.filter((v) => v.start.time <= t && (!v.end || v.end.time > t)).map((v) => v.key));
  const drift = new Map<string, string>();
  for (const d of run.drifts) if (d.start.time <= t && (!d.end || d.end.time > t)) drift.set(`${d.entity}.${d.field}`, show(d.actual, model.keyFields));

  const tableHtml = ({ kind, fields, ids, widths }: Table): string => {
    const things = ids.filter((id) => current.state.has(id));
    if (!things.length) return '';
    const head = fields.map((f, k) => `<th${widths[k] ? ` style="min-width:calc(${Math.max(widths[k], f.length)}ch + 18px)"` : ''}>${esc(f)}</th>`).join('');
    const body = things.map((id) => {
      const cells = fields.map((f) => {
        const key = `${id}.${f}`;
        const value = fieldAt(run, id, f, t);
        const text = stories && changes.has(key) ? changeText(run, changes.get(key)!, value, current.state) : valueText(run, value, current.state);
        const cls = [changes.has(key) ? 'recent' : '', drift.has(key) ? 'drift' : ''].join(' ').trim();
        return `<td class="${cls}" title="${esc(key)}"><span>${esc(text)}</span>${drift.has(key) ? ` <small>modelled world: ${esc(drift.get(key)!)}</small>` : ''}</td>`;
      }).join('');
      const cls = [named.has(id) ? 'named' : '', broken.has(id) ? 'broken' : ''].join(' ').trim();
      return `<tr class="${cls}"><th class="row">${esc(id)}</th>${cells}</tr>`;
    }).join('');
    const idWidth = stories ? ` style="min-width:calc(${Math.max(kind.length, ...ids.map((x) => x.length))}ch + 18px)"` : '';
    return `<table><tr><th${idWidth}>${esc(kind)}</th>${head}</tr>${body}</table>`;
  };
  el.innerHTML = [...sectionsOf(run)].map(([owner, tables]) => {
    const html = tables.map(tableHtml).join('');
    if (!html && !(stories && tables.length)) return '';
    return `<section><h3>${esc(ownerName(run, owner))}</h3>${html || '<p class="muted">nothing yet</p>'}</section>`;
  }).join('');
}
