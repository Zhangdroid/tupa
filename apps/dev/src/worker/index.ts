import { addRun, type Run, type Summary, summaryOf } from '../report';
import { mayPublish } from './publisher';
import { refresh, type Status } from './store';

/*
 * dev.tupa.one. Everything it shows lies in one bucket, the pages too, so a workflow can publish both
 * without a key to Cloudflare:
 *
 *   data/index.json          all runs, newest first
 *   data/apps.json           where each app can be used, for the list on tupa.one
 *   data/runs/<id>/…         run.json, films and pictures of one run
 *   site/current             the name of the build that is shown, and of the one before
 *   site/<build>/…           its files
 */

/** The part of an R2 bucket that is used here. */
export interface Bucket {
  get(key: string, options?: { range?: Headers }): Promise<Stored | null>;
  put(
    key: string,
    value: ReadableStream | Uint8Array<ArrayBuffer> | string | null,
    options?: {
      httpMetadata?: { contentType: string };
      onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string };
    },
  ): Promise<unknown>;
  list(options: { prefix: string; cursor?: string; delimiter?: string }): Promise<{
    objects: { key: string }[];
    delimitedPrefixes: string[];
    truncated: boolean;
    cursor?: string;
  }>;
  delete(keys: string[]): Promise<void>;
}
interface Stored {
  body: ReadableStream;
  etag: string;
  httpEtag: string;
  size: number;
  range?: { offset?: number; length?: number; suffix?: number };
  text(): Promise<string>;
}
export interface Env {
  FILES: Bucket;
  REPOSITORY_ID: string;
  TUPA_REPORT_KEY?: string;
}

const TYPES: Record<string, string> = {
  css: 'text/css; charset=utf-8',
  html: 'text/html; charset=utf-8',
  jpg: 'image/jpeg',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json',
  mp4: 'video/mp4',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  wasm: 'application/wasm',
  webp: 'image/webp',
  woff2: 'font/woff2',
};
const typeOf = (path: string) => TYPES[path.slice(path.lastIndexOf('.') + 1)];
const APPS = '/data/apps.json';
const RUN_FILE = /^\/data\/runs\/([\w-]{1,64})\/[\w-]{1,120}\.(json|mp4|webp|jpg)$/;
const SITE_FILE = /^\/data\/site\/([\w-]{1,64})\/((?:[\w-]+\/)?[\w.-]{1,120})$/;

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://github.com https://raw.githubusercontent.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const say = (status: number, text: string) => new Response(text, { status, headers: HEADERS });

const FOREVER = 'public, max-age=31536000, immutable';

/** Answers with a file. A film is asked for in parts, and Safari plays it only then. */
const send = async (
  bucket: Bucket,
  key: string,
  request: Request,
  cache: string,
  type?: string,
) => {
  const ranged = request.headers.has('Range');
  const file = await bucket.get(key, ranged ? { range: request.headers } : {});
  if (!file) return undefined;
  const headers = new Headers({
    ...HEADERS,
    'Content-Type': type ?? typeOf(key) ?? 'application/octet-stream',
    'Cache-Control': cache,
    'Accept-Ranges': 'bytes',
    ETag: file.httpEtag,
  });
  if (!ranged && request.headers.get('If-None-Match')?.includes(file.httpEtag))
    return new Response(null, { status: 304, headers });
  let status = 200;
  if (ranged && file.range) {
    const { suffix } = file.range;
    const offset = suffix === undefined ? (file.range.offset ?? 0) : file.size - suffix;
    const length = suffix ?? file.range.length ?? file.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${file.size}`);
    headers.set('Content-Length', String(length));
    status = 206;
  }
  return new Response(request.method === 'HEAD' ? null : file.body, { status, headers });
};

const remove = async (bucket: Bucket, prefix: string) => {
  for (;;) {
    const { objects, truncated } = await bucket.list({ prefix });
    if (objects.length) await bucket.delete(objects.map(({ key }) => key));
    if (!truncated) return;
  }
};

/** Puts an uploaded run into the list. Two that finish at once must both get in. */
const listRun = async (bucket: Bucket, id: string) => {
  const file = await bucket.get(`data/runs/${id}/run.json`);
  if (!file) return say(409, 'Upload run.json first.');
  const run = JSON.parse(await file.text()) as Run;
  if (run.id !== id) return say(400, 'run.json belongs to another run.');
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = await bucket.get('data/index.json');
    const { runs } = before
      ? (JSON.parse(await before.text()) as { runs: Summary[] })
      : { runs: [] };
    const { kept, gone } = addRun(runs, summaryOf(run));
    const written = await bucket.put('data/index.json', JSON.stringify({ runs: kept }), {
      httpMetadata: { contentType: 'application/json' },
      onlyIf: before ? { etagMatches: before.etag } : { etagDoesNotMatch: '*' },
    });
    if (!written) continue;
    for (const old of gone) await remove(bucket, `data/runs/${old}/`);
    return say(200, 'Published.');
  }
  return say(409, 'Another run is being published. Try again.');
};

const builds = async (bucket: Bucket) =>
  (await (await bucket.get('site/current'))?.text())?.split(' ').filter(Boolean) ?? [];

/** Shows a new build of the pages. The one before stays for those who have it open. */
const showSite = async (bucket: Bucket, build: string) => {
  if (!(await bucket.get(`site/${build}/index.html`))) return say(409, 'Upload index.html first.');
  const [now = '', earlier = ''] = await builds(bucket);
  // The same build again must not forget the one before.
  const before = now === build ? earlier : now;
  await bucket.put('site/current', `${build} ${before}`);
  const { delimitedPrefixes } = await bucket.list({ prefix: 'site/', delimiter: '/' });
  for (const prefix of delimitedPrefixes)
    if (prefix !== `site/${build}/` && prefix !== `site/${before}/`) await remove(bucket, prefix);
  return say(200, 'Published.');
};

/**
 * Keeps many files of one run or build. Cloudflare counts requests, not files, so they come together: the
 * length of a list in four bytes, the list with the name and size of each file, and then their bytes.
 */
const unpack = async (request: Request, path: string, bucket: Bucket) => {
  const body = await request.arrayBuffer();
  let files: { name: string; size: number }[];
  let from: number;
  try {
    from = 4 + new DataView(body).getUint32(0);
    files = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, from - 4))) as typeof files;
    if (from + files.reduce((sum, { size }) => sum + size, 0) !== body.byteLength) throw Error();
  } catch {
    return say(400, 'These are not files with a list of them.');
  }
  const parts = files.map(({ name, size }) => {
    const start = from;
    from += size;
    return { place: placeOf(`${path}/${name}`), bytes: new Uint8Array(body, start, size) };
  });
  // All or none, so that a wrong name is not found out half way.
  if (parts.some(({ place }) => !place)) return say(415, 'One of these has no place here.');
  await Promise.all(
    parts.map(({ place, bytes }) =>
      bucket.put(place!.key, bytes, { httpMetadata: { contentType: place!.contentType } }),
    ),
  );
  return say(201, 'Kept.');
};

/** Where an uploaded file belongs in the bucket. */
const placeOf = (path: string) => {
  const [, build, file] = SITE_FILE.exec(path) ?? [];
  const contentType = typeOf(path);
  if (!contentType || !(build || RUN_FILE.test(path))) return undefined;
  return { key: build ? `site/${build}/${file}` : path.slice(1), contentType };
};

const publish = async (request: Request, path: string, env: Env) => {
  const trust = {
    repository: env.REPOSITORY_ID,
    audience: new URL(request.url).origin,
    key: env.TUPA_REPORT_KEY,
  };
  if (!(await mayPublish(request, trust))) return say(401, 'You may not publish here.');
  if (request.method === 'PUT' && path === APPS) {
    await env.FILES.put(APPS.slice(1), request.body, {
      httpMetadata: { contentType: 'application/json' },
    });
    return say(201, 'Kept.');
  }
  const place = placeOf(path);
  if (request.method === 'PUT' && place) {
    const { key, contentType } = place;
    await env.FILES.put(key, request.body, { httpMetadata: { contentType } });
    return say(201, 'Kept.');
  }
  const [, kind, id] = /^\/data\/(runs|site)\/([\w-]{1,64})$/.exec(path) ?? [];
  if (request.method === 'PUT' && id) return unpack(request, path, env.FILES);
  if (request.method === 'POST' && id)
    return kind === 'runs' ? listRun(env.FILES, id) : showSite(env.FILES, id);
  return say(404, 'Not found');
};

/** The timer of the workflows can stay silent for days, so the Worker itself asks the App Store. */
const lookAgain = async (bucket: Bucket) => {
  const file = await bucket.get(APPS.slice(1));
  const status = file && (await refresh(JSON.parse(await file.text()) as Status));
  if (!status) return;
  await bucket.put(APPS.slice(1), JSON.stringify(status), {
    httpMetadata: { contentType: 'application/json' },
    // A workflow may have published in the meantime, and it knows more.
    onlyIf: { etagMatches: file.etag },
  });
};

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await lookAgain(env.FILES);
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'PUT' || request.method === 'POST')
      return publish(request, pathname, env);
    if (request.method !== 'GET' && request.method !== 'HEAD') return say(405, 'Not allowed');
    if (pathname === '/data/index.json')
      return (
        (await send(env.FILES, 'data/index.json', request, 'no-cache')) ??
        Response.json({ runs: [] }, { headers: HEADERS })
      );
    if (pathname === APPS)
      return (await send(env.FILES, APPS.slice(1), request, 'no-cache')) ?? say(404, 'Not found');
    if (pathname.startsWith('/data/'))
      return (
        (RUN_FILE.test(pathname) && (await send(env.FILES, pathname.slice(1), request, FOREVER))) ||
        say(404, 'Not found')
      );
    const [build, before] = await builds(env.FILES);
    if (!build) return say(503, 'Nothing is published yet.');
    // Pages have no ending. Whatever has one is a file.
    if (/\.\w+$/.test(pathname)) {
      const isAsset = pathname.startsWith('/assets/');
      const get = (from: string) =>
        send(
          env.FILES,
          `site/${from}${pathname}`,
          request,
          isAsset ? FOREVER : 'public, max-age=300',
        );
      return (
        (await get(build)) ??
        (isAsset && before ? await get(before) : undefined) ??
        say(404, 'Not found')
      );
    }
    return (
      (await send(env.FILES, `site/${build}/index.html`, request, 'no-cache')) ??
      say(503, 'Nothing is published yet.')
    );
  },
};
