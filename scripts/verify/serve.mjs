// Serves built web apps for the checks that open them in a browser, with the headers of a real server.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { localWebFiles } from '../../server/runtime/web-files.ts';
import { webApps } from '../../server/web/apps.ts';

/** Every app under its path, answered by the code of the server. `folders` holds those that lie somewhere else. */
export async function serveApps(from, folders = new Map()) {
  const root = resolve(from);
  if (!existsSync(root)) throw Error(`${from} is not built.`);
  const own = localWebFiles(root);
  const others = new Map([...folders].map(([app, folder]) => [app, localWebFiles(folder)]));
  const answer = webApps((path, request) => {
    const [, app, ...rest] = path.split('/');
    const other = others.get(app);
    return other ? other(`/${rest.join('/')}`, request) : own(path, request);
  });
  const server = createServer(async (request, response) => {
    const { method, url, headers } = request;
    const page = await answer(
      new Request(new URL(url, 'http://localhost'), { method, headers: { ...headers } }),
    ).catch(() => undefined);
    if (!page) return response.writeHead(404).end();
    response.writeHead(page.status, Object.fromEntries(page.headers));
    if (page.body) Readable.fromWeb(page.body).pipe(response);
    else response.end();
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
      ...{ TUPA_BOOTSTRAP: bootstrap, TUPA_AI: 'off', TUPA_CONNECT_PAGE: `${origin}/connect` },
      ...settings,
    },
    stdio: 'ignore',
  });
  // A failed login can abort all concurrent flows before their normal close.
  // On process exit there is no event loop left for a child callback.
  const close = () => child.kill();
  const clear = () => rmSync(data, { recursive: true, force: true });
  const abort = () => {
    close();
    clear();
  };
  process.once('exit', abort);
  child.once('close', () => {
    process.off('exit', abort);
    clear();
  });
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
