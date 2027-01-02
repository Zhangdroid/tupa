import { expect, it, vi } from 'vite-plus/test';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { memoryConfig } from '../memory/engine';
import { createModels } from './service';
import { capabilityTask } from './capabilities';
import { backgroundBudget, budgetInput, BudgetExhausted } from './background-budget';

const zone = '01900000-0000-7000-8000-000000000001';
const endpoint = 'https://models.example.test/tasks';
const photo = { mime: 'image/png', data: 'YQ==' };
const tier = { small: 'fast', large: 'deep', largeFromBytes: 3, onEmpty: true };
const profiles = [
  {
    version: 1 as const,
    id: 'fast',
    model: 'small',
    protocol: 'fixture',
    tasks: ['vision', 'embed'],
  },
  {
    version: 1 as const,
    id: 'deep',
    model: 'large',
    protocol: 'task-http',
    tasks: ['vision'],
    endpoint,
  },
];
function routes() {
  const remote = vi.fn(async () => Response.json({ caption: 'remote caption' }));
  const local = vi.fn(async ({ data }: { data: string }) => {
    if (data === 'Yg==') throw Error('unavailable');
    return { caption: data === 'Yw==' ? ' ' : 'local caption' };
  });
  const models = createModels({
    fetch: remote,
    profiles,
    adapters: [
      {
        version: 1,
        id: 'fixture',
        transport: 'in-process',
        tasks: [
          capabilityTask('vision', local),
          capabilityTask('embed', async () => ({ vector: [1, 2] })),
        ],
      },
    ],
  });
  function configure(
    policy: unknown = {},
    grants: unknown = [{ zone, endpoint, tasks: ['vision'], types: ['tupa.photo'] }],
    routing: unknown = { vision: tier },
  ) {
    return memoryConfig(
      {
        TUPA_MEMORY_MODELS: JSON.stringify(routing),
        TUPA_MEMORY_REMOTE: JSON.stringify(grants),
        TUPA_MEMORY_POLICY: JSON.stringify(policy),
      },
      models,
    );
  }
  return { local, remote, configure };
}

it('selects tiers by decoded bytes or an empty result, never by a failed call', async () => {
  const {
    platform: { db },
  } = await fixture();
  const { local, remote, configure } = routes();
  const config = configure({ budget: { maxMicros: 20, prices: { deep: 10 } } });
  const engine = config.forZone(zone, true, { db, type: 'tupa.photo' });
  expect(await engine.run('vision', photo)).toEqual({ caption: 'local caption' });
  await expect(engine.run('vision', { ...photo, data: 'Yg==' })).rejects.toThrow();
  expect(remote).not.toHaveBeenCalled();
  for (const data of ['Yw==', 'YWJj']) {
    expect(await engine.run('vision', { ...photo, data })).toEqual({ caption: 'remote caption' });
  }
  expect(local).toHaveBeenCalledTimes(3);
  expect(remote).toHaveBeenCalledTimes(2);
  // A third large request would exceed the reservation. Use the permitted local route.
  expect(await engine.run('vision', { ...photo, data: 'YWJj' })).toEqual({
    caption: 'local caption',
  });
  expect(remote).toHaveBeenCalledTimes(2);
  const report = await config.status(db);
  expect(report).toMatchObject({ calls: 6, reservedMicros: 20 });
  expect(report.tasks.find((t) => t.task === 'vision')).toMatchObject({
    largeCalls: 2,
    remoteCalls: 2,
  });
});

it('intersects host restrictions with exact zone, task, type and endpoint approvals', async () => {
  const {
    platform: { db },
  } = await fixture();
  const { remote, configure } = routes();
  const source = { db, type: 'tupa.photo' };
  for (const engine of [
    configure({ privacy: 'local' }).forZone(zone, true, source),
    configure({ privacy: 'no-http' }).forZone(zone, true, source),
    configure({ localOnlyZones: [zone] }).forZone(zone, true, source),
    configure({ localOnlyTypes: ['tupa.photo'] }).forZone(zone, true, source),
    configure().forZone('another', true, source),
    configure().forZone(zone, true, { db, type: 'tupa.video' }),
    configure({}, []).forZone(zone, true, source),
    configure({}, [{ zone, endpoint, tasks: ['ocr'] }]).forZone(zone, true, source),
    configure({}, [{ zone, endpoint: endpoint + '/v2' }]).forZone(zone, true, source),
  ]) {
    expect(await engine.run('vision', { ...photo, data: 'YWJj' })).toEqual({
      caption: 'local caption',
    });
  }
  expect(configure().forZone(zone, false, source).has('vision')).toBe(false);
  await expect(
    configure()
      .forZone(zone, true, { ...source, live: ['SELECT 1 WHERE 0'] })
      .run('vision', { ...photo, data: 'YWJj' }),
  ).rejects.toThrow('stale_source');
  expect(remote).not.toHaveBeenCalled();
  for (const policy of [
    { privacy: 'public' },
    { maxConcurrentJobs: 0 },
    { budget: { maxCalls: -1 } },
    { budget: { maxMicros: 2 } },
    { budget: { tasks: { unknown: { maxCalls: 2 } } } },
  ]) {
    expect(() => configure(policy)).toThrow('invalid_memory_configuration');
  }
  for (const routing of [
    { embed: tier },
    { vision: { small: 'fast', large: 'deep' } },
    { vision: { ...tier, large: 'fast' } },
  ]) {
    expect(() => configure({}, [], routing)).toThrow('invalid_memory_configuration');
  }
});

it('admits concurrent calls atomically across tasks, restarts and the UTC month boundary', async () => {
  const {
    platform: { db },
  } = await fixture();
  const open = () =>
    backgroundBudget(
      budgetInput.parse({
        maxCalls: 4,
        maxMicros: 9,
        prices: { metered: 3 },
        tasks: { vision: { maxCalls: 2 } },
      }),
    );
  const calls = await Promise.allSettled(
    Array.from({ length: 12 }, () => open().reserve(db, 'vision', 'metered', true, false)),
  );
  expect(calls.filter((c) => c.status === 'fulfilled')).toHaveLength(2);
  await open().reserve(db, 'embed', 'metered', true, false);
  await expect(open().reserve(db, 'chat', 'metered', false, false)).rejects.toBeInstanceOf(
    BudgetExhausted,
  );
  await open().reserve(db, 'ocr', 'free', false, false);
  await expect(open().reserve(db, 'ocr', 'free', false, false)).rejects.toBeInstanceOf(
    BudgetExhausted,
  );
  const status = await open().status(db, 'approved');
  expect(status).toMatchObject({ calls: 4, reservedMicros: 9 });
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(status.resetsAt);
    await open().reserve(db, 'embed', 'metered', true, false);
    expect(await open().status(db, 'approved')).toMatchObject({ calls: 1, reservedMicros: 3 });
  } finally {
    vi.useRealTimers();
  }
});

it('keeps text searchable and defers exhausted media jobs without burning retry attempts', async () => {
  const run = vi.fn(async () => ({ caption: 'private caption' }));
  const { platform, client } = await fixture(
    {
      version: 1,
      profiles: [{ ...profiles[0]!, tasks: ['vision'] }],
      models: [
        {
          version: 1,
          id: 'fixture',
          transport: 'in-process',
          tasks: [capabilityTask('vision', run)],
        },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto', TUPA_MEMORY_POLICY: JSON.stringify({ budget: { maxCalls: 1 } }) },
  );
  const bytes = new TextEncoder().encode('pixels').buffer;
  const assetId = await digest(bytes);
  await client.upload(assetId, bytes);
  for (const title of ['orchid', 'jasmine']) await client.create('tupa.photo', { title, assetId });
  expect(await client.processMemory(5)).toEqual({ processed: 1, failed: 0, deferred: 1 });
  expect(await client.memoryStatus()).toMatchObject({
    pending: 1,
    failed: 0,
    indexed: 2,
    deferred: 1,
  });
  const status = await client.backgroundUsage();
  expect(status.calls).toBe(1);
  expect(JSON.stringify(status)).not.toContain('jasmine');
  expect(await platform.db.all('SELECT attempts,lease,due FROM memory_jobs')).toEqual([
    { attempts: 0, lease: null, due: status.resetsAt },
  ]);
  expect((await client.searchMemory({ q: 'jasmine' })).items[0]?.partial).toBe(true);
  await client.processMemory(5);
  expect(run).toHaveBeenCalledOnce();
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(status.resetsAt);
    const { processJobs } = await import('../memory/jobs');
    expect(await processJobs(platform, 5)).toEqual({ processed: 1, failed: 0 });
    expect(run).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('does not dispatch or charge a superseded record while authorization is in flight', async () => {
  const run = vi.fn(async () => ({ caption: 'should not run' }));
  let replace: () => Promise<void>;
  const { platform, client } = await fixture(
    {
      version: 1,
      profiles: [{ ...profiles[0]!, tasks: ['vision'] }],
      models: [
        {
          version: 1,
          id: 'fixture',
          transport: 'in-process',
          tasks: [capabilityTask('vision', run)],
        },
      ],
      policy: {
        authorizeTask: async () => {
          await replace();
          return true;
        },
      },
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const bytes = new TextEncoder().encode('picture').buffer;
  const assetId = await digest(bytes);
  await client.upload(assetId, bytes);
  const record = await client.create('tupa.photo', { title: 'original', assetId });
  replace = async () => {
    await client.delete(record.id);
  };
  await client.processMemory(1);
  expect(run).not.toHaveBeenCalled();
  expect((await client.backgroundUsage()).calls).toBe(0);
  expect(await platform.db.all('SELECT * FROM memory_jobs')).toHaveLength(0);
  expect((await client.searchMemory({ q: 'original' })).items).toEqual([]);
});

it('shares an embedding budget between indexing and queries without sacrificing keyword search', async () => {
  const run = vi.fn(async () => ({ vector: [1, 2] }));
  const { client } = await fixture(
    {
      version: 1,
      profiles: [{ ...profiles[0]!, tasks: ['embed'] }],
      models: [
        {
          version: 1,
          id: 'fixture',
          transport: 'in-process',
          tasks: [capabilityTask('embed', run)],
        },
      ],
    },
    {
      TUPA_MEMORY_MODELS: 'auto',
      TUPA_MEMORY_POLICY: JSON.stringify({ budget: { tasks: { embed: { maxCalls: 1 } } } }),
    },
  );
  await client.create('tupa.note', { title: 'helicopter', content: '' });
  await client.processMemory();
  const result = await client.searchMemory({ q: 'helicopter' });
  expect(result.items[0]?.excerpt).toContain('helicopter');
  expect(result.coverage.vectors).toBe('unavailable');
  expect(run).toHaveBeenCalledOnce();
  expect((await client.backgroundUsage()).calls).toBe(1);
});

it('resumes only unfinished steps under a one-call budget and forgets them after completion', async () => {
  const calls: string[] = [];
  const run = capabilityTask('vision', async (_input, ctx) => {
    calls.push(ctx.model);
    return { caption: ctx.model === 'small' ? '' : 'ferryorchid' };
  });
  const { platform, client } = await fixture(
    {
      version: 1,
      profiles: ['small', 'large'].map((id) => ({
        version: 1,
        id,
        model: id,
        protocol: 'fixture',
        tasks: ['vision'],
      })),
      models: [{ version: 1, id: 'fixture', transport: 'in-process', tasks: [run] }],
    },
    {
      TUPA_MEMORY_MODELS: JSON.stringify({
        vision: { small: 'small', large: 'large', onEmpty: true },
      }),
      TUPA_MEMORY_POLICY: JSON.stringify({ budget: { maxCalls: 1 } }),
    },
  );
  const bytes = new TextEncoder().encode('a ticket').buffer;
  const assetId = await digest(bytes);
  await client.upload(assetId, bytes);
  const record = await client.create('tupa.photo', { title: 'boarding', assetId });
  await client.processMemory();
  const status = await client.backgroundUsage();
  expect(calls).toEqual(['small']);
  expect((await client.indexRecords({ recordId: record.id })).items[0]).toMatchObject({
    issue: 'budget',
    diagnostic: 'retry_wait',
    retryAt: status.resetsAt,
    attempts: 0,
  });
  const { processJobs } = await import('../memory/jobs');
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(status.resetsAt);
    expect(await processJobs(platform, 1)).toEqual({ processed: 1, failed: 0 });
    expect(calls).toEqual(['small', 'large']);
  } finally {
    vi.useRealTimers();
  }
  expect((await client.searchMemory({ q: 'ferryorchid' })).items[0]?.recordId).toBe(record.id);
  expect(await platform.db.all('SELECT * FROM background_steps')).toHaveLength(0);
});

it('drops unfinished inference results on a new revision and on deletion', async () => {
  const { platform, client } = await fixture(
    {
      version: 1,
      profiles: [{ ...profiles[0]!, tasks: ['embed'] }],
      models: [
        {
          version: 1,
          id: 'fixture',
          transport: 'in-process',
          tasks: [capabilityTask('embed', async () => ({ vector: [1, 2] }))],
        },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto', TUPA_MEMORY_POLICY: JSON.stringify({ budget: { maxCalls: 1 } }) },
  );
  const note = await client.create('tupa.note', { title: 'train', content: 'station' });
  const steps = () => platform.db.all('SELECT * FROM background_steps');
  await client.processMemory();
  expect(await steps()).toHaveLength(1);
  await client.update(note.id, { title: 'boat' });
  expect(await steps()).toHaveLength(0);
  await platform.db.run('DELETE FROM background_usage');
  await client.processMemory();
  expect(await steps()).toHaveLength(1);
  await client.delete(note.id);
  expect(await steps()).toHaveLength(0);
});

it('answers from current event facts during a budget wait but checks new mail first', async () => {
  const { client } = await fixture(
    {
      version: 1,
      profiles: [{ ...profiles[0]!, tasks: ['embed'] }],
      models: [
        {
          version: 1,
          id: 'fixture',
          transport: 'in-process',
          tasks: [capabilityTask('embed', async () => ({ vector: [1, 2] }))],
        },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto', TUPA_MEMORY_POLICY: JSON.stringify({ budget: { maxCalls: 0 } }) },
  );
  const question = { q: '我明天考驾照是几点？', day: '2026-12-21' };
  const event = await client.create('tupa.event', {
    title: 'Road test',
    start: '2026-12-21T18:00:00Z',
  });
  await client.processMemory();
  const answer = await client.searchMemory(question);
  expect(answer.coverage.pending).toBe(1);
  expect(answer.answer).toMatchObject({ state: 'match', recordId: event.id });
  await client.create('tupa.email', { subject: 'Cancellation', from: 'office@example.test' });
  expect((await client.searchMemory(question)).answer?.state).toBe('indexing');
});

it('limits concurrent record jobs across manual and scheduled workers and recovers a crashed lease', async () => {
  const { processJobs } = await import('../memory/jobs');
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const run = vi.fn(async () => {
    started.resolve();
    await release.promise;
    return { vector: [1, 2] };
  });
  const { platform, client } = await fixture(
    {
      version: 1,
      profiles: [{ ...profiles[0]!, tasks: ['embed'] }],
      models: [
        {
          version: 1,
          id: 'fixture',
          transport: 'in-process',
          tasks: [capabilityTask('embed', run)],
        },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto', TUPA_MEMORY_POLICY: JSON.stringify({ maxConcurrentJobs: 1 }) },
  );
  await client.create('tupa.note', { title: 'first', content: '' });
  await client.create('tupa.note', { title: 'second', content: '' });
  const scheduled = processJobs(platform, 1);
  try {
    await started.promise;
    expect(await client.processMemory(1)).toEqual({ processed: 0, failed: 0 });
    expect(run).toHaveBeenCalledOnce();
  } finally {
    release.resolve();
    await scheduled;
  }
  await platform.db.run("UPDATE memory_jobs SET lease='abandoned',due=1");
  expect(await client.processMemory(1)).toEqual({ processed: 1, failed: 0 });
  expect(run).toHaveBeenCalledTimes(2);
  expect((await client.memoryStatus()).pending).toBe(0);
});
