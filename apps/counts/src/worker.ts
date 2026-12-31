import { SITES } from './client';
import { cookieFor, isKey, isOwner } from './owner';
import { Counts, type Pressed, type Sql, VISIT, type Visitor } from './store';

/*
 * counts.tupa.one. It adds up what visitors press on the two sites, see README.md. It never keeps who
 * pressed: no address, no browser, and the time only as an hour. How it counts visitors is in store.ts.
 */

interface Env {
  COUNTS: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  /** Holds the address of a visitor for a minute, at Cloudflare. */
  LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const HEADERS = {
  'Cache-Control': 'no-store, no-transform',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const say = (status: number) => new Response(null, { status, headers: HEADERS });

const text = (value: unknown, pattern: RegExp) => typeof value === 'string' && pattern.test(value);
/** What a page of ours says about itself, or nothing for anything else. */
const readSent = (origin: string | null, body: string) => {
  const site = SITES.find((one) => origin === `https://${one}`);
  if (!site || body.length > 6000) return;
  let sent: Partial<Record<keyof Pressed, unknown>>;
  try {
    sent = (JSON.parse(body) ?? {}) as typeof sent;
  } catch {
    return;
  }
  const { lang, source, pressed } = sent;
  if (!text(lang, /^[a-z]{2}$/) || !text(source, /^[a-z0-9][a-z0-9._-]{0,39}$/)) return;
  return { site, lang, source, pressed } as Omit<Pressed, 'pressed'> & { pressed: unknown };
};
/** What a page sends, if it is what such a page can send. */
export function readPressed(origin: string | null, body: string): Pressed | undefined {
  const sent = readSent(origin, body);
  const { pressed } = sent ?? {};
  if (
    !sent ||
    !Array.isArray(pressed) ||
    !pressed.length ||
    pressed.length > 40 ||
    !pressed.every(
      (one) =>
        Array.isArray(one) &&
        text(one[0], /^\/[a-z0-9/-]{0,60}$/) &&
        text(one[1], /^[a-z][A-Za-z0-9:.-]{0,59}$/) &&
        one[1] !== VISIT,
    )
  )
    return;
  // Written anew, so that nothing else that was sent goes any further.
  return { ...sent, pressed: pressed.map(([page, name]) => [page, name]) as Pressed['pressed'] };
}

/** Programs that say what they are. One that hides it and runs the page can't be told apart here. */
const PROGRAM =
  /bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|facebookexternalhit|embedly|monitor|uptime|pingdom|python|curl|wget|okhttp|axios|java\/|^$/i;

const receive = async (request: Request, env: Env) => {
  const browser = request.headers.get('User-Agent') ?? '';
  if (PROGRAM.test(browser)) return say(204);
  // The owner tries things all day, and would be the most eager visitor.
  if (await isOwner(request)) return say(204);
  const add = (path: string, what: Pressed | Visitor) =>
    env.COUNTS.getByName('all').fetch(
      new Request(`https://counts/${path}`, { method: 'POST', body: JSON.stringify(what) }),
    );
  const origin = request.headers.get('Origin');
  const body = await request.text();
  if (request.url.endsWith('/visit')) {
    const sent = readSent(origin, body);
    if (!sent) return say(400);
    const { site, lang, source } = sent;
    const address = request.headers.get('CF-Connecting-IP') ?? '';
    await add('visit', { site, lang, source, address, browser });
    return say(204);
  }
  const pressed = readPressed(origin, body);
  if (!pressed) return say(400);
  await add('add', pressed);
  return say(204);
};

export default {
  async fetch(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    const { method } = request;
    if (method === 'POST' && ['/count', '/visit', '/open'].includes(pathname)) {
      const key = request.headers.get('CF-Connecting-IP') ?? '';
      if (!(await env.LIMIT.limit({ key })).success) return say(429);
      if (pathname !== '/open') return receive(request, env);
      const word = (await request.text()).slice(0, 100);
      if (!(await isKey(word))) return say(401);
      return new Response(null, {
        status: 204,
        headers: { ...HEADERS, 'Set-Cookie': cookieFor(word) },
      });
    }
    if (method === 'GET' && pathname === '/data') {
      if (!(await isOwner(request))) return say(401);
      const since = Number(searchParams.get('since')) || 0;
      const rows = await env.COUNTS.getByName('all').fetch(
        new Request(`https://counts/?since=${since}`),
      );
      return new Response(rows.body, {
        headers: { ...HEADERS, 'Content-Type': 'application/json' },
      });
    }
    return say(404);
  },
};

interface Storage {
  sql: Sql;
  setAlarm(time: number): Promise<void>;
}
/** The one place where the counts are, so that two visitors at once never lose one. */
export class CountsObject {
  #counts: Counts;
  #storage: Storage;
  constructor(state: { storage: Storage }) {
    this.#storage = state.storage;
    this.#counts = new Counts(state.storage.sql);
  }
  async fetch(request: Request) {
    if (request.method === 'POST') {
      const sent = await request.json();
      if (request.url.endsWith('/visit')) {
        // Set first, so that what the visit leaves behind always has an end.
        await this.#storage.setAlarm(this.#counts.endOfDay());
        await this.#counts.visit(sent as Visitor);
      } else this.#counts.add(sent as Pressed);
      return new Response();
    }
    const since = Number(new URL(request.url).searchParams.get('since'));
    return Response.json(this.#counts.since(since));
  }
  /** The day of the visitors is over. */
  alarm() {
    this.#counts.forget();
  }
}
