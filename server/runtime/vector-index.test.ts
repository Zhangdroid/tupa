import { expect, it } from 'vite-plus/test';
import { fixture } from './test-installation';
import { vectorIndex } from './vector-index';
import type { Statement, Arg } from '../core/platform';

it('retrieves an older match across 10k vectors, reuses warm blocks and invalidates removed parts', async () => {
  const {
    client,
    platform: { db },
  } = await fixture();
  const record = await client.create('tupa.note', { title: 'Old', content: 'Test' });
  const next = await client.create('tupa.note', { title: 'New', content: 'Other' });
  await client.processMemory();
  const zone = record.zoneId;
  const add = (n: number, v: string, model = 'one'): Statement => [
    "INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector) VALUES(?,?,?,'','',?,?)",
    zone,
    n === 0 ? record.id : next.id,
    'v' + n,
    model,
    v,
  ];
  await db.batch(Array.from({ length: 10000 }, (_, i) => add(i, i ? '[0,1]' : '[1,0]')));
  const index = vectorIndex('1');
  const query = { zone, db, model: 'one', vector: [1, 0] };
  const first = await index(query);
  expect(first.truncated).toBe(false);
  expect(first.hits).toHaveLength(1);
  const all = db.all.bind(db);
  let loaded = 0;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (sql.startsWith('SELECT p.part_id AS part,p.vector')) loaded += rows.length;
    return rows;
  };
  expect(await index(query)).toEqual(first);
  expect(loaded).toBe(0);
  await db.batch([add(10001, '[1,0]')]);
  const newer = await index(query);
  expect(loaded).toBe(1);
  expect(newer.hits).toHaveLength(2);
  expect((await index({ ...query, model: 'two' })).hits).toEqual([]);
  expect((await index({ ...query, zone: 'other' })).hits).toEqual([]);
  expect((await index({ ...query, type: 'tupa.place' })).hits).toEqual([]);
  await client.update(record.id, { title: 'Edited' });
  await db.batch([add(10002, '[0,1]')]);
  expect((await index(query)).hits).toEqual(newer.hits.slice(0, 1));
  await client.update(next.id, { title: 'Edited' });
  expect((await index(query)).hits).toEqual([]);
}, 30000);

it('handles an oversized scope without losing coverage, limits top hits and rejects invalid settings', async () => {
  for (const bad of ['0', '-1', 'NaN', '2.3', '1gb'])
    expect(() => vectorIndex(bad)).toThrow('invalid_vector_index_size');
  const {
    client,
    platform: { db },
  } = await fixture();
  const { id, zoneId: zone } = await client.create('tupa.note', { title: 'Long', content: 'Test' });
  await client.processMemory();
  const vector = Array.from({ length: 4096 }, () => 1);
  const large = JSON.stringify(vector);
  await db.batch(
    Array.from({ length: 70 }, (_, n): Statement => [
      "INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector) VALUES(?,?,?,'','','one',?)",
      zone,
      id,
      'v' + n,
      large,
    ]),
  );
  const lookup = vectorIndex('1');
  const result = await lookup({ db, zone, model: 'one', vector });
  expect(result.hits).toHaveLength(60);
  expect(result.truncated).toBe(false);
  expect(result.hits[0]?.similarity).toBeCloseTo(1);
  await expect(lookup({ db, zone, model: 'one', vector: [1, 2] })).rejects.toThrow(
    'invalid_embedding',
  );
});

it('matches the full cosine ranking and stable tie break for dense multi-block queries', async () => {
  const {
    client,
    platform: { db },
  } = await fixture();
  const { id, zoneId: zone } = await client.create('tupa.note', {
    title: 'Synthetic dense vectors',
    content: 'Noise',
  });
  await client.processMemory();
  const measure = process.env.TUPA_VECTOR_BENCHMARK === '1';
  const size = measure ? 30000 : 1024;
  const width = 32;
  const source: number[][] = [];
  let seed = 46872;
  const draw = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed >>> 24;
  };
  for (let i = 0; i < size; i++) {
    source.push(i % 21 === 0 ? Array<number>(width).fill(20) : Array.from({ length: width }, draw));
  }
  const query = Array<number>(width).fill(20);
  function unit(v: number[]) {
    const length = Math.hypot(...v);
    return v.map((n) => Math.fround(n / length));
  }
  const q = unit(query);
  const model = 'dense';
  for (let start = 0; start < size; start += 500)
    await db.batch(
      source
        .slice(start, start + 500)
        .map((v, i): Statement => [
          "INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector) VALUES(?,?,?,'','',?,?)",
          zone,
          id,
          'v' + (start + i),
          model,
          JSON.stringify(v),
        ]),
    );
  const ids = await db.all<{ part: number }>(
    'SELECT part_id AS part FROM memory_parts WHERE zone=? AND model=? ORDER BY part_id',
    zone,
    model,
  );
  const expected = source
    .map((v, i) => ({
      part: ids[i]!.part,
      similarity: unit(v).reduce((sum, x, k) => sum + x * q[k]!, 0),
    }))
    .filter((x) => x.similarity > 0.28)
    .sort((a, b) => b.similarity - a.similarity || b.part - a.part)
    .slice(0, 60);
  const lookup = vectorIndex('12');
  const latencies: number[] = [];
  for (let n = 0; n < (measure ? 26 : 2); n++) {
    const start = performance.now();
    const result = await lookup({ db, model, zone, vector: query });
    if (n) latencies.push(performance.now() - start);
    expect(result.hits).toEqual(expected);
  }
  if (measure) {
    latencies.sort((a, b) => a - b);
    console.log(
      'Dense 30k warm queries ms',
      JSON.stringify({ p50: latencies[12], p95: latencies[23] }),
    );
  }
}, 60000);
