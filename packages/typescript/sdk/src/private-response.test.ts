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
  expect(await client.memoryRules()).toEqual({ items: [] });
  expect(client.credentials.accessToken).toBe('rotated');
});
