import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vite-plus/test';
import { id } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { prepareProposalReview, type ProposalReviewInput } from '@tupa/sdk';

async function pair() {
  const context = await fixture();
  const {
    client,
    post,
    platform: { db },
  } = context;
  const first = await client.create('tupa.note', { title: 'First', content: 'Original' });
  const second = await client.create('tupa.event', {
    title: 'Second',
    start: '2027-01-01T00:00:00Z',
    itineraryV1: { kind: 'stop', timeZone: 'UTC' },
  });
  const scope = { zoneId: first.zoneId, appId: 'example.itinerary' };
  const granted = await Promise.all(
    [first, second].map(async (record) => {
      const grant = await client.createProposalGrant({
        ...scope,
        recordId: record.id,
        fields: ['title'],
      });
      const receipt = await post(
        'ai/proposals',
        { requestId: id(), patch: { title: 'Suggested' } },
        grant.token,
      );
      return { grant, receipt };
    }),
  );
  const ids = granted.map(({ receipt }) => receipt.id);
  const preview = () => client.previewProposals({ ...scope, ids });
  const review = (input: ProposalReviewInput) => client.reviewProposals(input);
  function race(action: () => Promise<unknown>) {
    const batch = db.batch.bind(db);
    db.batch = async (statements) => {
      if (statements.some(([sql]) => sql.includes('proposal_review_guard'))) {
        db.batch = batch;
        await action();
      }
      return batch(statements);
    };
  }
  const diff = await preview();
  const decision = prepareProposalReview(
    diff,
    ids.map((key) => ({ id: key, action: 'approve' })),
  );
  return { ...context, first, second, granted, ids, race, review, preview, diff, decision, db };
}

it.each(['revoke', 'expire', 'revision', 'logout', 'rejection'])(
  'rolls back an earlier edit when %s races the last decision',
  async (problem) => {
    const { db, first, second, granted, decision, review, race } = await pair();
    race(() => {
      if (problem === 'logout') return db.run("DELETE FROM sessions WHERE scope='session'");
      if (problem === 'revision')
        return db.run('UPDATE records SET op=? WHERE id=?', id(), second.id);
      if (problem === 'rejection')
        return db.run("UPDATE proposals SET state='rejected',decided=1 WHERE record=?", second.id);
      return db.run(
        problem === 'revoke'
          ? 'DELETE FROM sessions WHERE device=?'
          : 'UPDATE sessions SET expires=0 WHERE device=?',
        granted[1]!.grant.id,
      );
    });
    await expect(review(decision)).rejects.toMatchObject({ status: 409 });
    expect(await db.all('SELECT doc FROM records WHERE id=?', first.id)).toEqual([
      { doc: JSON.stringify(first) },
    ]);
    expect(await db.all('SELECT state FROM proposals WHERE record=?', first.id)).toEqual([
      { state: 'pending' },
    ]);
    expect(await db.all("SELECT 1 FROM audit WHERE action='proposal_approved'")).toEqual([]);
    expect(await db.all('SELECT 1 FROM changes WHERE id=?', first.id)).toHaveLength(1);
  },
);

it('requires explicit choices and rolls back rejection and undo on a late edit', async () => {
  const { ids, review, preview, diff, first, second, race, db, client } = await pair();
  expect(() => prepareProposalReview(diff, [])).toThrow();
  expect(() => prepareProposalReview(diff, [{ id: id(), action: 'approve' }])).toThrow(
    'proposal_conflict',
  );
  expect(() => prepareProposalReview(diff, [{ id: ids[0]!, action: 'undo' }])).toThrow(
    'proposal_conflict',
  );
  const onlySecond = prepareProposalReview(diff, [{ id: ids[1]!, action: 'approve' }]);
  const result = await review(onlySecond);
  expect(result.items).toHaveLength(1);
  const choices = prepareProposalReview(await preview(), [
    { id: ids[0]!, action: 'reject' },
    { id: ids[1]!, action: 'undo' },
  ]);
  race(() => db.run('UPDATE records SET op=? WHERE id=?', id(), second.id));
  await expect(review(choices)).rejects.toMatchObject({ status: 409 });
  expect((await client.proposal(ids[0]!)).state).toBe('pending');
  expect((await client.proposal(ids[1]!)).state).toBe('approved');
  expect(await client.get(first.id)).toEqual(first);
  expect((await client.get(second.id)).payload.title).toBe('Suggested');
});

it('preserves prior proposal rows, audit events and foreign keys in a real upgrade rehearsal', () => {
  const root = mkdtempSync(join(tmpdir(), 'proposal-upgrade-'));
  const migrations = fileURLToPath(new URL('../storage/migrations/', import.meta.url));
  const path = join(root, 'cloud.sqlite');
  try {
    const db = new DatabaseSync(path);
    const release = '0017_trip_proposals.sql';
    try {
      db.exec(
        'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; CREATE TABLE migrations(name TEXT PRIMARY KEY)',
      );
      for (const name of readdirSync(migrations)
        .filter((n) => n.endsWith('.sql') && n < release)
        .sort()) {
        db.exec(readFileSync(join(migrations, name), 'utf8'));
        db.prepare('INSERT INTO migrations VALUES(?)').run(name);
      }
      db.exec(`INSERT INTO users(id,email,pass,name,quota,created) VALUES('one','one@example.test','unused','Guest',0,0);
      INSERT INTO spaces VALUES('home','one');
      INSERT INTO zones VALUES('zone','home','Personal');
      INSERT INTO records VALUES('zone','id','tupa.note','{"payload":{"title":"Original"}}','op','0','0',0,'',NULL);
      INSERT INTO proposals(id,owner,grant_id,request_id,app,zone,record,type,fields,patch,expected_op,created)
      VALUES('p','one','g','request','example.agent','zone','id','tupa.note','["title"]','{"title":"Draft"}','op',1);
      UPDATE proposals SET state='approved',applied_op='edit',decided=2 WHERE id='p';`);
    } finally {
      db.close();
    }
    const cli = fileURLToPath(new URL('../../scripts/tupa.mjs', import.meta.url));
    const report = JSON.parse(
      execFileSync(process.execPath, [cli, 'rehearse', '--data', root], { encoding: 'utf8' }),
    ) as { ok: boolean; pendingMigrations: number };
    expect(report.ok).toBe(true);
    expect(report.pendingMigrations).toBeGreaterThanOrEqual(1);
    const checked = new DatabaseSync(path);
    try {
      checked.exec('PRAGMA foreign_keys=ON');
      const snapshot = () => ({
        audit: checked.prepare('SELECT * FROM audit ORDER BY seq').all(),
        proposals: checked.prepare('SELECT * FROM proposals').all(),
      });
      const before = snapshot();
      checked.exec(readFileSync(join(migrations, release), 'utf8'));
      expect(snapshot()).toEqual(before);
      expect(checked.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      checked.exec("DELETE FROM records WHERE id='id'");
      expect(snapshot().proposals).toEqual([]);
    } finally {
      checked.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
