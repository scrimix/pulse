// Knowledge tab: one table. Down the side the topics of the domain and the
// things in each; across, the modules. A column is shaded where the module understands the topic. A
// topic's own row has the messages about it that the module sends and hears, which is mostly why it
// has to understand it; a thing's row has the fields the module writes, or reads from their writer.

import { isCalculated, itemFor, mustKnow, refersTo, type Model } from '../core/model.ts';
import type { Run } from '../core/runtime.ts';
import type { Expr } from '../language/ast.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** What a formula of a `kind` takes from things of another kind: `s in StockShare where s.status == Reserved` → StockShare.status. */
function sourcesOf(model: Model, kind: string, formula: Expr): string[] {
  const found = new Set<string>();
  const own = new Map(model.kinds.get(kind)!.fields.map((f) => [f.name, refersTo(f.type)]));
  const visit = (node: unknown, names: Map<string, string>): void => {
    if (Array.isArray(node)) { node.forEach((item) => visit(item, names)); return; }
    if (typeof node !== 'object' || node === null) return;
    const e = node as Expr;
    if ((e.k === 'map' || e.k === 'count' || e.k === 'quant') && e.source.k === 'name' && model.kinds.has(e.source.name)) names = new Map(names).set(e.name, e.source.name);
    if (e.k === 'member' && e.target.k === 'name') {
      const of = model.kinds.get(names.get(e.target.name) ?? '');
      const field = of?.fields.find((f) => f.name === e.field);
      if (of && of.name !== kind && field && !model.kinds.has(refersTo(field.type))) found.add(`${of.name}.${field.name}`);
    }
    Object.values(e).forEach((child) => visit(child, names));
  };
  visit(formula, own);
  return [...found];
}

export function knowledgeTable(run: Run): string {
  const { model } = run;
  const modules = [...model.modules.values()];
  // `Order.total` → what each module read of it in this run; outside: without being allowed to.
  const read = new Map<string, Map<string, boolean>>();
  for (const event of run.events) for (const r of event.reads ?? []) {
    const reader = r.module ?? event.module;
    if (!reader) continue;
    const key = `${reader}|${r.fact.split(' = ')[0]}`;
    const [kind, field] = r.fact.split(' = ')[0].split('.');
    if (itemFor(model, kind, field)?.owner === reader) continue;
    const of = `${reader}|${kind}`;
    read.set(of, (read.get(of) ?? new Map()).set(key.split('.')[1], r.outside));
  }
  const why = new Map(modules.map((m) => [m.name, mustKnow(model, m.name)]));
  const fieldsOf = (kind: string) => [...new Set([
    ...model.kinds.get(kind)!.fields.map((f) => f.name),
  ])];
  // Stock.product only says which product the stock is for: whoever keeps the stock did not make the product.
  const refers = (kind: string, field: string) => {
    const type = model.kinds.get(kind)!.fields.find((f) => f.name === field)?.type;
    return type?.t === 'id' || (type?.t === 'named' && model.kinds.has(type.name));
  };

  // StockShare → `New → Reserved → Sold`: what its status went through in this run, each way once.
  const went = new Map<string, string[]>();
  for (const t of run.transitions) {
    const thing = `${t.lifecycle.split('.')[0]}|${t.entity}`;
    went.set(thing, [...(went.get(thing) ?? [String(t.from)]), String(t.to)]);
  }
  const paths = new Map<string, string[]>();
  for (const [thing, states] of went) {
    const kind = thing.split('|')[0];
    const path = states.join(' → ');
    if (!paths.get(kind)?.includes(path)) paths.set(kind, [...(paths.get(kind) ?? []), path]);
  }

  // How much a module has to deal with, to compare the columns at a glance.
  const topics = [...model.domains.keys()];
  const load = (m: (typeof modules)[number]) => {
    const known = topics.filter((name) => m.knows.includes(name)).length;
    const here = new Set([...m.sends, ...m.receives]);
    const all = new Set([...here, ...m.declared.sends, ...m.declared.receives]);
    return `<div class="load">${topics.map((_, i) => `<i${i < known ? ' class="on"' : ''}></i>`).join('')}</div>`
      + `<small>knows ${known} of ${topics.length}<br>${all.size} kinds of message${here.size < all.size ? `<br>${here.size} in this scenario` : ''}</small>`;
  };

  const rows = [...model.domains.values()].map((topic) => {
    const knows = (module: (typeof modules)[number]) => module.knows.includes(topic.name);
    const head = modules.map((m) => {
      const reasons = [...(why.get(m.name)!.get(topic.name) ?? [])];
      if (!knows(m) && !reasons.length) return '<td></td>';
      const said = (names: string[], arrow: string) => names.filter((name) => topic.messages.has(name)).map((name) => `${arrow} ${esc(name)}`);
      // What its definition lists but this scenario does not play is faded.
      const elsewhere = (verb: 'sends' | 'receives', arrow: string) => said(m.declared[verb].filter((name) => !m[verb].includes(name)), arrow).map((line) => `<span class="unused">${line}</span>`);
      const messages = [...said(m.sends, '→'), ...said(m.receives, '←'), ...elsewhere('sends', '→'), ...elsewhere('receives', '←')];
      const lines = [...(knows(m) ? [] : ['<span class="outside">must know</span>']), ...messages];
      if (!reasons.length) lines.push('<span class="unused">not needed here</span>');
      return `<td class="${knows(m) ? 'knows' : 'outside'}" title="${esc(reasons.length ? `must understand ${topic.name} for: ${reasons.join(', ')}` : 'nothing in this scenario needs it')}">${lines.join('<br>')}</td>`;
    }).join('');
    const things = [...topic.names].filter((name) => model.kinds.has(name) && fieldsOf(name).length).map((kind) => {
      const cells = modules.map((m) => {
        const moving = model.lifecycles.has(`${kind}.status`) ? 'status' : undefined;
        const owned = fieldsOf(kind).filter((f) => itemFor(model, kind, f)?.owner === m.name);
        // Nobody writes a calculated field: its formula does, from other things (`reserved` from what StockShare goes through).
        const formulas = new Map(model.kinds.get(kind)!.fields.filter(isCalculated).map((f) => [f.name, f.init!]));
        const until = (f: string) => { const by = model.kinds.get(kind)!.fields.find((field) => field.name === f)?.until; return by ? ` until ${by}` : ''; };
        const calculated = new Map<string, string[]>();
        for (const f of owned) if (formulas.has(f)) {
          const from = sourcesOf(model, kind, formulas.get(f)!).join(', ');
          calculated.set(from, [...(calculated.get(from) ?? []), f]);
        }
        const written = owned.filter((f) => !refers(kind, f) && f !== moving && !formulas.has(f));
        const ids = owned.filter((f) => refers(kind, f)).map((f) => `${f} id`);
        const looked = [...(read.get(`${m.name}|${kind}`) ?? [])];
        const may = m.reads.some((item) => model.data.get(item)?.fact.kind === kind);
        const fields = (names: string[]) => esc(names.join(', '));
        const allowed = [...ids, ...looked.filter(([, outside]) => !outside).map(([f]) => f)];
        const outside = looked.filter(([, out]) => out).map(([f]) => f);
        // `knows: id Order`: which one is meant, and nothing about it.
        const which = `id ${kind}`;
        const needsId = [...(why.get(m.name)!.get(which) ?? [])];
        const parts = [
          m.knows.includes(which) ? `<span class="reads" title="${esc(needsId.length ? `for: ${needsId.join(', ')}` : 'nothing in this scenario needs it')}">knows only which one (id)</span>` : '',
          ...m.knows.filter((name) => name.startsWith(`${kind}.`)).map((name) => `<span class="reads">knows only: ${esc(name.split('.')[1])}</span>`),
          needsId.length && !m.knows.includes(which) ? `<span class="outside" title="${esc(`for: ${needsId.join(', ')}`)}">must know id ${esc(kind)}</span>` : '',
          written.length ? `<span class="writes">writes: ${fields(written)}</span>` : '',
          ...[...calculated].map(([from, names]) => `<span class="calculated" title="${esc(names.map((f) => `${f} = ${formulas.get(f)!.src}${until(f)}`).join('\n'))}">calculates: ${fields(names)}${from ? ` <small>from ${esc(from)}</small>` : ''}</span>`),
          moving && owned.includes(moving) ? `<span class="writes">status: ${esc(paths.get(kind)?.join(' / ') ?? 'not moved here')}</span>` : '',
          allowed.length ? `<span class="reads">reads: ${fields(allowed)}</span>` : '',
          outside.length ? `<span class="outside">reads, not allowed: ${fields(outside)}</span>` : '',
          may && !looked.length ? '<span class="unused">may read, not here</span>' : '',
        ].filter(Boolean);
        return `<td class="${knows(m) ? 'knows' : ''}">${parts.join('<br>')}</td>`;
      }).join('');
      return `<tr><th class="row thing"><small>${model.kinds.get(kind)!.tag}</small> ${esc(kind)}</th>${cells}</tr>`;
    }).join('');
    return `<tbody><tr class="topic"><th class="row" title="${esc(topic.doc)}"><small>knowledge</small> ${esc(topic.name)}</th>${head}</tr>${things}</tbody>`;
  }).join('');
  return `<table class="know"><thead><tr><th class="row"></th>${modules.map((m) => `<th title="${esc(m.doc)}">${esc(m.name)}${load(m)}</th>`).join('')}</tr></thead>${rows}</table>`;
}
