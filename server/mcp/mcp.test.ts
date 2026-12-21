import { it, expect } from 'vite-plus/test';
import { Hono } from 'hono';
import type { CloudApp } from '../api/types';
import { authenticate } from '../auth/routes';
import { fixture } from '../runtime/test-installation';
import { mcpRoutes } from './routes';

it('gates MCP writes and forwards the original bearer and selected zone', async () => {
  const { platform, client, post } = await fixture();
  const app: CloudApp = new Hono();
  const zoneId = (await client.createZone('Selected')).id;
  let credential = await post('me/tokens', { scope: 'read', zoneId });
  app.use('/mcp', async (c, next) => {
    c.set('principal', await authenticate(platform, credential.token, zoneId));
    await next();
  });
  app.get('/v1/search', (c) => {
    expect(c.req.header('authorization') === 'Bearer ' + credential.token).toBe(true);
    expect(c.req.header('x-zone-id')).toBe(zoneId);
    if (c.req.query('offset'))
      expect(c.req.query()).toMatchObject({ lat: '37.77', lng: '-122.4', km: '8', offset: '10' });
    return c.json({ items: [{ id: 'found' }] });
  });
  mcpRoutes(app, platform);
  async function rpc(method: string, params: object) {
    const res = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer ' + credential.token,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    expect(res.status).toBe(200);
    return res.text();
  }
  expect(await rpc('tools/list', {})).not.toContain('create_note');
  expect(await rpc('tools/call', { name: 'search', arguments: { q: 'sample' } })).toContain(
    'found',
  );
  expect(
    await rpc('tools/call', {
      name: 'search',
      arguments: { lat: 37.77, lng: -122.4, km: 8, offset: 10 },
    }),
  ).toContain('found');
  expect(
    await rpc('tools/call', {
      name: 'create_note',
      arguments: { title: 'Title', content: 'note' },
    }),
  ).toContain('Tool create_note not found');
  credential = await post('me/tokens', { scope: 'write', zoneId });
  expect(await rpc('tools/list', {})).toContain('create_note');
});
