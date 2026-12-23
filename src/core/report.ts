// Text reports of a run: trace, violations, and the module × knowledge matrix.

import { isSubtype, itemFor, moduleItems, mustKnow, partyOf, type IssueDef, type Model } from './model.ts';
import { isModule } from './parties.ts';
import type { Run, Silenced } from './runtime.ts';
import { showField } from './units.ts';
import { show, type Value } from './values.ts';

export interface KnowledgeRow {
  module: string;
  item: string;
  owner: string;
  /** `copies`: copies of somebody else's things that it was sent and used. */
  relation: 'writes' | 'reads' | 'copies';
  used: string[];
}

/** Declared knowledge per module next to the facts the run actually used. */
export function knowledgeMatrix(run: Run): KnowledgeRow[] {
  const { model } = run;
  const rows: KnowledgeRow[] = [];
  // What decisions and messages changed, by module and item.
  const changed = new Map<string, Set<string>>();
  for (const e of run.events) if (e.kind === 'message' || e.kind === 'new' || e.kind === 'change') for (const w of e.writes) {
    const kind = run.views[e.index]?.state.get(w.entity)?.kind;
    const item = kind && w.module && itemFor(model, kind, w.field);
    if (!item) continue;
    const key = `${partyOf(model, w.module!)}|${item.name}`;
    changed.set(key, (changed.get(key) ?? new Set()).add(`${kind}.${w.field}`));
  }
  for (const module of model.modules.values()) {
    const used = run.usage.used.get(module.name);
    const items = moduleItems(model, module.name);
    for (const item of items) {
      rows.push({
        module: module.name,
        item,
        owner: model.data.get(item)?.owner ?? '?',
        relation: module.writes.includes(item) ? 'writes' : 'reads',
        used: [...new Set([...(used?.get(item) ?? []), ...(changed.get(`${module.name}|${item}`) ?? [])])].sort(),
      });
    }
    for (const [kind, facts] of used ?? []) if (!items.includes(kind) && model.kinds.has(kind)) {
      rows.push({ module: module.name, item: kind, owner: model.data.get(kind)?.owner ?? '?', relation: 'copies', used: [...facts].sort() });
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
 * concept each module read or wrote. A heuristic for the designer (a concept every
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
    for (const w of e.writes) {
      const kind = w.module && run.views[e.index]?.state.get(w.entity)?.kind;
      if (kind) add(kind, partyOf(run.model, w.module!), `${kind}.${w.field}`);
    }
        // A formula is read by the module that writes the field, whoever sent the message.
    for (const r of e.reads ?? []) {
      const reader = r.module ?? e.module;
      const fact = r.fact.split(' = ')[0];
      if (reader && isModule(run.model, reader)) add(fact.split('.')[0], partyOf(run.model, reader), fact);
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

export interface KnownIssue {
  issue: IssueDef;
  silenced: Silenced[];
  /** `BidCheck reads Order`: what the issue names that nothing silenced in this run. */
  unseen: string[];
}

/** What each known issue silenced in the run, and what it names that did not happen. */
export function knownIssues(run: Run): KnownIssue[] {
  const kindOf = (party: string) => run.views.at(-1)?.state.get(party)?.kind;
  const factKind = (fact: string) => run.model.kinds.has(fact.split('.')[0]) ? fact.split('.')[0] : run.views.at(-1)?.state.get(fact)?.kind ?? '';
  return run.model.issues.map((issue) => {
    const silenced = run.silenced.filter((x) => x.issue === issue.name);
    const unseen = issue.by.flatMap((who) => issue.reads.filter((item) => !silenced.some((x) => {
      const [kind, field] = item.split('.');
      const [, read] = x.fact.split('.');
      return (x.module === who || kindOf(x.module) === who) && isSubtype(run.model, factKind(x.fact), kind) && (!field || field === read);
    })).map((item) => `${who} reads ${item}`));
    return { issue, silenced, unseen };
  });
}

export interface SilencedGroup { module: string; whose: string; kind: string; count: number; first: Silenced }

/** What an issue silenced, one entry for each reader, owner and kind of thing: 36 reads of a Command are one thing to know. */
export function silencedGroups(run: Run, silenced: Silenced[]): SilencedGroup[] {
  const groups = new Map<string, SilencedGroup>();
  for (const x of silenced) {
    const name = x.fact.split('.')[0];
    const kind = run.model.kinds.has(name) ? name : run.views.at(-1)?.state.get(name)?.kind ?? name;
    const key = JSON.stringify([x.module, x.whose, kind]);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { module: x.module, whose: x.whose, kind, count: 1, first: x });
  }
  return [...groups.values()];
}

const time = (t: number) => `${t.toFixed(3)}s`;
/** What a copy says and what is so, in the unit of the field. */
export const driftValue = (run: Run, d: Run['drifts'][number], value: Value) => showField(run.model, run.views.at(-1)!.state.get(d.entity)?.kind, d.field, value);
const driftName = (d: Run['drifts'][number]) => `${d.entity}.${d.field}${d.key ? `[${d.key}]` : ''}`;

/** Use after change: `CaraCart has Lamp.price 80 EUR, copied at 9:00; Catalog changed it to 95 EUR at 10:05`. */
export const staleText = (run: Run, c: Run['staleCopies'][number]['copies'][number], at: (t: number) => string = time) => {
  const change = c.changedIn === undefined ? undefined : run.events[c.changedIn];
  const changed = change ? `${change.module ?? change.device ?? 'somebody'} changed it to ${c.now} at ${at(change.time)}` : `it is ${c.now} now`;
  return `${c.holder ? `${c.holder} has ` : ''}${c.thing}.${c.field} ${c.copied}, copied at ${at(c.at)}; ${changed}`;
};

/** `Bess.charge is 1.5, was 4`. */
export const startText = ({ name, field, value, was }: Model['startsWith'][number]): string => `${name}.${field} is ${value}, ${was === undefined ? 'was not given' : `was ${was}`}`;

export function formatRun(run: Run, options: { brief?: boolean } = {}): string {
  const out: string[] = [];
  const { model } = run;
  out.push(`${model.name} · scenario ${model.scenario.name} · ${run.begins ? `from ${run.begins}s ` : ''}until ${run.until}s`);
  if (model.scenario.doc) out.push(model.scenario.doc);
  if (model.startsWith.length) out.push('', 'Different at the start', ...model.startsWith.map((x) => `  ${startText(x)}`));
  const errors = model.problems.filter((p) => p.kind === 'error');
  const before = model.problems.filter((p) => p.kind !== 'error');
  if (errors.length) {
    out.push('', 'Errors (the model is wrong as written: fix these first)');
    for (const p of errors) out.push(`  ${p.subject}: ${p.detail}`);
  }
  if (before.length) {
    out.push('', 'Problems seen before the run');
    for (const p of before) out.push(`  ${p.subject}: ${p.detail}`);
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
      out.push(`  ${''.padStart(8)}  ${v.kind ? `!! ${v.module}` : `?? ${v.module}:`} ${v.problems.join('; ')}`);
    }
    for (const x of run.silenced.filter((y) => y.event === event.index)) out.push(`  ${''.padStart(8)}  -- ${x.module} reads ${x.fact}, which is ${x.whose}'s (known issue ${x.issue})`);
    for (const d of run.drifts.filter((x) => x.start.moment === event.index)) {
      out.push(`  ${''.padStart(8)}  ~~ drift ${driftName(d)}: believed ${driftValue(run, d, d.believed)}, modelled world ${driftValue(run, d, d.actual)}`);
    }
    for (const d of run.driftDecisions.filter((x) => x.event === event.index)) {
      out.push(`  ${''.padStart(8)}  !! ${d.module} used a wrong copy: ${d.drifts.join('; ')}`);
    }
    for (const c of run.staleCopies.filter((x) => x.event === event.index)) out.push(`  ${''.padStart(8)}  !! use after change by ${c.who}: ${c.copies.map((x) => staleText(run, x)).join('; ')}`);
    for (const t of run.transitions.filter((x) => x.event === event.index)) {
      const transition = `${t.entity}.${t.lifecycle.split('.')[1]}: ${show(t.from)} -> ${show(t.to)}`;
      out.push(`  ${''.padStart(8)}  ${t.problems.length ? '!!' : '::'} ${transition}${t.problems.length ? ` · ${t.problems.join('; ')}` : ''}`);
    }
  }
  if (run.stuck.length) {
    out.push('', 'Stories still waiting at the end');
    for (const s of run.stuck) out.push(`  ${s.story} since ${time(s.since)}: ${s.line}${s.now ? `; ${s.now}` : ''}${s.held.length ? ` (not started: ${s.held.join(', ')})` : ''}`);
  }
  if (run.stopped) out.push('', `The run stopped at ${time(run.stopped.time)}: ${run.stopped.message}`);
  out.push('', 'Constraint violations');
  if (!run.violations.length) out.push('  none');
  for (const v of run.violations) {
    const span = v.end ? `${time(v.start.time)}–${time(v.end.time)}` : `${time(v.start.time)}–end`;
    out.push(`  ${v.constraint} (${v.kind}) [${v.key}] ${span}: ${v.detail}`);
  }
  out.push('', 'Somebody else\'s things, read or changed');
  if (!run.knowledgeViolations.some((v) => v.kind)) out.push('  none');
  for (const v of run.knowledgeViolations.filter((x) => x.kind)) {
    out.push(`  ${time(v.time)} ${v.module}: ${v.rule}`);
    for (const problem of v.problems) out.push(`      ${problem}`);
  }
  const issues = knownIssues(run);
  if (issues.length) {
    out.push('', 'Known issues (problems the model declares; what each silenced in this run)');
    for (const { issue, silenced, unseen } of issues) {
      out.push(`  ${issue.name}${issue.doc ? `: ${issue.doc}` : ''}`);
      if (!silenced.length) out.push('    silenced nothing in this run');
      else out.push(`    silenced ${silenced.length} read${silenced.length === 1 ? '' : 's'} of somebody else's things:`);
      for (const x of silenced) out.push(`      ${time(x.time)} ${x.module} reads ${x.fact}, which is ${x.whose}'s: ${x.rule}`);
      if (silenced.length && unseen.length) out.push(`    did not happen: ${unseen.join('; ')}`);
    }
  }
  out.push('', 'Stories that do not add up (a party names, uses or says what it was not told)');
  if (!run.knowledgeViolations.some((v) => !v.kind)) out.push('  none');
  for (const v of run.knowledgeViolations.filter((x) => !x.kind)) {
    out.push(`  ${time(v.time)} ${v.rule}`);
    for (const problem of v.problems) out.push(`      ${problem}`);
  }
  out.push('', 'Status changes that do not fit');
  const bad = run.transitions.filter((t) => t.problems.length);
  if (!bad.length) out.push('  none');
  for (const t of bad) {
    out.push(`  ${time(t.time)} ${t.entity}: ${show(t.from)} -> ${show(t.to)}${t.module ? ` by ${t.module}` : ''}`);
    for (const problem of t.problems) out.push(`      ${problem}`);
  }
  out.push('', 'Drift (module copies that disagreed with the modelled world)');
  if (!run.drifts.length) out.push('  none');
  for (const d of run.drifts) {
    const span = d.end ? `${time(d.start.time)}–${time(d.end.time)}` : `${time(d.start.time)}–end`;
    out.push(`  ${driftName(d)} ${span}: believed ${driftValue(run, d, d.believed)}, modelled world ${driftValue(run, d, d.actual)}`);
  }
  out.push('', 'Wrong copies used');
  if (!run.driftDecisions.length) out.push('  none');
  for (const d of run.driftDecisions) {
    out.push(`  ${time(d.time)} ${d.module}: ${d.rule}`);
    for (const drift of d.drifts) out.push(`      ${drift}`);
  }
  out.push('', 'Used after change (a copy that was used after its original had changed)');
  if (!run.staleCopies.length) out.push('  none');
  for (const c of run.staleCopies) {
    out.push(`  ${time(c.time)} ${c.who}: ${c.rule}`);
    for (const copy of c.copies) out.push(`      ${staleText(run, copy)}`);
  }
  out.push('', 'What each module has to know (from its messages and data in this run)');
  for (const { name, knows } of run.model.modules.values()) {
    const needed = mustKnow(run.model, name);
    out.push(`  ${name}`);
    for (const [domain, why] of needed) out.push(`    ${domain}${knows.includes(domain) ? '' : ' (not declared)'}: ${[...why].join(', ')}`);
    for (const domain of knows) if (!needed.has(domain)) out.push(`    ${domain}: not needed here`);
  }
  out.push('', 'Data used by each module (declared → used in this run)');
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
