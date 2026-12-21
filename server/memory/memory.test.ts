import { expect, it, vi } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { fixture } from '../runtime/test-installation';
import { digest, type Statement } from '../core/platform';
import { capabilityTask } from '../ai/capabilities';
import { dayBounds, dayFor } from './events';
import { processJobs } from './jobs';
import { sqliteVectors } from './search';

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

it('separates exhausted retries from pending work and avoids confirming through missing events', async () => {
  const { client, platform } = await fixture();
  const event = await client.create('tupa.event', {
    title: 'Road test',
    start: '2026-12-21T18:00:00Z',
  });
  await client.processMemory();
  const exhaust = async (id: string) => {
    await platform.db.run('UPDATE memory_jobs SET attempts=4 WHERE id=?', id);
    return client.searchMemory(question);
  };
  const note = await client.create('tupa.note', { title: 'Shopping', content: 'Milk' });
  const hit = await exhaust(note.id);
  expect(hit.coverage).toMatchObject({ pending: 0, failed: 1 });
  expect(hit.answer).toMatchObject({ state: 'match', recordId: event.id });
  const mail = await client.create('tupa.email', {
    subject: 'Cancellation',
    from: 'office@example.test',
  });
  const incomplete = await exhaust(mail.id);
  expect(incomplete.coverage).toMatchObject({ pending: 0, failed: 2 });
  expect(incomplete.answer).toEqual({ state: 'unverified' });
  await client.delete(mail.id);
  expect((await client.searchMemory(question)).answer?.state).toBe('match');
});

it('keeps multiword aliases intact and only expands complete Latin words', async () => {
  const { client } = await fixture(
    { version: 1 },
    { TUPA_MEMORY_TERMS: JSON.stringify([['lunar voyage', '月球之旅']]) },
  );
  for (const title of [
    'Lunar voyage',
    'Another voyage',
    'Lunar phase',
    '月球之旅',
    'A hotelier',
    'A hotel',
  ]) {
    await client.create('tupa.note', { title, content: 'Diary' });
  }
  await client.processMemory(10);
  const titles = async (q: string) =>
    (await client.searchMemory({ q })).items.map((i) => i.title).sort();
  expect(await titles('月球之旅')).toEqual(['Lunar voyage', '月球之旅']);
  expect(await titles('lunar voyage')).toEqual(['Lunar voyage', '月球之旅']);
  expect(await titles('hotelier')).toEqual(['A hotelier']);
});

it('revokes previously successful reads through HTTP, MCP and guest search with the index intact', async () => {
  const { client, app, post, transport } = await fixture();
  const privateNote = await client.create('tupa.note', {
    title: 'PrivateMarker',
    content: 'orchid',
  });
  await client.processMemory();
  const room = await client.createZone('Album');
  client.credentials.zoneId = room.id;
  const shared = await client.create('tupa.note', { title: 'SharedMarker', content: 'orchid' });
  await client.processMemory();
  const { token, id } = await post('me/tokens', { scope: 'read', zoneId: room.id });
  const call = async (mcp: boolean) => {
    const args = { q: 'orchid' };
    const response = await app.request(mcp ? '/mcp' : '/v1/memory/search', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(
        mcp
          ? {
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name: 'search_memory', arguments: args },
            }
          : args,
      ),
    });
    return { status: response.status, text: await response.text() };
  };
  for (const mcp of [false, true]) {
    const result = await call(mcp);
    expect(result.status).toBe(200);
    expect(result.text).toContain(shared.id);
    expect(result.text).not.toContain(privateNote.id);
    expect(result.text).not.toContain('PrivateMarker');
  }
  const invite = await client.share(room.id, 'Guest');
  const { remote, code, contact } = await TupaClient.accept(invite.link, 'Guest', transport);
  await client.approve(contact, code!);
  const guest = remote.inZone(room.id);
  expect((await guest.search({ q: 'orchid' })).items.map((i) => i.id)).toEqual([shared.id]);
  await expect(guest.searchMemory({ q: 'orchid' })).rejects.toMatchObject({ status: 403 });
  await client.revoke(contact, room.id);
  await expect(guest.search({ q: 'orchid' })).rejects.toMatchObject({ status: 403 });
  await expect(guest.pull()).rejects.toMatchObject({ status: 403 });
  const revoke = await app.request('/v1/me/tokens/' + id, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + client.credentials.accessToken },
  });
  expect(revoke.status).toBe(204);
  for (const mcp of [false, true]) {
    const result = await call(mcp);
    expect(result.status).toBe(401);
    expect(JSON.parse(result.text)).toEqual({ error: 'invalid_token' });
  }
  expect((await client.searchMemory({ q: 'orchid' })).items.map((i) => i.recordId)).toEqual([
    shared.id,
  ]);
});

it('reports vector truncation only when another eligible vector exists', async () => {
  const { client, platform } = await fixture();
  const { db } = platform;
  const record = await client.create('tupa.note', { title: 'Window', content: 'Size' });
  await client.processMemory();
  const part = (n: number): Statement => [
    "INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector) VALUES(?,?,?,'','','test',?)",
    record.zoneId,
    record.id,
    'v' + n,
    n === 0 ? '[1,0]' : '[0,1]',
  ];
  const lookup = () => sqliteVectors({ db, zone: record.zoneId, model: 'test', vector: [1, 0] });
  await db.batch(Array.from({ length: 2048 }, (_, i) => part(i)));
  const full = await lookup();
  expect(full.hits).toHaveLength(1);
  expect(full.truncated).toBe(false);
  await db.batch([part(2048)]);
  expect(await lookup()).toEqual({ hits: [], truncated: true });
});

it('rechecks a read token revoked during a slow vector lookup', async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const { client, post, app, transport } = await fixture(
    {
      version: 1,
      models: [
        {
          version: 1,
          id: 'mock',
          transport: 'in-process',
          tasks: [capabilityTask('embed', async () => ({ vector: [1, 0] }))],
        },
      ],
      profiles: [{ version: 1, id: 'local', model: 'fixture', protocol: 'mock', tasks: ['embed'] }],
      async vectorLookup() {
        started.resolve();
        await finish.promise;
        return { hits: [], truncated: false };
      },
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const note = await client.create('tupa.note', { title: 'Secret', content: 'orchid' });
  await client.processMemory();
  const { token, id } = await post('me/tokens', { scope: 'read', zoneId: note.zoneId });
  const reader = new TupaClient('https://example.test', { accessToken: token }, transport);
  const response = reader.searchMemory({ q: 'orchid' });
  await started.promise;
  try {
    const revoke = await app.request('/v1/me/tokens/' + id, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + client.credentials.accessToken },
    });
    expect(revoke.status).toBe(204);
  } finally {
    finish.resolve();
  }
  await expect(response).rejects.toMatchObject({ status: 401 });
});

it('includes the cited revision even when a cancellation outranks the active booking', async () => {
  const { client } = await fixture();
  await client.create('tupa.event', {
    title: 'Road test',
    status: 'cancelled',
    start: '2026-12-21T18:00:00Z',
  });
  const active = await client.create('tupa.event', {
    title: 'Behind the wheel test at the licensing office',
    start: '2026-12-21T19:00:00Z',
  });
  await client.processMemory();
  const result = await client.searchMemory({ ...question, limit: 1 });
  expect(result.answer).toMatchObject({ state: 'match', recordId: active.id });
  expect(result.items.map((row) => row.recordId)).toEqual([active.id]);
  expect(result.answer).toMatchObject({ revision: result.items[0]!.revision });
});

it('reuses one in-process embedding only across explicitly selected owned zones', async () => {
  let calls = 0;
  const { client } = await fixture(
    {
      version: 1,
      models: [
        {
          version: 1,
          id: 'nearby',
          transport: 'in-process',
          tasks: [
            capabilityTask('embed', async () => {
              calls++;
              return { vector: [1, 0] };
            }),
          ],
        },
      ],
      profiles: [
        { version: 1, id: 'local', model: 'fixture', protocol: 'nearby', tasks: ['embed'] },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const ids: string[] = [];
  for (const name of ['First', 'Second', 'Third']) {
    const { id } = await client.createZone(name);
    client.credentials.zoneId = id;
    await client.create('tupa.note', { title: name, content: 'A different phrase' });
    await client.processMemory();
    ids.push(id);
  }
  const before = calls;
  const result = await client.searchMemory({
    q: 'unrelatedquery',
    scope: 'selected',
    zoneIds: ids.slice(0, 2),
  });
  expect(result.coverage.vectors).toBe('ready');
  expect(result.items.map((item) => item.zoneId).sort()).toEqual(ids.slice(0, 2).sort());
  expect(calls - before).toBe(1);
});

it('never forwards selected-zone query text to an HTTP embedding profile, including loopback', async () => {
  const run = vi.fn(async () => ({ vector: [1, 0] }));
  const { client } = await fixture(
    {
      version: 1,
      models: [
        { version: 1, id: 'localhttp', transport: 'http', tasks: [capabilityTask('embed', run)] },
      ],
      profiles: [
        {
          version: 1,
          id: 'local',
          model: 'model',
          endpoint: 'http://127.0.0.1:11337',
          protocol: 'localhttp',
          tasks: ['embed'],
        },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const zoneIds = [(await client.account()).zoneId, (await client.createZone('Other')).id];
  const result = await client.searchMemory({ scope: 'selected', zoneIds, q: 'private query' });
  expect(result.coverage.vectors).toBe('disabled');
  expect(run).not.toHaveBeenCalled();
});
