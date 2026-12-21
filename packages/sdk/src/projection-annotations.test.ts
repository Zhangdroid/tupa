import { DatabaseSync } from 'node:sqlite';
import { test, expect } from 'vite-plus/test';
import { visitPage } from '@tupa/schemas/projections';
import { fixture } from '../../../server/runtime/test-installation';
import { TupaClient } from './index';
import { sqliteDriver } from './offline';
import { ProjectionCache } from './projections';
import { ProjectionAnnotations } from './projection-annotations';

async function setup() {
  const {
    client: owner,
    transport,
    platform: { origin },
  } = await fixture();
  const accountId = (await owner.account()).id;
  const zone = (await owner.createZone('Outings')).id;
  const shared = new TupaClient(origin, { ...owner.credentials, zoneId: zone }, transport);
  const member = await shared.create('tupa.participant', { name: 'Traveller' });
  const place = await shared.create('tupa.place', { name: 'Source marker' });
  const visit = await shared.create('tupa.visit', {
    visit: { placeId: place.id, participantId: member.id, day: '2026-05-01', selected: true },
  });
  const { id: bindingId } = await owner.bindParticipant(zone, member.id);
  const purpose = 'places.visits.v1';
  await owner.setProjectionPolicy(zone, purpose, true);
  const db = new DatabaseSync(':memory:');
  const driver = sqliteDriver(db);
  const requests: unknown[] = [];
  async function grant(appId = 'example.places') {
    const g = await owner.createProjectionGrant({ bindingId, purpose, appId });
    const reader = new TupaClient(origin, { accessToken: g.token }, transport);
    const cache = new ProjectionCache(
      driver,
      g,
      (c) => reader.projectionPage(c),
      visitPage,
      (input) => {
        requests.push(input);
        return reader.projectionDelta(input);
      },
    );
    const identity = { origin, accountId, appId, grantId: g.id };
    const open = () => ProjectionAnnotations.open(driver, owner, cache, identity);
    return { g, cache, identity, reader, open };
  }
  return { db, owner, shared, visit, place, grant, driver, requests };
}

test('private outbox survives grant replacement and changed facts require explicit review', async () => {
  const { db, owner, grant, shared, place, requests, visit } = await setup();
  try {
    const first = await grant();
    const notes = await first.open();
    expect(JSON.stringify(notes)).toBe('{}');
    const entry = (await notes.view())[0]!;
    const id = notes.create(entry, { note: 'privateMarker' });
    await owner.revokeProjectionGrant(first.g.id);
    await expect(notes.view()).rejects.toMatchObject({ status: 401 });
    expect(first.cache.read()).toBeUndefined();
    expect(() => notes.create(entry, { note: 'offline' })).toThrow();
    const renewed = await grant();
    const fresh = await renewed.open();
    expect((await fresh.view())[0]?.notes).toMatchObject([
      { id, pending: true, values: { note: 'privateMarker' } },
    ]);
    await fresh.sync();
    const saved = await owner.get(id);
    expect(saved.zoneId).toBe(owner.credentials.zoneId);
    expect(JSON.stringify(saved)).not.toContain('Source marker');
    expect(JSON.stringify(saved)).not.toContain(first.g.token);
    expect(JSON.stringify(await shared.pull())).not.toContain('privateMarker');
    expect(JSON.stringify(requests)).not.toContain('privateMarker');
    expect(JSON.stringify(db.prepare('SELECT * FROM tupa_projection_v1').all())).not.toContain(
      'privateMarker',
    );
    await shared.update(place.id, { name: 'Updated source' });
    const changed = (await fresh.view())[0]!;
    expect(changed.notes).toEqual([]);
    expect(JSON.stringify(changed)).not.toContain('privateMarker');
    const review = changed.review[0]!;
    expect(review).toMatchObject({ id, pending: false, priorRevision: entry.revision });
    expect((await fresh.inspect(changed, review)).values.note).toBe('privateMarker');
    expect(() => fresh.replace(changed, review, { note: 'not yet' })).toThrow(
      'annotation_review_required',
    );
    await fresh.reaffirm(changed, { ...review, confirm: true });
    const selected = (await fresh.view())[0]!.notes[0]!;
    expect(selected.values.note).toBe('privateMarker');
    fresh.replace(changed, selected, { category: 'Reviewed' });
    expect(() => fresh.remove(changed, selected)).toThrow('annotation_changed');
    expect((await fresh.view())[0]!.notes[0]!.values).toEqual({ category: 'Reviewed' });
    await shared.revise(visit, { deleted: true });
    expect(await fresh.view()).toEqual([]);
    await fresh.sync();
    expect(JSON.stringify(await owner.get(id))).toContain('Reviewed');
  } finally {
    db.close();
  }
});

test('account host app and session checks exclude mismatched or unscoped notes', async () => {
  const { db, owner, grant, driver } = await setup();
  try {
    const { cache, open, identity } = await grant();
    const notes = await open();
    const entry = (await notes.view())[0]!;
    notes.create(entry, { category: 'Private' });
    for (const change of [
      { accountId: 'other' },
      { origin: 'https://another.test' },
      { appId: 'example.other' },
    ])
      await expect(
        ProjectionAnnotations.open(driver, owner, cache, { ...identity, ...change }),
      ).rejects.toThrow();
    const other = await grant('example.other');
    const app = await other.open();
    const actual = (await app.view())[0]!;
    await owner.create('tupa.projectionNote', { key: actual.key, note: 'unscoped' });
    await app.sync();
    expect((await app.view())[0]!.notes).toEqual([]);
    expect(() => app.create(entry, { note: 'mixed' })).toThrow('annotation_entry_changed');
    owner.credentials = { accessToken: '' };
    await expect(notes.view()).rejects.toThrow('session_changed');
    expect(() => notes.sync()).toThrow('session_changed');
  } finally {
    db.close();
  }
});
