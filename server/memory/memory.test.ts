import { afterEach, expect, it, vi } from 'vite-plus/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TupaClient } from '@tupa/sdk';
import { localFiles, sqliteDatabase } from '../storage/local';
import { createApp } from '../api/app';
import { services, type Extensions } from '../core/extensions';
import { digest } from '../core/platform';
import { capabilityTask } from '../ai/capabilities';
import { dayBounds, dayFor } from './events';
import { processJobs } from './jobs';
import type { MemoryEnv } from './engine';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});
async function fixture(extension: Extensions = { version: 1 }, env: MemoryEnv = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tupa-memory-'));
  const store = services(
    { TUPA_TIME_ZONE: 'America/Los_Angeles', ...env },
    {
      metadata: () =>
        sqliteDatabase(root, fileURLToPath(new URL('../storage/migrations', import.meta.url))),
      objects: () => localFiles(root),
    },
    extension,
  );
  cleanups.push(() => {
    store.close();
    rmSync(root, { force: true, recursive: true });
  });
  const platform = {
    ...store,
    registration: 'open' as const,
    passwordIterations: 100000,
    pepper: 'fixture',
  };
  const app = createApp(platform);
  const client = new TupaClient('https://example.test', undefined, async (url, init) =>
    app.request(url instanceof URL ? url.href : url, init),
  );
  await client.register('owner@example.test', 'only a disposable fixture');
  const post = async (path: string, body: unknown, token = client.credentials.accessToken) => {
    const result = await app.request('/v1/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    expect(result.status).toBeLessThan(300);
    return result.json() as Promise<{ token: string; items: { id: string }[] }>;
  };
  return { platform, client, post, app };
}
const question = { q: '我明天考驾照是几点？', day: '2026-12-21' };
it('indexes an English email by appointment time, follows updates and respects cancellations', async () => {
  const { client, post } = await fixture();
  const mail = (n: number, subject: string, body: string) =>
    post('import', {
      format: 'eml',
      content: [
        'From: DMV <automated@example.test>',
        'Subject: ' + subject,
        'Message-ID: <' + n + '@example.test>',
        'Date: Fri, 18 Dec 2026 0' + n + ':00:00 -0800',
        'Content-Type: text/plain; charset=utf-8',
        '',
        'Confirmation ID: AB1234',
        body,
      ].join('\r\n'),
    });
  const original = await mail(1, 'DMV appointment', 'December 21, 2026 at 10:30 AM');
  expect((await client.searchMemory(question)).answer?.state).toBe('indexing');
  expect(await client.processMemory()).toEqual({ processed: 1, failed: 0 });
  const first = await client.searchMemory(question);
  expect(first.items[0]?.event).toMatchObject({
    start: '2026-12-21T18:30:00.000Z',
    drivingTest: false,
  });
  expect(first.answer?.state).toBe('unverified');
  const revised = await mail(
    2,
    'DMV appointment rescheduled',
    'Behind-the-wheel drive test on December 21, 2026 at 2:15 PM',
  );
  await client.processMemory();
  const second = await client.searchMemory(question);
  expect(second.answer).toMatchObject({
    state: 'match',
    localTime: '14:15',
    recordId: revised.items[0]!.id,
  });
  expect(second.items.map((x) => x.recordId)).not.toContain(original.items[0]!.id);
  await mail(3, 'DMV appointment cancelled', 'Your appointment has been cancelled.');
  await client.processMemory();
  const last = await client.searchMemory(question);
  expect(last.items[0]?.event?.status).toBe('cancelled');
  expect(last.answer?.state).toBe('no_confirmed_match');
}, 30000);
it('distinguishes event dates, multiple appointments and timezone boundaries', async () => {
  const { client, post } = await fixture();
  expect(dayFor('明天', 'America/Los_Angeles', Date.parse('2026-12-21T04:00Z'))).toBe('2026-12-21');
  const [a, b] = dayBounds('2026-03-08', 'America/Los_Angeles');
  expect(b - a).toBe(23 * 3600000);
  await post('import', {
    format: 'ics',
    content:
      'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:exam\nSUMMARY:Road test\nDTSTART:20261221T180000Z\nEND:VEVENT\nEND:VCALENDAR',
  });
  await client.processMemory();
  expect((await client.searchMemory(question)).answer?.localTime).toBe('10:00');
  await client.create('tupa.event', { title: 'Drive test', start: '2026-12-21T10:30:00-08:00' });
  await client.processMemory();
  expect((await client.searchMemory(question)).answer?.state).toBe('ambiguous');
}, 30000);
it('invalidates stale jobs, preserves scope, backfills and clears tombstones', async () => {
  const { client, platform } = await fixture();
  const note = await client.create('tupa.note', { title: 'Weekend', content: 'San Francisco' });
  await client.processMemory();
  expect((await client.searchMemory({ q: '旧金山' })).items[0]?.recordId).toBe(note.id);
  const other = await client.createZone('Other');
  client.credentials.zoneId = other.id;
  expect((await client.searchMemory({ q: '旧金山' })).items).toEqual([]);
  expect((await client.searchMemory({ q: '旧金山', scope: 'all' })).items).toHaveLength(1);
  delete client.credentials.zoneId;
  await client.update(note.id, { content: 'Paris' });
  expect((await client.searchMemory({ q: '旧金山' })).items).toEqual([]);
  await Promise.all([processJobs(platform, 1), processJobs(platform, 1)]);
  expect((await client.searchMemory({ q: 'Paris' })).items).toHaveLength(1);
  await client.reindexMemory();
  expect((await client.memoryStatus()).pending).toBe(1);
  await client.delete(note.id);
  expect(await client.memoryStatus()).toEqual({ pending: 0, failed: 0, indexed: 0 });
  expect((await client.searchMemory({ q: 'Paris' })).items).toEqual([]);
}, 30000);
it('binds independent tasks and returns semantic, frame and transcript citations', async () => {
  const { client } = await fixture(
    {
      version: 1,
      media: {
        async metadata() {
          return { latitude: 37.8, longitude: -122.4 };
        },
        async frames() {
          return [{ seconds: 20, data: 'YQ==' }];
        },
        async audio() {
          return 'YQ==';
        },
      },
      models: [
        {
          id: 'fixture',
          transport: 'in-process',
          version: 1,
          tasks: [
            capabilityTask('vision', async () => ({ ocr: 'Golden Gate Bridge', tags: ['ocean'] })),
            capabilityTask('transcribe', async () => ({
              text: 'Greetings',
              segments: [{ seconds: 12, text: 'whales' }],
            })),
            capabilityTask('embed', async ({ text }) => ({
              vector: /ocean|seaside/.test(text) ? [1, 0] : [0, 1],
            })),
            capabilityTask('speak', async () => ({ data: 'YQ==', mime: 'audio/wav' })),
          ],
        },
      ],
      profiles: [
        {
          version: 1,
          id: 'sight',
          protocol: 'fixture',
          model: 'one',
          tasks: ['vision', 'transcribe', 'speak'],
        },
        { version: 1, id: 'language', protocol: 'fixture', model: 'two', tasks: ['embed'] },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const raw = new Uint8Array([1, 2, 3]).buffer,
    hash = await digest(raw);
  await client.upload(hash, raw);
  await client.create('tupa.video', { assetId: hash });
  await client.create('tupa.photo', { assetId: hash });
  expect(await client.processMemory()).toEqual({ processed: 2, failed: 0 });
  expect((await client.searchMemory({ q: '旧金山', type: 'tupa.video' })).items[0]?.anchor).toBe(
    'frame:20:visualText',
  );
  expect((await client.searchMemory({ q: 'whales' })).items[0]?.anchor).toMatch(/^audio:12/);
  const hit = await client.searchMemory({ q: 'seaside', type: 'tupa.photo' });
  expect(hit.items[0]).toMatchObject({ methods: ['semantic'], anchor: 'image:tags' });
  expect(
    (await client.invoke({ version: 1, model: 'sight', task: 'speak', input: { text: 'Hi' } }))
      .output,
  ).toMatchObject({ mime: 'audio/wav' });
}, 30000);
it('never sends data to an unapproved remote model and retries failed local work', async () => {
  const run = vi.fn(async () => {
    throw Error('private failure');
  });
  const { client } = await fixture(
    {
      version: 1,
      models: [
        {
          version: 1,
          id: 'failed',
          transport: 'in-process',
          tasks: [capabilityTask('embed', run)],
        },
      ],
      profiles: [
        {
          id: 'remote',
          model: 'private',
          endpoint: 'https://example.invalid',
          version: 1,
          protocol: 'embeddings',
          tasks: ['embed'],
        },
        { id: 'local', version: 1, model: 'broken', protocol: 'failed', tasks: ['embed'] },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  await client.create('tupa.note', { title: 'Pasta', content: 'Recipe' });
  expect(await client.processMemory(1)).toEqual({ processed: 0, failed: 1 });
  expect(run).toHaveBeenCalledOnce();
  const hit = await client.searchMemory({ q: 'pasta' });
  expect(hit.items[0]?.partial).toBe(true);
  expect(hit.coverage.vectors).toBe('unavailable');
  expect(JSON.stringify(hit)).not.toContain('private failure');
}, 30000);

it('blocks cross-zone requests with a scoped read token, including through MCP', async () => {
  const { client, post, app } = await fixture();
  const room = await client.createZone('Vacation');
  const { token } = await post('me/tokens', { label: 'trip', scope: 'read', zoneId: room.id });
  const headers = {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  const search = (scope: string) =>
    app.request('/v1/memory/search', {
      method: 'POST',
      headers,
      body: JSON.stringify({ q: 'sample', scope }),
    });
  expect((await search('zone')).status).toBe(200);
  expect((await search('all')).status).toBe(403);
  const response = await app.request('/mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'search_memory', arguments: { q: 'sample', scope: 'all' } },
    }),
  });
  expect(await response.text()).toContain('zone_forbidden');
}, 30000);

it('discards inference that finishes after an edit', async () => {
  const started = Promise.withResolvers<void>(),
    finish = Promise.withResolvers<void>();
  const { client, platform } = await fixture(
    {
      version: 1,
      models: [
        {
          version: 1,
          id: 'slow',
          transport: 'in-process',
          tasks: [
            capabilityTask('embed', async () => {
              started.resolve();
              await finish.promise;
              return { vector: [1, 0] };
            }),
          ],
        },
      ],
      profiles: [{ version: 1, id: 'slow', model: 'slow', protocol: 'slow', tasks: ['embed'] }],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const note = await client.create('tupa.note', { title: 'draft', content: 'before' });
  const running = processJobs(platform, 1);
  await started.promise;
  await client.update(note.id, { content: 'after' });
  finish.resolve();
  await running;
  expect(await client.memoryStatus()).toMatchObject({ pending: 1, indexed: 0 });
  await client.processMemory(1);
  expect(await platform.db.all("SELECT 1 FROM memory_parts WHERE excerpt='before'")).toEqual([]);
}, 30000);

it('lets an independent app reuse a mail booking without copying its body', async () => {
  const { app, client, post } = await fixture();
  const message = await post('import', {
    format: 'eml',
    content: [
      'From: Travel desk <desk@example.test>',
      'Subject: Hotel booking',
      'Message-ID: <stay@example.test>',
      '',
      'Reservation in San Francisco on December 21, 2026 at 3:00 PM',
    ].join('\r\n'),
  });
  await client.processMemory();
  const tripApp = new TupaClient('https://example.test', undefined, async (url, init) =>
    app.request(url instanceof URL ? url.href : url, init),
  );
  await tripApp.login('owner@example.test', 'only a disposable fixture');
  const evidence = await tripApp.searchMemory({ q: 'hotel', day: '2026-12-21' });
  expect(evidence.answer).toMatchObject({ recordId: message.items[0]!.id, localTime: '15:00' });
  const trip = await tripApp.create('tupa.trip', { title: 'Winter trip' });
  await tripApp.create('tupa.relation', {
    from: trip.id,
    to: message.items[0]!.id,
    kind: 'lodging',
    origin: 'manual',
  });
  const linked = await client.related(trip.id);
  expect(linked.items[0]?.record.id).toBe(message.items[0]!.id);
  expect(trip.payload).not.toHaveProperty('body');
}, 30000);
