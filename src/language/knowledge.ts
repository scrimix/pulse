import type { PulseDeclaration, PulseEntry, PulseSystem } from './parser.ts';

function names(entries: PulseEntry[], keys: string[]): string[] {
  return entries.filter((entry) => keys.includes(entry.key)).flatMap((entry) =>
    entry.values.flatMap((value) => value.kind === 'reference' && value.path.length === 1 ? value.path : []));
}

export function assertKnowledgeBoundaries(system: PulseSystem, sourceName = system.name): void {
  const modules = system.declarations.filter(({ kind }) => kind === 'module' || kind === 'world' || kind === 'device');
  const moduleNames = new Set(modules.map(({ name }) => name));
  const messages = new Map(system.declarations.filter(({ kind }) => kind === 'message').map((decl) => [decl.name, decl]));
  const typeDependencies = new Map(system.declarations.filter(({ kind }) => kind === 'type' || kind === 'entity')
    .map((decl) => [decl.name, names(decl.entries, ['field', 'state', 'choices', 'element', 'optional'])]));
  const diagnostics: string[] = [];

  for (const boundary of system.declarations.filter(({ kind }) => kind === 'knowledge')) {
    const protectedTypes = new Set(names(boundary.entries, ['protects']));
    if (!protectedTypes.size) continue;
    const allowed = new Set(names(boundary.entries, ['authority', 'visibleTo']));
    if (names(boundary.entries, ['authority']).length !== 1) {
      diagnostics.push(`${where(boundary)} ${boundary.name} needs one authority`);
    }
    for (const owner of allowed) {
      if (!moduleNames.has(owner)) diagnostics.push(`${where(boundary)} ${boundary.name} names unknown module ${owner}`);
    }

    const carriesProtectedType = (type: string, seen = new Set<string>()): boolean => {
      if (protectedTypes.has(type)) return true;
      if (seen.has(type)) return false;
      seen.add(type);
      return typeDependencies.get(type)?.some((dependency) => carriesProtectedType(dependency, seen)) ?? false;
    };

    for (const module of modules) {
      if (allowed.has(module.name)) continue;
      for (const entry of module.entries.filter(({ key }) => key === 'receives')) {
        for (const received of names([entry], ['receives'])) {
          for (const field of messages.get(received)?.entries.filter(({ key }) => key === 'field') ?? []) {
            const types = names([field], ['field']).filter((type) => carriesProtectedType(type));
            if (types.length) {
              diagnostics.push(`${where(entry)} ${module.name} cannot receive ${received}.${field.name} (${types.join(', ')}). It carries ${boundary.name}, visible to ${[...allowed].join(', ')}.`);
            }
          }
        }
      }
    }
  }
  if (diagnostics.length) throw new Error(diagnostics.join('\n'));

  function where({ at }: PulseEntry | PulseDeclaration) {
    return `${sourceName}:${at.line}:${at.column}:`;
  }
}
