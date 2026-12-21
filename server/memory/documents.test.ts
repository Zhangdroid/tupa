import { expect, test } from 'vite-plus/test';
import { mkdtempSync, mkdirSync, copyFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TupaClient } from '@tupa/sdk';
import { createApp } from '../api/app';
import { services } from '../core/extensions';
import { localFiles, sqliteDatabase } from '../storage/local';
import { recordParts } from './terms';
import { processJobs } from './jobs';

test('window boundaries preserve Unicode and all legacy field numbers', () => {
  const text = 'z'.repeat(1199) + '🌎' + 'z'.repeat(198) + '🌱' + ' together';
  const { parts } = recordParts({ content: text, title: 'last' });
  expect(parts.map((part) => part.anchor)).toEqual([
    'payload.content:0',
    'payload.content:0:tail',
    'payload.content:1',
    'payload.title:2',
  ]);
  expect(parts.every((part) => part.excerpt.isWellFormed())).toBe(true);
  expect(parts[1]!.excerpt).toContain('🌎');
  expect(parts[1]!.excerpt).toContain('🌱');
  expect(recordParts({ tags: Array.from({ length: 100 }, () => 'extra') }).truncated).toBe(true);
});

test('an interrupted migration preserves prior evidence and resumes on restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-upgrade-index-'));
  const legacy = join(root, 'legacy');
  const full = fileURLToPath(new URL('../storage/migrations', import.meta.url));
  mkdirSync(legacy);
  for (const file of readdirSync(full).filter((name) => name.endsWith('.sql') && name < '0015'))
    copyFileSync(join(full, file), join(legacy, file));
  const open = (dir: string) => ({
    ...services({}, { metadata: () => sqliteDatabase(root, dir), objects: () => localFiles(root) }),
    origin: 'https://example.test',
    registration: 'open' as const,
    passwordIterations: 100000,
    pepper: 'fixture',
  });
  let platform = open(legacy);
  try {
    const app = createApp(platform);
    const client = new TupaClient(platform.origin, undefined, async (url, init) =>
      app.request(url instanceof URL ? url.href : url, init),
    );
    await client.register('owner@example.test', 'temporary integration fixture');
    const content = 'legacy ' + 'x '.repeat(30500) + 'distantterm';
    const note = await client.create('tupa.note', { title: 'Travel', content });
    const held = await client.create('tupa.note', {
      title: 'Pending',
      content: 'Held by a worker',
    });
    await platform.db.run(
      'UPDATE memory_jobs SET lease=?,due=?,attempts=2 WHERE id=?',
      'worker',
      Date.now() + 600000,
      held.id,
    );
    await platform.db.run('DELETE FROM memory_jobs WHERE id=?', note.id);
    await platform.db.run(
      `INSERT INTO memory_docs(zone,id,op,changed,details) SELECT zone,id,op,0,'{}' FROM records WHERE id=?`,
      note.id,
    );
    await platform.db.run(
      `INSERT INTO memory_parts(zone,id,anchor,excerpt,terms) VALUES(?,?,'payload.content:1',?,'legacy')`,
      note.zoneId,
      note.id,
      content.slice(0, 1500),
    );
    platform.close();
    platform = open(full);
    const state = () =>
      platform.db.all('SELECT index_version FROM memory_docs WHERE id=?', note.id);
    expect(await state()).toEqual([{ index_version: 1 }]);
    expect(
      await platform.db.all('SELECT lease,attempts FROM memory_jobs WHERE id=?', held.id),
    ).toEqual([{ lease: 'worker', attempts: 2 }]);
    const batch = platform.db.batch.bind(platform.db);
    platform.db.batch = (stmts) =>
      batch(stmts.length > 1 ? [...stmts, ['INSERT INTO memory_docs DEFAULT VALUES']] : stmts);
    expect(await processJobs(platform, 1)).toEqual({ processed: 0, failed: 1 });
    expect(await state()).toEqual([{ index_version: 1 }]);
    expect(
      await platform.db.all("SELECT rowid FROM memory_fts WHERE memory_fts MATCH 'legacy'"),
    ).toHaveLength(1);
    platform.close();
    platform = open(full);
    await platform.db.run('UPDATE memory_jobs SET due=0 WHERE id=?', note.id);
    expect(await processJobs(platform, 1)).toEqual({ processed: 1, failed: 0 });
    expect(await state()).toEqual([{ index_version: 2 }]);
    expect(
      await platform.db.all("SELECT rowid FROM memory_fts WHERE memory_fts MATCH 'distantterm'"),
    ).toHaveLength(1);
  } finally {
    platform.close();
    rmSync(root, { recursive: true, force: true });
  }
});
