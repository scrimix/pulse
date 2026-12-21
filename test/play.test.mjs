// The player is served for any folder of models, also one outside this repository.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { readSources } from '../scripts/load.mjs';
import { player } from '../scripts/play.mjs';
import { modelEntries } from '../src/player/models';

const project = mkdtempSync(join(tmpdir(), 'pulse-'));
const model = join(project, 'design', 'sync');
const server = player(model);
let url = '';
const get = (path) => fetch(url + path);

beforeAll(async () => {
  mkdirSync(join(model, 'scenarios'), { recursive: true });
  writeFileSync(join(model, 'sync.pulse'), 'system Sync {}\n');
  writeFileSync(join(model, 'scenarios', 'one.pulse'), 'scenarios for "../sync.pulse" {}\n');
  writeFileSync(join(project, 'secret.pulse'), 'outside');
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  url = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => { server.close(); rmSync(project, { recursive: true }); });

test('a single model is listed under its folder, with the files its scenarios name', async () => {
  const entries = modelEntries((await (await get('/models.json')).json()).files);
  expect(entries.map((m) => m.label)).toEqual(['sync/one']);
  expect(Object.keys(entries[0].sources.files).sort()).toEqual(['../sync.pulse', 'one.pulse']);
});

test('a change on disk is served at once and changes the version', async () => {
  const before = await (await get('/version')).text();
  writeFileSync(join(model, 'scenarios', 'two.pulse'), 'scenarios for "../sync.pulse" {}\n');
  expect(await (await get('/version')).text()).not.toBe(before);
  expect(modelEntries((await (await get('/models.json')).json()).files)).toHaveLength(2);
});

test('the page and its code come as a browser can read them, and nothing else is served', async () => {
  expect(await (await get('/')).text()).toContain('/src/player/main.ts');
  const main = await get('/src/player/main.ts');
  expect(main.headers.get('content-type')).toContain('text/javascript');
  expect(await main.text()).not.toContain('type Sources');
  for (const path of ['/package.json', '/src/player/..%2f..%2fpackage.json', '/src/models/shop/history.md', '/secret.pulse']) expect((await get(path)).status, path).toBe(404);
});

test('the command line reads the files a scenario starts from, in another folder too', () => {
  const dir = join(project, 'design', 'greeting');
  const files = {
    'x.pulse': 'system X { knowledge All { entity Person; message Hello { to: id Person; } } module A { knows: All; } }',
    'common/set-up.pulse': 'scenarios for "../x.pulse" { scenario SetUp { run until 1h; Person Ann; } }',
    'scenarios/s.pulse': 'import SetUp from "../common/set-up.pulse"; scenarios for "../x.pulse" { scenario Greet extends SetUp { story S at 1s { A -> Hello(Ann) -> Ann } } }',
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  expect(Object.keys(readSources(join(dir, 'scenarios', 's.pulse')).files)).toContain('../common/set-up.pulse');
});
