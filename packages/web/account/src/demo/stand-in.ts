/*
 * The browser inside another app, such as the one that opens a link in X on an iPhone, has no service
 * workers. There the same server runs in an ordinary worker of the page, and the page hands it every
 * request that a service worker would have caught. Both sides of that talk are here.
 */

/** What the server answers itself. Everything else is a file of the apps. */
export const serverPaths = /^\/(v1|mcp|oauth|download|\.well-known|health|openapi\.json)(\/|$)/;
/** The server and every page and worker that asks it. */
const line = 'tupa-demo-server';

type Question =
  | { kind: 'hello' }
  | {
      kind: 'ask';
      id: string;
      url: string;
      method: string;
      headers: [string, string][];
      body?: ArrayBuffer;
    }
  | { kind: 'stop'; id: string };
type Answer =
  | { kind: 'here'; server: string }
  | {
      kind: 'head';
      id: string;
      status: number;
      headers: [string, string][];
      hasBody: boolean;
    }
  | { kind: 'part'; id: string; bytes: Uint8Array<ArrayBuffer> }
  | { kind: 'end'; id: string }
  | { kind: 'failed'; id: string };

/** The side of the server. One tab holds it, and the next in line goes on when that one closes. */
export function serveTabs(answer: (request: Request) => Promise<Response>) {
  const channel = new BroadcastChannel(line);
  const server = crypto.randomUUID();
  const say = (message: Answer) => channel.postMessage(message);
  const stops = new Map<string, () => void>();
  const reply = async ({ id, url, ...asked }: Extract<Question, { kind: 'ask' }>) => {
    try {
      const response = await answer(new Request(url, asked));
      if (response.type === 'error') throw Error('No connection.');
      const reader = response.body?.getReader();
      say({
        kind: 'head',
        id,
        status: response.status,
        headers: [...response.headers],
        hasBody: Boolean(reader),
      });
      if (!reader) return;
      stops.set(id, () => void reader.cancel().catch(() => {}));
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        say({ kind: 'part', id, bytes: value });
      }
      say({ kind: 'end', id });
    } catch {
      say({ kind: 'failed', id });
    } finally {
      stops.delete(id);
    }
  };
  void navigator.locks.request(line, () => {
    channel.onmessage = ({ data }: MessageEvent<Question>) => {
      if (data.kind === 'hello') say({ kind: 'here', server });
      else if (data.kind === 'ask') void reply(data);
      else if (data.kind === 'stop') stops.get(data.id)?.();
    };
    say({ kind: 'here', server });
    return new Promise(() => {});
  });
}

/** The side of a page or of one of its workers. From now on `fetch` asks that server. */
export function askStandIn() {
  const channel = new BroadcastChannel(line);
  const say = (message: Question) => channel.postMessage(message);
  const waiting = new Map<string, (answer: Answer) => void>();
  let server: string | undefined;
  let found!: () => void;
  const here = new Promise<void>((done) => (found = done));
  channel.onmessage = ({ data }: MessageEvent<Answer | Question>) => {
    if (data.kind === 'here') {
      // The tab with the server closed. What it had not answered is lost, as when a line breaks.
      if (server && server !== data.server)
        for (const [id, hear] of waiting) hear({ kind: 'failed', id });
      server = data.server;
      found();
    } else if ('id' in data) waiting.get(data.id)?.(data as Answer);
  };
  say({ kind: 'hello' });

  const ask = async (request: Request) => {
    const { url, method, headers, signal } = request;
    const body = ['GET', 'HEAD'].includes(method) ? undefined : await request.arrayBuffer();
    await here;
    signal.throwIfAborted();
    const id = crypto.randomUUID();
    return new Promise<Response>((done, failed) => {
      let parts: ReadableStreamDefaultController<Uint8Array> | undefined;
      const over = () => {
        waiting.delete(id);
        signal.removeEventListener('abort', stop);
      };
      const fail = (reason: unknown) => {
        over();
        failed(reason);
        parts?.error(reason);
      };
      const stop = () => {
        say({ kind: 'stop', id });
        fail(signal.reason);
      };
      signal.addEventListener('abort', stop);
      waiting.set(id, (answer) => {
        if (answer.kind === 'failed') fail(new TypeError('Failed to fetch'));
        else if (answer.kind === 'part') parts?.enqueue(answer.bytes);
        else if (answer.kind === 'end') {
          over();
          parts?.close();
        } else if (answer.kind === 'head') {
          const { status, headers, hasBody } = answer;
          const stream = hasBody
            ? new ReadableStream<Uint8Array>({
                start: (controller) => void (parts = controller),
                cancel: () => {
                  over();
                  say({ kind: 'stop', id });
                },
              })
            : null;
          if (!hasBody) over();
          done(new Response(stream, { status, headers }));
        }
      });
      const all = [...headers];
      say({ kind: 'ask', id, url, method, headers: all, ...(body && { body }) });
    });
  };

  const network = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    return url.origin === location.origin && serverPaths.test(url.pathname)
      ? ask(new Request(input, init))
      : network(input, init);
  };
  return here;
}
