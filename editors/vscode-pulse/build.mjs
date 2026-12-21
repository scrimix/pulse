// Copies the repository's formatter (with the lexer it imports, what says the colour of each word, and what finds where a name is defined) into the extension as one CommonJS
// file, with TypeScript types stripped. No bundler needed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const read = (path) => readFileSync(new URL(`../../src/language/${path}`, import.meta.url), 'utf8');
const sources = [read('lexer.ts'), read('format.ts'), read('things.ts'), read('colours.ts'), read('files.ts'), read('definitions.ts')];
const exported = sources.flatMap((source) => [...source.matchAll(/^export (?:const|function|class) (\w+)/gm)].map((m) => m[1]));
const body = sources
  .map((source) => stripTypeScriptTypes(source).replace(/^import [^;]*;\n/gm, '').replace(/^export /gm, ''))
  .join('\n');
mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
writeFileSync(
  new URL('./out/format.js', import.meta.url),
  `'use strict';\n// Generated from src/language/{lexer,format,things,colours,files,definitions}.ts by build.mjs. Do not edit.\n${body}\nmodule.exports = { ${exported.join(', ')} };\n`,
);
console.log(`out/format.js: ${exported.join(', ')}`);
