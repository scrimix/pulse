import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatPulse } from '../src/language/format.ts';

// Usage: pnpm format [--check] [files...]   (default: every .pulse file under src/)
const args = process.argv.slice(2);
const check = args.includes('--check');
const named = args.filter((arg) => arg !== '--check');
const files = named.length
  ? named
  : readdirSync('src', { recursive: true }).filter((file) => file.endsWith('.pulse')).map((file) => join('src', file));

let failed = false;
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  let formatted;
  try {
    formatted = formatPulse(source);
  } catch (error) {
    console.error(`${file}:${error.message}`);
    failed = true;
    continue;
  }
  if (formatted === source) continue;
  if (check) {
    console.error(`${file}: not formatted (run pnpm format)`);
    failed = true;
  } else {
    writeFileSync(file, formatted);
    console.log(`formatted ${file}`);
  }
}
if (failed) process.exitCode = 1;
