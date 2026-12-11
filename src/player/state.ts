// State view: every entity's recorded fields at the current time, by kind. Fields written in the
// last moments are highlighted; a module's copy that disagrees with the modelled world is marked with
// what the model says the world is. For systems with no floor this is what there is to see.

import type { Run } from '../core/runtime';
import { fieldAt } from '../core/runtime';
import { show } from '../core/values';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renderState(run: Run, el: HTMLElement, t: number): void {
  const { model } = run;
  const win = Math.max(2, run.until / 120);
  let current = run.views[0];
  for (const v of run.views) if (v.time <= t + 1e-9) current = v;
  const recent = new Set<string>();
  for (const e of run.events) if (e.time <= t + 1e-9 && t - e.time < win) for (const w of e.writes) recent.add(`${w.entity}.${w.field}`);
  const drift = new Map<string, string>();
  for (const d of run.drifts) if (d.start.time <= t && (!d.end || d.end.time > t)) drift.set(`${d.entity}.${d.field}`, show(d.actual, model.keyFields));
  const byKind = new Map<string, string[]>();
  for (const e of current.state.values()) {
    if (e.kind === 'Transit') continue;
    if (!byKind.has(e.kind)) byKind.set(e.kind, []);
    byKind.get(e.kind)!.push(e.id);
  }
  el.innerHTML = [...byKind].map(([kind, ids]) => {
    const fields = [...new Set(ids.flatMap((id) => Object.keys(current.state.get(id)!.fields)))];
    const head = fields.map((f) => `<th>${esc(f)}</th>`).join('');
    const body = ids.map((id) => `<tr><th class="row">${esc(id)}</th>${fields.map((f) => {
      const key = `${id}.${f}`;
      const value = show(fieldAt(run, id, f, t), model.keyFields);
      const cls = [recent.has(key) ? 'recent' : '', drift.has(key) ? 'drift' : ''].join(' ');
      const note = drift.has(key) ? ` <small>modelled world: ${esc(drift.get(key)!)}</small>` : '';
      return `<td class="${cls}" title="${esc(key)}">${esc(value)}${note}</td>`;
    }).join('')}</tr>`).join('');
    return `<h3>${esc(kind)} <small>${ids.length}</small></h3><table><tr><th class="row"></th>${head}</tr>${body}</table>`;
  }).join('');
}
