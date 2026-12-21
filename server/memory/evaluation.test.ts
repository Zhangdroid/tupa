import { afterEach, expect, it, vi } from 'vite-plus/test';
import type { Mutation, Payload } from '@tupa/schemas';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { processJobs } from './jobs';

afterEach(() => vi.useRealTimers());

// Stable IDs and a repeatable mix of near misses keep labels independent of ranking.
const uuid = (n: number) => '01900000-0000-7000-8000-' + n.toString(16).padStart(12, '0');
const size = Number(process.env.TUPA_BENCH_SIZE ?? 40);
const measure = process.env.TUPA_BENCH_SIZE !== undefined;
const tomorrow = '2026-12-21';
const timeZone = 'America/Los_Angeles';
const from = 'desk@example.test';
const city = '旧金山相关照片与邮件';

it(
  'scores bilingual evidence and dated decisions on a seeded, model-free library',
  async () => {
    expect(Number.isSafeInteger(size) && size >= 40).toBe(true);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T04:00:00Z') });
    const { client, platform } = await fixture();
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    const assetId = await digest(bytes);
    await client.upload(assetId, bytes);
    const location = { lat: 37.7749, lng: -122.4194 };
    const revisions = new Map<string, string>();
    let count = 0;
    let batch: Mutation[] = [];
    function add(type: string, patch: Payload) {
      const id = uuid(++count);
      const op = uuid(count + size);
      if (type !== 'note') revisions.set(id, op);
      batch.push({ id, op, type: 'tupa.' + type, patch });
      return id;
    }
    const booking = { from, subject: 'DMV appointment', confirmationId: 'R12345' };
    const previous = add('email', {
      ...booking,
      sentAt: '2026-12-02T12:00:00Z',
      body: 'Road test on December 21, 2026 at 9:00 AM',
    });
    const revised = add('email', {
      ...booking,
      sentAt: '2026-12-19T12:00:00Z',
      body: 'Behind-the-wheel test rescheduled to December 21, 2026 at 2:15 PM',
    });
    const hotel = add('email', {
      from,
      subject: 'Reservation',
      body: 'Check in at our San Francisco hotel.',
    });
    const photo = add('photo', { assetId, location });
    const caption = add('photo', { assetId, caption: '金门大桥' });
    const chinese = add('email', { from, subject: '三藩市游记' });
    add('photo', { assetId, location: { lat: 37.62, lng: -122.38 } });
    add('email', { from, subject: 'SF short fiction' });
    add('event', { title: 'DMV appointment', start: '2026-12-21T20:00:00Z' });
    add('event', { title: 'Road test', start: '2026-12-21T07:59:00Z' });
    const distractors = [
      'Golden retriever adoption',
      'San Diego conference',
      'Bridge maintenance',
      'Test report',
      'Garden work',
      'Music festival',
      'Weekly summary',
      'Gate access',
    ];
    let seed = 42;
    const flush = async () => {
      await client.push(batch);
      batch = [];
    };
    const started = performance.now();
    while (count < size) {
      if (batch.length === 10) await flush();
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      add('note', { title: distractors[seed >>> 29]!, content: 'Archive entry ' + count });
    }
    await flush();
    const pages = async () => {
      const [row] = await platform.db.all<{ bytes: number }>(
        'SELECT page_size*page_count AS bytes FROM pragma_page_size,pragma_page_count',
      );
      return row!.bytes;
    };
    const before = await pages();
    const indexing = performance.now();
    const jobs = await processJobs(platform, size);
    const indexed = performance.now();
    expect(jobs).toEqual({ processed: size, failed: 0 });
    const growth = (await pages()) - before;
    expect(await client.memoryStatus()).toMatchObject({ pending: 0, failed: 0, indexed: size });

    // GPS is relevant ground truth even though lexical retrieval cannot geocode it.
    const expected = new Map([
      [hotel, 'San Francisco'],
      [photo, 'coordinates'],
      [caption, '金门大桥'],
      [chinese, '三藩市'],
    ]);
    const questions = [
      { q: city, dated: false },
      { q: 'San Francisco', dated: false },
      { q: '明天驾照考试几点', dated: true },
      { q: 'What time is my road test tomorrow?', dated: true },
    ];
    const scores = [];
    for (const { q, dated } of questions) {
      const result = await client.searchMemory({ q });
      if (dated) {
        expect(result.day).toBe(tomorrow);
        expect(result.timeZone).toBe(timeZone);
        expect(result.answer).toMatchObject({
          state: 'match',
          recordId: revised,
          revision: revisions.get(revised),
          localTime: '14:15',
          start: '2026-12-21T22:15:00.000Z',
        });
        const citation = result.items.find((i) => i.recordId === revised);
        expect(citation?.event?.evidence).toContain('2:15 PM');
        expect(citation?.anchor).toMatch(/^payload\.body:/);
        expect(citation?.excerpt).toContain('2:15 PM');
        expect(citation?.zoneId).toBe(client.credentials.zoneId);
        expect(citation?.revision).toBe(revisions.get(revised));
        expect(result.items.some((i) => i.recordId === previous)).toBe(false);
        continue;
      }
      const relevant = result.items.filter((i) => expected.has(i.recordId));
      const supported = relevant.filter(
        (i) =>
          i.excerpt.includes(expected.get(i.recordId)!) &&
          i.zoneId === client.credentials.zoneId &&
          i.revision === revisions.get(i.recordId),
      );
      scores.push({
        query: q,
        recallAt10: relevant.length / expected.size,
        returnedPrecisionAt10: relevant.length / Math.max(result.items.length, 1),
        supported: supported.length,
        returned: result.items.length,
      });
    }
    const nearby = await client.search({
      type: 'tupa.photo',
      lat: String(location.lat),
      lng: String(location.lng),
      km: '1',
    });
    expect(nearby.items.map((i) => i.id)).toEqual([photo]);
    if (measure) {
      const ms = [];
      for (let repeat = 0; repeat < 20; repeat++)
        for (const { q } of questions) {
          const start = performance.now();
          await client.searchMemory({ q });
          ms.push(performance.now() - start);
        }
      ms.sort((a, b) => a - b);
      // Probe unseen wording separately from the timed corpus. Keep misses visible
      // without adding the probe to the production vocabulary.
      const alternative = await client.create('tupa.event', {
        title: 'Practical motoring assessment',
        start: '2026-12-21T19:30:00Z',
      });
      await client.processMemory();
      const competing = await client.searchMemory({ q: '明天驾照考试几点' });
      console.log(
        JSON.stringify({
          size,
          seed: 42,
          datedMatches: questions.length - scores.length,
          scores,
          holdout: {
            retrieved: competing.items.some((item) => item.recordId === alternative.id),
            expected: 'ambiguous',
            actual: competing.answer?.state,
          },
          writeMs: Math.round(indexing - started),
          indexMs: Math.round(indexed - indexing),
          indexedPerSecond: Math.round((size * 1000) / (indexed - indexing)),
          databaseGrowthBytes: growth,
          p95Ms: Number(ms[Math.ceil(ms.length * 0.95) - 1]!.toFixed(2)),
        }),
      );
    }
    expect(scores).toHaveLength(2);
    for (const score of scores) {
      expect(score.recallAt10).toBeGreaterThanOrEqual(0.75);
      expect(score.returnedPrecisionAt10).toBe(1);
      expect(score.supported).toBe(score.returned);
    }
  },
  measure ? 600000 : 30000,
);

it('finds all four labeled city records with an explicit synthetic local boundary', async () => {
  // A synthetic test polygon for these points only. It is not a city survey
  // and must never be used as runtime geographic data.
  const { client, platform } = await fixture(
    { version: 1 },
    {
      TUPA_MEMORY_REGIONS: JSON.stringify([
        {
          id: 'synthetic-city',
          version: 'fixture-1',
          aliases: ['San Francisco', '旧金山', '三藩市'],
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [-122.48, 37.76],
                [-122.38, 37.74],
                [-122.4, 37.82],
                [-122.48, 37.76],
              ],
            ],
          },
        },
      ]),
    },
  );
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const assetId = await digest(bytes);
  await client.upload(assetId, bytes);
  const gps = await client.create('tupa.photo', {
    assetId,
    location: { lat: 37.7749, lng: -122.4194 },
  });
  const hotel = await client.create('tupa.email', {
    from,
    subject: 'Reservation',
    body: 'Check in at our San Francisco hotel.',
  });
  const mail = await client.create('tupa.email', { from, subject: '三藩市游记' });
  const caption = await client.create('tupa.photo', { assetId, caption: '金门大桥' });
  await client.create('tupa.photo', { assetId, location: { lat: 37.62, lng: -122.38 } });
  await client.create('tupa.email', { from, subject: 'SF short fiction' });
  await processJobs(platform, 10);
  for (const q of [city, 'San Francisco']) {
    const { items } = await client.searchMemory({ q });
    expect(items.map((i) => i.recordId).sort()).toEqual(
      [gps.id, hotel.id, mail.id, caption.id].sort(),
    );
    expect(items.find((i) => i.recordId === gps.id)).toMatchObject({
      methods: ['location'],
      anchor: 'payload.location',
    });
  }
});
