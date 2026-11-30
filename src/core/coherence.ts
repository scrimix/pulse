// Coherence analysis: who actually knows and changes what, measured from a run.
// Only accesses observed in the run are visible; paths the scenario never exercised are not.

import type { Run } from './sim';

export type FindingKind = 'shared-writer' | 'foreign-write' | 'hidden-coupling' | 'duplicated-knowledge';

export interface Finding {
  kind: FindingKind;
  severity: 'error' | 'warn';
  text: string;
  modules: string[];
  fields: string[];
}

export interface Coherence {
  fields: string[]; // "entity.field", grouped by entity
  modules: string[];
  cell(module: string, field: string): { r: boolean; w: boolean; own: boolean };
  findings: Finding[];
}

export function coherence(run: Run): Coherence {
  const { model, access } = run;
  const ownerOf = new Map(model.entities.map((e) => [e.id, e.owner]));
  const isWorld = new Map(model.modules.map((m) => [m.id, !!m.world]));
  const entityOf = (field: string) => field.split('.')[0];

  const fieldSet = new Set<string>();
  for (const m of Object.values(access)) for (const f of Object.keys(m)) fieldSet.add(f);
  const order = model.entities.map((e) => e.id);
  const fields = [...fieldSet].sort(
    (a, b) => order.indexOf(entityOf(a)) - order.indexOf(entityOf(b)) || a.localeCompare(b),
  );
  const modules = model.modules.map((m) => m.id);

  const readers = (f: string) => modules.filter((m) => access[m][f]?.reads);
  const writers = (f: string) => modules.filter((m) => access[m][f]?.writes);
  const findings: Finding[] = [];

  for (const f of fields) {
    const owner = ownerOf.get(entityOf(f))!;
    const w = writers(f);
    const sysWriters = w.filter((m) => !isWorld.get(m));
    if (sysWriters.length > 1) {
      findings.push({
        kind: 'shared-writer',
        severity: 'error',
        text: `${f} is changed by ${sysWriters.join(' and ')}: no single owner of this decision.`,
        modules: sysWriters,
        fields: [f],
      });
    }
    for (const m of w) {
      if (m !== owner && !(isWorld.get(m) && isWorld.get(owner))) {
        findings.push({
          kind: 'foreign-write',
          severity: 'error',
          text: `${m} writes ${f}, owned by ${owner}.`,
          modules: [m, owner],
          fields: [f],
        });
      }
    }
    // System module reading another system module's state directly, bypassing messages.
    if (!isWorld.get(owner)) {
      for (const m of readers(f)) {
        if (m !== owner && !isWorld.get(m)) {
          findings.push({
            kind: 'hidden-coupling',
            severity: 'warn',
            text: `${m} reads ${f} from ${owner} directly instead of being told.`,
            modules: [m, owner],
            fields: [f],
          });
        }
      }
    }
  }

  // Several system modules sensing the same world facts to make decisions: the decision logic
  // (or the knowledge it derives) is likely duplicated across them.
  const sysModules = modules.filter((m) => !isWorld.get(m));
  for (let i = 0; i < sysModules.length; i++) {
    for (let j = i + 1; j < sysModules.length; j++) {
      const a = sysModules[i];
      const b = sysModules[j];
      const shared = fields.filter(
        (f) => isWorld.get(ownerOf.get(entityOf(f))!) && access[a][f]?.reads && access[b][f]?.reads,
      );
      if (shared.length) {
        findings.push({
          kind: 'duplicated-knowledge',
          severity: 'warn',
          text: `${a} and ${b} both decide from ${shared.join(', ')}.`,
          modules: [a, b],
          fields: shared,
        });
      }
    }
  }

  return {
    fields,
    modules,
    cell: (m, f) => ({
      r: !!access[m][f]?.reads,
      w: !!access[m][f]?.writes,
      own: ownerOf.get(entityOf(f)) === m,
    }),
    findings,
  };
}
