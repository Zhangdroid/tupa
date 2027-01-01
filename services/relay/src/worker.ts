import { relay } from './relay';
import { type Sealer, sealer } from './seal';

/*
 * mcp.tupa.one/my. It passes on what ChatGPT asks to the server that a person named, see README.md.
 * It has no database and writes no log.
 */

interface Env {
  RELAY_ORIGIN: string;
  /** Seals what the relay hands out. A new one ends every connection. */
  RELAY_KEY: string;
  /** Only while it runs on this computer. */
  RELAY_LOCAL?: string;
  WEB: { fetch(request: Request): Promise<Response> };
  LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

/** The same for every request of an isolate, so that its keys are made once. */
let known: { key: string; sealer: Sealer } | undefined;

export default {
  async fetch(request: Request, env: Env) {
    const { RELAY_ORIGIN: origin, RELAY_KEY: key } = env;
    if (known?.key !== key) known = { key, sealer: sealer(key) };
    const { pathname } = new URL(request.url);
    // Its icons and code. The page itself only comes with its headers.
    if (/^\/my\/(assets\/[\w.-]+|icon(-dark)?\.svg)$/.test(pathname)) return env.WEB.fetch(request);
    return relay({
      origin,
      sealer: known.sealer,
      ask: (url, init) => fetch(url, init),
      page: () => env.WEB.fetch(new Request(`${origin}/my/index.html`)),
      mayAsk: async (address) => (await env.LIMIT.limit({ key: address })).success,
      isLocal: env.RELAY_LOCAL === 'true',
    })(request);
  },
};
