// Files that name each other.

/** A file that another one names (`"../shop.pulse"`), as seen from where that one is seen from. */
export function seenFrom(by: string, name: string): string {
  const out: string[] = [];
  for (const part of [...by.split('/').slice(0, -1), ...name.split('/')]) {
    if (part === '..' && out.length && out.at(-1) !== '..') out.pop();
    else if (part !== '.') out.push(part);
  }
  return out.join('/');
}
