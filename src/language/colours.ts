// What kind of word each word of a Pulse file is: the one rule for colours, in the player and in VS Code.

import { thingsIn, valuesIn } from './things.ts';

/** The colours, as in VS Code's dark theme. The player and the extension both take them from here. */
export const COLOURS = {
  comment: '#6a9955', string: '#ce9178', number: '#b5cea8', declare: '#569cd6', control: '#c586c0', type: '#4ec9b0', name: '#dcdcaa', field: '#9cdcfe', thing: '#4fc1ff',
};
export type Colour = keyof typeof COLOURS;

const DECLARE = new Set('system layout module device node entity type enum unit message knowledge constraint issue lifecycle scenarios scenario scene import action state none true false formula kind knows writes reads receives sends forall exists let in where is and or not if then else'.split(' '));
const CONTROL = new Set('for does of story play new change on at after run until loop from every move to along over wait extends id replica holds many by located carries map diagram'.split(' '));

/** `things`: the names of things in the world, as far as they are known; `values`: the values of enums, coloured as other values are. */
export function coloured(code: string, things: Set<string> = thingsIn(code), values: Set<string> = valuesIn(code)): { at: number; text: string; colour: Colour }[] {
  const out: { at: number; text: string; colour: Colour }[] = [];
  for (const m of code.matchAll(/(\/\/.*)|("[^"\n]*")|(\d+:\d\d\b|\d+(?:\.\d+)?(?:ms|s|min|h|d)?\b)|([A-Za-z_]\w*)/g)) {
    const [text, comment, string, number, word] = m;
    const at = m.index;
    const line = code.lastIndexOf('\n', at - 1) + 1;
    const before = code.slice(line, at), after = code.slice(at + text.length, at + text.length + 2);
    const colour: Colour = comment ? 'comment' : string ? 'string' : number ? 'number'
      : /\b(scenario|extends|story|scene|play|action|import(?:\s+\w+,)*)\s+$/.test(before) ? 'name'
      : /\.$/.test(before) ? 'field'
      // A field can have the name of a keyword.
      : /^[a-z]/.test(word) && /^\??:/.test(after) && !/^(knows|writes|reads|by|receives|sends|kind)$/.test(word) ? 'field'
      : DECLARE.has(word) ? 'declare'
      : CONTROL.has(word) || (word === 'start' && !before.trim() && after === ' {') ? 'control'
      : /^[A-Z]/.test(word) ? (things.has(word) ? 'thing' : 'type')
      : values.has(word) ? 'number'
      : /^\(/.test(after) ? 'name' : 'field';
    out.push({ at, text, colour });
  }
  return out;
}
