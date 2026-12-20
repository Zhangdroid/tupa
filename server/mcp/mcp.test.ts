import { it, expect } from 'vite-plus/test';
import { Hono } from 'hono';
import type { CloudApp } from '../api/types';
import { id } from '../core/platform';
import { mcpRoutes } from './routes';

it('gates MCP writes and forwards the original bearer and selected zone', async () => {
  const app: CloudApp = new Hono();
  const zoneId = id();
  let scope = 'read';
  app.use('/mcp', async (c, next) => {
    c.set('principal', {
      user: id(),
      device: id(),
      scope,
      token: 'hashed',
      zone: zoneId,
      zoneId,
      space: id(),
      admin: 0,
      verified: 0,
    });
    await next();
  });
  app.get('/v1/search', (c) => {
    expect(c.req.header('authorization')).toBe('Bearer sample');
    expect(c.req.header('x-zone-id')).toBe(zoneId);
    if (c.req.query('offset'))
      expect(c.req.query()).toMatchObject({ lat: '37.77', lng: '-122.4', km: '8', offset: '10' });
    return c.json({ items: [{ id: 'found' }] });
  });
  mcpRoutes(app);
  async function rpc(method: string, params: object) {
    const res = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer sample',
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
  scope = 'write';
  expect(await rpc('tools/list', {})).toContain('create_note');
});
