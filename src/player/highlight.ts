// Pulse code in the help, in the colours VS Code gives it (editors/vscode-pulse, with its default dark theme).

import { thingsIn } from '../language/things.ts';

const DECLARE = new Set('system layout module device node entity type enum unit message knowledge constraint lifecycle scenarios scenario action state list symbol none true false formula kind knows writes reads receives sends forall exists let in where is and or not first if then else'.split(' '));
const CONTROL = new Set('for of story new change when on at after run until from every emit move to along over wait abort extends id replica holds many by located carries map diagram'.split(' '));
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** HTML for a piece of Pulse, with a class per kind of word. `things`: the names of things in the world, as far as they are known. */
export function highlight(code: string, things = thingsIn(code)): string {
  return code.replace(/(\/\/.*)|("[^"\n]*")|(\d+(?:\.\d+)?(?:ms|s|min|h|d)?\b)|([A-Za-z_]\w*)|[^]/g, (text, comment, string, number, word, at: number) => {
    const before = code.slice(0, at), after = code.slice(at + text.length);
    const kind = comment ? 'comment' : string ? 'string' : number ? 'number' : !word ? ''
      : /\b(scenario|extends|story|action)\s+$/.test(before) ? 'name'
      : /\.$/.test(before) ? 'field'
      // A field can have the name of a keyword.
      : /^[a-z]/.test(word) && /^\??:/.test(after) && !/^(knows|writes|reads|receives|sends|kind)$/.test(word) ? 'field'
      : DECLARE.has(word) ? 'declare'
      : CONTROL.has(word) ? 'control'
      : /^[A-Z]/.test(word) ? (things.has(word) ? 'thing' : 'type')
      : /^\(/.test(after) ? 'name' : 'field';
    return kind ? `<span class="pulse-${kind}">${escape(text)}</span>` : escape(text);
  });
}
