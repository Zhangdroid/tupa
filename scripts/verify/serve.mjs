// Serves built web apps for the checks that open them in a browser.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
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

const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

/**
 * A new Tupa server with one account and nothing in it, for what the demo cannot show. It keeps
 * everything in a temporary folder and leaves nothing behind. Without a name it has no account yet.
 * `address` is what people see when the browser is told that it leads here.
 */
export async function startServer({
  name = 'Dana',
  email = 'dana@example.test',
  address,
  settings = {},
} = {}) {
  if (!existsSync('dist/server.mjs') || !existsSync('dist/web'))
    throw Error('Run node scripts/build.mjs and node scripts/build-web.mjs first.');
  const data = mkdtempSync(join(tmpdir(), 'tupa-flow-'));
  const port = await freePort();
  const local = `http://localhost:${port}`;
  const origin = address ?? local;
  const bootstrap = randomUUID();
  // No setting of a real installation reaches it.
  const { PATH, HOME } = process.env;
  const child = spawn(process.execPath, [resolve('dist/server.mjs')], {
    env: {
      ...{ PATH, HOME, PORT: String(port), TUPA_DATA: data, TUPA_ORIGIN: origin },
      ...{ TUPA_BOOTSTRAP: bootstrap, TUPA_AI: 'off', ...settings },
    },
    stdio: 'ignore',
  });
  const close = () => {
    child.once('exit', () => rmSync(data, { recursive: true, force: true }));
    child.kill();
  };
  const person = { email, password: `flow ${randomUUID()}` };
  try {
    for (let attempt = 0; ; attempt++) {
      const response = await (
        name
          ? fetch(`${local}/v1/auth/register`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...person, name, bootstrap }),
            })
          : fetch(`${local}/health`)
      ).catch(() => undefined);
      if (response?.ok) break;
      if (response || attempt > 100 || child.exitCode !== null)
        throw Error(`The server did not start (${response?.status ?? 'no answer'}).`);
      await new Promise((done) => setTimeout(done, 100));
    }
  } catch (error) {
    close();
    throw error;
  }
  return { origin, port, bootstrap, person, close };
}
