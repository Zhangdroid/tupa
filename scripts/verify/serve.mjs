// Serves built web apps for the checks that open them in a browser.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const types = {
  css: 'text/css',
  html: 'text/html',
  js: 'text/javascript',
  json: 'application/json',
  svg: 'image/svg+xml',
  wasm: 'application/wasm',
};

/** Every app under its path. `folders` holds those that lie somewhere else. */
export async function serveApps(from, folders = new Map()) {
  const root = resolve(from);
  if (!existsSync(root)) throw Error(`${from} is not built.`);
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    // An URL has no .. left in its path.
    const [, app, ...rest] = decodeURIComponent(pathname).split('/');
    const own = join(root, app, 'index.html');
    const folder = folders.get(app) ?? (app && existsSync(own) ? join(root, app) : root);
    let file = folder === root ? join(root, app, ...rest) : join(folder, ...rest);
    if (!file.startsWith(folder)) return response.writeHead(404).end();
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (extname(file)) return response.writeHead(404).end();
      file = join(folder, 'index.html');
    }
    const type = types[extname(file).slice(1)] ?? 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type });
    createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, close: () => server.close() };
}
