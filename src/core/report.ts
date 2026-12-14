// Text reports of a run: trace, violations, and the module × knowledge matrix.

import { itemFor, moduleItems, mustKnow } from './model.ts';
import type { Run } from './runtime.ts';
import { show } from './values.ts';

export interface KnowledgeRow {
  module: string;
  item: string;
  owner: string;
  relation: 'writes' | 'reads';
  used: string[];
}

/** Declared knowledge per module next to the facts the run actually used. */
export function knowledgeMatrix(run: Run): KnowledgeRow[] {
  const { model } = run;
  const rows: KnowledgeRow[] = [];
  // What decisions and messages changed, by module and item.
  const changed = new Map<string, Set<string>>();
  for (const e of run.events) if (e.kind === 'message' || e.kind === 'decision') for (const w of e.writes) {
    const kind = run.views[e.index]?.state.get(w.entity)?.kind;
    const item = kind && w.module && itemFor(model, kind, w.field);
    if (!item) continue;
    const key = `${w.module}|${item.name}`;
    changed.set(key, (changed.get(key) ?? new Set()).add(`${kind}.${w.field}`));
  }
  for (const module of model.modules.values()) {
    const used = run.usage.used.get(module.name);
    for (const item of moduleItems(model, module.name)) {
      rows.push({
        module: module.name,
        item,
        owner: model.knowledge.get(item)?.owner ?? '?',
        relation: module.writes.includes(item) ? 'writes' : 'reads',
        used: [...new Set([...(used?.get(item) ?? []), ...(changed.get(`${module.name}|${item}`) ?? [])])].sort(),
      });
    }
  }
  return rows;
}

export interface Distribution {
  /** Concepts (entity kinds) some module touched, most widely spread first. */
  concepts: string[];
  modules: string[];
  /** Concept → module → the facts of it the module read or wrote. */
  cells: Map<string, Map<string, Set<string>>>;
}

/**
 * How the system's concepts are spread over its modules, measured from the run: which facts of each
 * concept each module's decisions read or wrote. A heuristic for the designer (a concept every
 * module touches, a module that touches everything), not a rule.
 */
export function knowledgeDistribution(run: Run): Distribution {
  const cells = new Map<string, Map<string, Set<string>>>();
  const add = (concept: string, module: string, fact: string) => {
    if (!cells.has(concept)) cells.set(concept, new Map());
    const row = cells.get(concept)!;
    if (!row.has(module)) row.set(module, new Set());
    row.get(module)!.add(fact);
  };
  for (const e of run.events) {
    if (e.kind === 'message') for (const w of e.writes) {
      const kind = w.module && run.views[e.index]?.state.get(w.entity)?.kind;
      if (kind) add(kind, w.module!, `${kind}.${w.field}`);
    }
    if (e.kind !== 'decision' && e.kind !== 'message') continue;
    // A formula is read by the module that writes the field, whoever sent the message.
    for (const r of e.reads ?? []) {
      const reader = r.module ?? e.module;
      const fact = r.fact.split(' = ')[0];
      if (reader && run.model.modules.has(reader)) add(fact.split('.')[0], reader, fact);
    }
    if (!e.module || !run.model.modules.has(e.module)) continue;
    if (e.kind === 'decision') for (const w of e.writes) {
      if (w.module !== e.module) continue;
      const kind = run.views[e.index]?.state.get(w.entity)?.kind;
      if (kind && kind !== 'Transit') add(kind, e.module, `${kind}.${w.field}`);
    }
  }
  const concepts = [...cells.keys()].sort((a, b) => cells.get(b)!.size - cells.get(a)!.size || a.localeCompare(b));
  return { concepts, modules: [...run.model.modules.keys()], cells };
}

/** Knowledge items needed by more than one module (shared knowledge). */
export function sharedItems(run: Run): Map<string, string[]> {
  const byItem = new Map<string, string[]>();
  for (const row of knowledgeMatrix(run)) {
    if (!byItem.has(row.item)) byItem.set(row.item, []);
    byItem.get(row.item)!.push(row.module);
  }
  return new Map([...byItem].filter(([, modules]) => modules.length > 1));
}

const time = (t: number) => `${t.toFixed(3)}s`;
const driftName = (d: Run['drifts'][number]) => `${d.entity}.${d.field}${d.key ? `[${d.key}]` : ''}`;

export function formatRun(run: Run, options: { brief?: boolean } = {}): string {
  const out: string[] = [];
  const { model } = run;
  out.push(`${model.name} · scenario ${model.scenario.name} · until ${run.until}s`);
  if (model.scenario.doc) out.push(model.scenario.doc);
  if (model.findings.length) {
    out.push('', 'Static findings');
    for (const f of model.findings) out.push(`  ${f.kind} ${f.subject}: ${f.detail}`);
  }
  out.push('', 'Trace');
  for (const event of run.events) {
    if (options.brief && (event.kind === 'action' || event.kind === 'physics')) continue;
    const who = (event.module ?? event.device ?? '').padEnd(15);
    out.push(`  ${time(event.time).padStart(8)}  ${event.kind.padEnd(8)} ${who} ${event.label}`);
    for (const v of run.violations.filter((x) => x.start.moment === event.index)) {
      out.push(`  ${''.padStart(8)}  !! ${v.constraint} [${v.key}] ${v.detail}`);
    }
    for (const v of run.knowledgeViolations.filter((x) => x.event === event.index)) {
      out.push(`  ${''.padStart(8)}  ?? outside declared knowledge, ${v.module}: ${v.problems.join('; ')}`);
    }
    for (const d of run.drifts.filter((x) => x.start.moment === event.index)) {
      out.push(`  ${''.padStart(8)}  ~~ drift ${driftName(d)}: believed ${show(d.believed, model.keyFields)}, modelled world ${show(d.actual, model.keyFields)}`);
    }
    for (const d of run.driftDecisions.filter((x) => x.event === event.index)) {
      out.push(`  ${''.padStart(8)}  !! ${d.module} decided on drift: ${d.drifts.join('; ')}`);
    }
    for (const t of run.transitions.filter((x) => x.event === event.index)) {
      const transition = `${t.entity}.${t.lifecycle.split('.')[1]}: ${show(t.from)} -> ${show(t.to)}`;
      out.push(`  ${''.padStart(8)}  ${t.problems.length ? '!!' : '::'} ${transition}${t.problems.length ? ` · ${t.problems.join('; ')}` : ''}`);
    }
  }
  out.push('', 'Constraint violations');
  if (!run.violations.length) out.push('  none');
  for (const v of run.violations) {
    const span = v.end ? `${time(v.start.time)}–${time(v.end.time)}` : `${time(v.start.time)}–end`;
    out.push(`  ${v.constraint} (${v.kind}) [${v.key}] ${span}: ${v.detail}`);
  }
  out.push('', 'Outside declared knowledge (for the designer to judge: a missing need, or knowledge in the wrong place)');
  if (!run.knowledgeViolations.length) out.push('  none');
  for (const v of run.knowledgeViolations) {
    out.push(`  ${time(v.time)} ${v.rule}`);
    for (const problem of v.problems) out.push(`      ${problem}`);
  }
  out.push('', 'Status changes that do not fit');
  const bad = run.transitions.filter((t) => t.problems.length);
  if (!bad.length) out.push('  none');
  for (const t of bad) {
    out.push(`  ${time(t.time)} ${t.entity}: ${show(t.from)} -> ${show(t.to)}${t.module ? ` by ${t.module}${t.decision ? `.${t.decision}` : ''}` : ''}`);
    for (const problem of t.problems) out.push(`      ${problem}`);
  }
  out.push('', 'Drift (module copies that disagreed with the modelled world)');
  if (!run.drifts.length) out.push('  none');
  for (const d of run.drifts) {
    const span = d.end ? `${time(d.start.time)}–${time(d.end.time)}` : `${time(d.start.time)}–end`;
    out.push(`  ${driftName(d)} ${span}: believed ${show(d.believed, model.keyFields)}, modelled world ${show(d.actual, model.keyFields)}`);
  }
  out.push('', 'Decisions made on drift');
  if (!run.driftDecisions.length) out.push('  none');
  for (const d of run.driftDecisions) {
    out.push(`  ${time(d.time)} ${d.module}: ${d.rule}`);
    for (const drift of d.drifts) out.push(`      ${drift}`);
  }
  out.push('', 'Decisions (declared → played in this run)');
  for (const module of model.modules.values()) {
    if (!module.decides.length) continue;
    const played = module.decides.map((d) => {
      const n = run.decisions.get(`${module.name}.${d}`) ?? 0;
      return n ? `${d} ×${n}` : `${d} never`;
    });
    out.push(`  ${module.name}: ${played.join(', ')}`);
  }
  if (run.model.domains.size) {
    out.push('', 'What each module has to know (from its messages and data in this run)');
    for (const { name, knows } of run.model.modules.values()) {
      const needed = mustKnow(run.model, name);
      out.push(`  ${name}`);
      for (const [domain, why] of needed) out.push(`    ${domain}${knows.includes(domain) ? '' : ' (not declared)'}: ${[...why].join(', ')}`);
      for (const domain of knows) if (!needed.has(domain)) out.push(`    ${domain}: not needed here`);
    }
  }
  out.push('', run.model.domains.size ? 'Data used by each module (declared → used in this run)' : 'Knowledge used by each module (declared → used in this run)');
  let module = '';
  for (const row of knowledgeMatrix(run)) {
    if (row.module !== module) {
      module = row.module;
      out.push(`  ${module}`);
    }
    const used = row.used.length ? row.used.join(', ') : 'unused';
    out.push(`    ${row.relation} ${row.item}${row.owner === module ? '' : ` (${row.owner})`}: ${used}`);
  }
  const distribution = knowledgeDistribution(run);
  if (distribution.concepts.length) {
    out.push('', 'Knowledge distribution (facts of each concept each module read or wrote in this run)');
    for (const concept of distribution.concepts) {
      const cells = distribution.modules.map((m) => [m, distribution.cells.get(concept)?.get(m)?.size ?? 0] as const).filter(([, n]) => n);
      out.push(`  ${concept}: ${cells.map(([m, n]) => `${m} ${n}`).join(', ')}${cells.length > 1 ? `  (${cells.length} modules)` : ''}`);
    }
  }
  const shared = sharedItems(run);
  if (shared.size) {
    out.push('', 'Shared knowledge');
    for (const [item, modules] of shared) out.push(`  ${item}: ${modules.join(', ')}`);
  }
  return out.join('\n');
}
