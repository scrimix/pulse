// Pulse code as HTML, in the same colours as in VS Code (editors/vscode-pulse).

import { COLOURS, coloured } from '../language/colours.ts';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** `things`: the names of things in the world, and `values` those of enums, as far as they are known. */
export function highlight(code: string, things?: Set<string>, values?: Set<string>): string {
  let html = '', end = 0;
  for (const { at, text, colour } of coloured(code, things, values)) {
    html += `${escape(code.slice(end, at))}<span class="pulse-${colour}">${escape(text)}</span>`;
    end = at + text.length;
  }
  return html + escape(code.slice(end));
}

/** The style sheet for it. */
export const highlightStyle = Object.entries(COLOURS).map(([name, colour]) => `.pulse-${name} { color: ${colour}; }`).join('\n');
