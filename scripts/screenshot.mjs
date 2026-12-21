// Screenshots of the player, for checking a view without opening a browser.
// Usage: pnpm shot [--model energy/scenarios/summer-day-goes-wrong.pulse] [--scenario Name] [--view dataflow|floor|state|code]
//                  [--time 1200] [--play seconds] [--click selector, or several: a then b] [--hover selector] [--tab trace|knowledge] [--help 0|1|2] [--out shot.png] [--url http://localhost:4317/]
// Uses --url, else a running `pnpm dev`, else starts a server of its own. Needs Chromium: `pnpm exec playwright install --with-deps chromium`
// (the dev container does this when it is built).
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, k, all) => (a.startsWith('--') ? [...pairs, [a.slice(2), all[k + 1]]] : pairs), []));
const out = resolve(args.out ?? 'shot.png');
let server;
let url = args.url;
// Use `pnpm dev` when it is up.
if (!url && await fetch('http://localhost:4317/').then((r) => r.ok, () => false)) url = 'http://localhost:4317/';
if (!url) {
  server = spawn(process.execPath, ['scripts/play.mjs', 'src/models', '--port', '4318'], { cwd: resolve(import.meta.dirname, '..'), stdio: 'ignore' });
  url = 'http://localhost:4318/';
}
try {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  for (let tries = 0; ; tries++) {
    try { await page.goto(url); break; } catch (e) { if (tries > 40) throw e; await page.waitForTimeout(250); }
  }
  await page.waitForSelector('#model option', { state: 'attached' });
  if (args.model) await page.selectOption('#model', args.model);
  if (args.scenario) await page.selectOption('#scenario', args.scenario);
  if (args.view) await page.click(`.views button[data-view="${args.view}"]`);
  // Seek like a click on a trace row: the slider counts events, not seconds.
  if (args.time) await page.evaluate((t) => { const el = document.createElement('i'); el.dataset.t = t; document.body.append(el); el.click(); el.remove(); }, args.time);
  if (args.play) { await page.click('#play'); await page.waitForTimeout(Number(args.play) * 1000); await page.click('#play'); }
  if (args.click) for (const at of args.click.split(' then ')) await page.click(at);
  if (args.hover) await page.hover(args.hover);
  if (args.tab) await page.click(`.tabs nav button[data-tab="${args.tab}"]`);
  if (args.help) { await page.click('#help-open'); await page.click(`#help-pages button[data-page="${args.help}"]`); }
  await page.waitForTimeout(300);
  await page.screenshot({ path: out, fullPage: Boolean(args.tab) });
  await browser.close();
  console.log(out);
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
} finally {
  server?.kill();
}
