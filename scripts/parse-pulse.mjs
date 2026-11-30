import { readFileSync } from 'node:fs';
import { parsePulse } from '../src/language/parser.ts';
import { assertKnowledgeBoundaries } from '../src/language/knowledge.ts';

const [filename, ...extra] = process.argv.slice(2);
if (!filename || extra.length) {
  console.error('Usage: pnpm parse <file.pulse>');
  process.exitCode = 1;
} else {
  try {
    const system = parsePulse(readFileSync(filename, 'utf8'), filename);
    assertKnowledgeBoundaries(system, filename);
    console.log(JSON.stringify(system, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
