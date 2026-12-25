// Which names in a file are things of the world (Mia, Lamp, BigBattery): for colouring, here and in VS Code.

/**
 * Declared as `Customer Ann;`, `new Product Lamp by …` or `Arm WarehouseRobot1 { … }`, or named in the list of a loop
 * that makes them (`for part in [Left01, Right01] { new Part part … }`), or given to a scene. Other capitalised names are modules, types and messages.
 */
export function thingsIn(text: string): Set<string> {
  const code = text.replace(/\/\/.*/g, '');
  return new Set([...declared(code)].filter((name) => /^[A-Z]/.test(name)).concat(inLoops(code), inScenes(code)));
}

/** The values of the enums in a text: `upper` and `lower` in `enum PlantSide { upper, lower }`. */
export const valuesIn = (text: string): Set<string> =>
  new Set([...text.replace(/\/\/.*/g, '').matchAll(/\benum\s+\w+\s*\{([^{}]*)\}/g)].flatMap((m) => m[1].split(',').map((v) => v.trim()).filter((v) => /^\w+$/.test(v))));

/** The names given to the scenes that are played: `play PrepareOrder(AnnOrder, AnnPacking)`. */
const inScenes = (code: string): string[] => [...code.matchAll(/\bplay\s+\w+\s*(?=\()/g)]
  .flatMap((play) => items(inside(code, play.index + play[0].length)?.text ?? ''))
  .map((value) => value.replace(/^\w+\s*:\s*/, '')).filter((value) => /^[A-Z]\w*$/.test(value));

const declared = (code: string): Set<string> =>
  new Set([...code.matchAll(/(?:^|[{;}])\s*(?:new\s+)?[A-Z]\w*\s+([A-Za-z]\w*)(?=\s*(?:[{;=]|(?:at|in|by)\b))/gm)].map((m) => m[1]));

/** The names in the lists of loops, where the loop makes a thing with that name. */
function inLoops(code: string): string[] {
  return [...code.matchAll(/\bfor\s+(\w+|\([^()]*\))[^[\]{}();]*?\bin\s*(?=\[)/g)].flatMap((loop) => {
    const list = inside(code, loop.index + loop[0].length);
    const body = list && inside(code, code.indexOf('{', list.end));
    if (!body) return [];
    const made = declared(body.text);
    const variables = loop[1].replace(/[()]/g, '').split(',').map((v) => v.split(':')[0].trim());
    return items(list.text).flatMap((item) => {
      const values = variables.length > 1 ? items(item.replace(/^\(|\)$/g, '')) : [item];
      return values.filter((value, k) => made.has(variables[k]) && /^[A-Z]\w*$/.test(value));
    });
  });
}

/** What is between the bracket at `open` and the one that closes it; nothing while it is still being typed. */
function inside(code: string, open: number): { text: string; end: number } | undefined {
  if (open < 0) return undefined;
  for (let k = open, depth = 0; k < code.length; k++) {
    if ('([{'.includes(code[k])) depth++;
    if (')]}'.includes(code[k]) && --depth === 0) return { text: code.slice(open + 1, k), end: k + 1 };
  }
  return undefined;
}

/** The parts between the commas, but not the commas inside brackets. */
function items(list: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const c of list) {
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}
