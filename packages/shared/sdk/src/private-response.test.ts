import { expect, it } from 'vite-plus/test';
import { TupaClient } from './index';
import { uuid7 } from './uuid';

it('discards a private body when the login changes during JSON decoding', async () => {
  const credentials = { accessToken: 'before' };
  const client = new TupaClient('https://example.test', credentials, async () => {
    const response = Response.json({ items: [] });
    const decode = response.json.bind(response);
    response.json = async () => {
      const result = await decode();
      credentials.accessToken = 'after';
      return result;
    };
    return response;
  });
  await expect(client.personalMemories({ ruleId: uuid7() })).rejects.toThrow('session_changed');
});
it('keeps a legitimate token rotation within the same session', async () => {
  const client = new TupaClient(
    'https://example.test',
    { accessToken: 'initial', refreshToken: 'refresh' },
    async (url, init) => {
      if (url instanceof URL && url.pathname.endsWith('/auth/refresh'))
        return Response.json({ accessToken: 'rotated', refreshToken: 'renewed' });
      if (new Headers(init?.headers).get('Authorization') !== 'Bearer rotated')
        return new Response(null, { status: 401 });
      return Response.json({ items: [] });
    },
  );
  const before = client.sessionKey;
  expect(await client.memoryRules()).toEqual({ items: [] });
  expect(client.sessionKey).toBe(before);
  expect(client.credentials.accessToken).toBe('rotated');
});

it.each(['zone', 'reader', 'thumbnail', 'history', 'feed', 'account'] as const)(
  'drops a late %s response after switching logins',
  async (kind) => {
    const credentials = { accessToken: 'before' };
    const consumed = Promise.withResolvers<void>();
    const body = Promise.withResolvers<void>();
    const client = new TupaClient('https://example.test', credentials, async () => {
      let sent = false;
      return new Response(
        new ReadableStream(
          {
            async pull(out) {
              if (sent) return;
              sent = true;
              out.enqueue(new TextEncoder().encode('{"items":[]}'));
              consumed.resolve();
              await body.promise;
              out.close();
            },
          },
          { highWaterMark: 0 },
        ),
      );
    });
    const reader = client.zoneReader('trip');
    const reading = {
      zone: () => client.zoneFile('trip', 'photo'),
      reader: () => reader.download('photo'),
      thumbnail: () => client.zoneThumbnail('trip', 'photo'),
      history: () => client.zoneHistory('trip', 'id'),
      feed: () => reader.pull(0),
      account: () => client.download('photo'),
    }[kind]();
    await consumed.promise;
    credentials.accessToken = 'after';
    body.resolve();
    await expect(reading).rejects.toThrow('session_changed');
  },
);

it('does not upload a thumbnail under the next account', async () => {
  let calls = 0;
  const client = new TupaClient('https://example.test', { accessToken: 'before' }, async () => {
    calls++;
    return new Response();
  });
  const saving = client.putThumbnail('trip', 'photo', new Blob(['small']));
  client.credentials = { accessToken: 'after' };
  await expect(saving).rejects.toThrow('session_changed');
  expect(calls).toBe(0);
});

it('discards even buffered assistant frames after switching accounts', async () => {
  const credentials = { accessToken: 'before' };
  const client = new TupaClient(
    'https://example.test',
    credentials,
    async () =>
      new Response(
        ['one', 'two']
          .map((text) => 'data: ' + JSON.stringify({ type: 'text', text }) + '\n\n')
          .join(''),
      ),
  );
  const stream = client.assistant.ask({ text: 'Hello' });
  expect((await stream.next()).value).toEqual({ type: 'text', text: 'one' });
  credentials.accessToken = 'after';
  await expect(stream.next()).rejects.toThrow('session_changed');
});

it('pins a lazy assistant request before the first frame is read', async () => {
  let calls = 0;
  const client = new TupaClient('https://example.test', { accessToken: 'before' }, async () => {
    calls++;
    return new Response('data: {}\n\n');
  });
  const stream = client.assistant.ask({ text: 'Private question' });
  client.credentials = { accessToken: 'after' };
  await expect(stream.next()).rejects.toThrow('session_changed');
  expect(calls).toBe(0);
});
