import { expect, it } from 'vite-plus/test';
import { sqliteVectors } from '../memory/search';
import { fixture } from './test-installation';
import { vectorIndex } from './vector-index';
import type { Statement } from '../core/platform';

const width = 64;
const seed = 851807;
const rank = 10;
// Twenty topics with independent noise. Queries use separate samples rather
// than exact copies of the indexed vectors. Every topic spans the corpus.
function corpus() {
  let state = seed;
  function draw() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 24) - 128;
  }
  const topics = Array.from({ length: 20 }, () => Array.from({ length: width }, draw));
  return (topic: number) => topics[topic % topics.length]!.map((value) => value + draw());
}

// Independent double-precision brute force. Never read the optimized index.
function exact(values: Int16Array, ids: number[], query: number[]) {
  const hits: { part: number; score: number }[] = [];
  const queryLength = Math.hypot(...query);
  for (let i = 0; i < ids.length; i++) {
    let norm = 0,
      dot = 0;
    for (let d = 0; d < width; d++) {
      const value = values[i * width + d]!;
      norm += value * value;
      dot += value * query[d]!;
    }
    const score = dot / (Math.sqrt(norm) * queryLength);
    if (score > 0.28) hits.push({ part: ids[i]!, score });
  }
  return new Set(
    hits
      .sort((a, b) => b.score - a.score || b.part - a.part)
      .slice(0, rank)
      .map((x) => x.part),
  );
}

it('measures vector recall across deterministic topic queries against exhaustive cosine', async () => {
  const large = process.env.TUPA_VECTOR_RECALL_BENCHMARK === '1';
  const size = large ? 100000 : 4096;
  const samples = large ? 20 : 5;
  const {
    client,
    platform: { db },
  } = await fixture();
  const { id, zoneId: zone } = await client.create('tupa.note', {
    title: 'Synthetic',
    content: 'Test',
  });
  await client.processMemory();
  const model = 'test-topics';
  const make = corpus();
  const queries = Array.from({ length: samples }, (_, topic) => make(topic));
  const values = new Int16Array(size * width);
  for (let start = 0; start < size; start += 500) {
    const batch: Statement[] = [];
    for (let i = start; i < Math.min(start + 500, size); i++) {
      const vector = make(i);
      values.set(vector, i * width);
      batch.push([
        "INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector) VALUES(?,?,?,'','',?,?)",
        zone,
        id,
        'v' + i,
        model,
        JSON.stringify(vector),
      ]);
    }
    await db.batch(batch);
  }
  const ids = (
    await db.all<{ part: number }>(
      'SELECT part_id AS part FROM memory_parts WHERE zone=? AND model=? ORDER BY part_id',
      zone,
      model,
    )
  ).map((row) => row.part);
  const lookup = vectorIndex('32');
  const warm = performance.now();
  await lookup({ db, zone, model, vector: queries[0]! });
  const buildMs = performance.now() - warm;
  const times: number[] = [];
  let bounded = 0,
    indexed = 0;
  for (const vector of queries) {
    const target = exact(values, ids, vector);
    expect(target.size).toBe(rank);
    const recent = await sqliteVectors({ db, zone, model, vector });
    expect(recent.truncated).toBe(true);
    bounded += recent.hits
      .sort((a, b) => b.similarity - a.similarity || b.part - a.part)
      .slice(0, rank)
      .filter((row) => target.has(row.part)).length;
    const start = performance.now();
    const result = await lookup({ db, zone, model, vector });
    times.push(performance.now() - start);
    expect(result.truncated).toBe(false);
    indexed += result.hits.slice(0, rank).filter((row) => target.has(row.part)).length;
  }
  expect(indexed / (samples * rank)).toBeGreaterThanOrEqual(0.99);
  expect(indexed).toBeGreaterThan(bounded);
  times.sort((a, b) => a - b);
  if (large)
    console.log(
      'Vector recall',
      JSON.stringify({
        seed,
        size,
        width,
        samples,
        rank,
        bounded: bounded / (samples * rank),
        indexed: indexed / (samples * rank),
        buildMs,
        p50: times[9],
        p95: times[18],
      }),
    );
}, 120000);
