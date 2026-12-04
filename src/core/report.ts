// Text reports of a run: trace, violations, and the module × knowledge matrix.

import { moduleItems } from './model.ts';
import type { Run } from './runtime.ts';
import { show } from './values.ts';

export interface KnowledgeRow {
  module: string;
  item: string;
  owner: string;
  relation: 'owns' | 'needs';
  used: string[];
}

/** Declared knowledge per module next to the facts the run actually used. */
export function knowledgeMatrix(run: Run): KnowledgeRow[] {
  const { model } = run;
  const rows: KnowledgeRow[] = [];
  for (const module of model.modules.values()) {
    const used = run.usage.used.get(module.name);
    for (const item of moduleItems(model, module.name)) {
      rows.push({
        module: module.name,
        item,
        owner: model.knowledge.get(item)?.owner ?? '?',
        relation: module.owns.includes(item) ? 'owns' : 'needs',
        used: [...(used?.get(item) ?? [])].sort(),
      });
    }
  }
  return rows;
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
      out.push(`  ${''.padStart(8)}  !! knowledge ${v.module}: ${v.problems.join('; ')}`);
    }
    for (const d of run.drifts.filter((x) => x.start.moment === event.index)) {
      out.push(`  ${''.padStart(8)}  ~~ drift ${driftName(d)}: believed ${show(d.believed, model.keyFields)}, world ${show(d.actual, model.keyFields)}`);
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
  out.push('', 'Knowledge violations');
  if (!run.knowledgeViolations.length) out.push('  none');
  for (const v of run.knowledgeViolations) {
    out.push(`  ${time(v.time)} ${v.rule}`);
    for (const problem of v.problems) out.push(`      ${problem}`);
  }
  out.push('', 'Lifecycle violations');
  const bad = run.transitions.filter((t) => t.problems.length);
  if (!bad.length) out.push('  none');
  for (const t of bad) {
    out.push(`  ${time(t.time)} ${t.entity}: ${show(t.from)} -> ${show(t.to)}${t.module ? ` by ${t.module}${t.decision ? `.${t.decision}` : ''}` : ''}`);
    for (const problem of t.problems) out.push(`      ${problem}`);
  }
  out.push('', 'Drift (module copies that disagreed with the world)');
  if (!run.drifts.length) out.push('  none');
  for (const d of run.drifts) {
    const span = d.end ? `${time(d.start.time)}–${time(d.end.time)}` : `${time(d.start.time)}–end`;
    out.push(`  ${driftName(d)} ${span}: believed ${show(d.believed, model.keyFields)}, world ${show(d.actual, model.keyFields)}`);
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
  out.push('', 'Knowledge used by each module (declared → used in this run)');
  let module = '';
  for (const row of knowledgeMatrix(run)) {
    if (row.module !== module) {
      module = row.module;
      out.push(`  ${module}`);
    }
    const used = row.used.length ? row.used.join(', ') : 'unused';
    out.push(`    ${row.relation} ${row.item}${row.owner === module ? '' : ` (${row.owner})`}: ${used}`);
  }
  const shared = sharedItems(run);
  if (shared.size) {
    out.push('', 'Shared knowledge');
    for (const [item, modules] of shared) out.push(`  ${item}: ${modules.join(', ')}`);
  }
  return out.join('\n');
}
