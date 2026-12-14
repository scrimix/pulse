// Opens the player on any folder of models: `pnpm dev` here, `node <pulse>/scripts/play.mjs <folder>` in another project.
// Plain Node, nothing to install. Models are read when the page asks for them, so they can be anywhere.
// Usage: play.mjs [folder, or the current one] [--port 4317] [--host 127.0.0.1] [--open]
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** What the page may load from the Pulse repository. */
const code = ['src/player', 'src/core', 'src/language'].map((dir) => join(root, dir) + sep);
const types = { '.html': 'text/html', '.css': 'text/css', '.ts': 'text/javascript' };

/** Every file below a folder with this ending, except in hidden folders and node_modules. */
const filesIn = (dir, ending) => readdirSync(dir, { withFileTypes: true })
  .filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules')
  .flatMap((entry) => (entry.isDirectory() ? filesIn(join(dir, entry.name), ending) : entry.name.endsWith(ending) ? [join(dir, entry.name)] : []));

/** Serves the player for the models in a folder. */
export function player(folder) {
  const dir = resolve(folder);
  const models = () => {
    // A single model is named after its folder.
    const base = existsSync(join(dir, 'scenarios')) ? dirname(dir) : dir;
    return Object.fromEntries(filesIn(dir, '.pulse').map((file) => [relative(base, file).replaceAll(sep, '/'), readFileSync(file, 'utf8')]));
  };
  /** Changes when a model or the player itself does. */
  const version = () => [...filesIn(dir, '.pulse'), ...code.flatMap((at) => filesIn(at, '')), join(root, 'index.html')]
    .map((file) => `${file} ${statSync(file).mtimeMs}`).join('\n');

  return createServer((request, response) => {
    const send = (status, type, body) => response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
    try {
      const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (path === '/models.json') return send(200, 'application/json', JSON.stringify({ folder: basename(dir), files: models() }));
      if (path === '/version') return send(200, 'text/plain', version());
      const file = path === '/' ? join(root, 'index.html') : resolve(join(root, path));
      if (path !== '/' && !code.some((at) => file.startsWith(at))) return send(404, 'text/plain', 'not found');
      if (!existsSync(file) || !types[extname(file)]) return send(404, 'text/plain', 'not found');
      const text = readFileSync(file, 'utf8');
      return send(200, types[extname(file)], file.endsWith('.ts') ? stripTypeScriptTypes(text) : text);
    } catch (error) {
      return send(500, 'text/plain', String(error.message));
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name, otherwise) => { const at = args.indexOf(name); return at < 0 ? otherwise : args.splice(at, 2)[1]; };
  let port = Number(option('--port', 4317));
  const host = option('--host', '127.0.0.1');
  const [folder = '.'] = args.filter((arg) => !arg.startsWith('--'));
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    console.error(`${folder} is not a folder. Usage: play.mjs [folder with models] [--port 4317] [--host 127.0.0.1] [--open]`);
    process.exit(1);
  }
  const server = player(folder);
  const last = port + 20;
  server.on('error', (error) => {
    if (error.code !== 'EADDRINUSE' || port >= last) throw error;
    server.listen(++port, host);
  });
  server.on('listening', () => {
    const url = `http://localhost:${port}/`;
    console.log(`Pulse player for ${resolve(folder)}\n\n  ${url}\n\nThe page follows changes to the files. Ctrl+C stops it.`);
    // In a VS Code terminal, BROWSER opens the page on your own computer and forwards the port to it.
    if (args.includes('--open')) {
      if (process.env.BROWSER) spawn(process.env.BROWSER, [url], { stdio: 'ignore' }).on('error', () => console.log('Open it by hand.'));
      else console.log('No browser to open from here: open it by hand.');
    }
  });
  server.listen(port, host);
}
