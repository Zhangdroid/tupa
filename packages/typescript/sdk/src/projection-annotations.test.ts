import { DatabaseSync } from 'node:sqlite';
import { test, expect } from 'vite-plus/test';
import { visitPage } from '@tupa/schemas/projections';
import { fixture } from '../../../../server/runtime/test-installation';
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
  return { db, owner, shared, visit, place, grant, driver, requests, transport };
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

test('checks detached associations without disclosing text and copies once with explicit approval', async () => {
  const { db, owner, grant, shared, visit, place, requests } = await setup();
  try {
    const { open, g } = await grant();
    const notes = await open();
    const entry = (await notes.view())[0]!;
    const id = notes.create(entry, { note: 'Owner only' });
    const [attached] = await notes.health();
    expect(attached).toMatchObject({ state: 'attached', pending: true, id });
    await expect(notes.previewCopy(attached!, entry)).rejects.toThrow('annotation_still_attached');
    await shared.update(place.id, { name: 'New label' });
    expect((await notes.health())[0]?.state).toBe('changed');
    await shared.revise(visit, { deleted: true });
    const [detached] = await notes.health();
    expect(detached).toMatchObject({ id, state: 'detached', pending: true });
    expect(JSON.stringify(detached)).not.toContain('Owner only');
    await shared.create('tupa.visit', visit.payload);
    const destination = (await notes.view())[0]!;
    expect(destination.notes).toEqual([]);
    const preview = await notes.previewCopy(detached!, destination);
    expect(JSON.stringify(preview)).not.toContain('Owner only');
    const yes = { confirm: true, fingerprint: preview.fingerprint } as const;
    await expect(notes.copy(preview, { ...yes, fingerprint: 'wrong' })).rejects.toThrow(
      'annotation_confirmation_required',
    );
    await expect(notes.copy({ ...preview, target: entry }, yes)).rejects.toThrow(
      'annotation_entry_changed',
    );
    const copy = await notes.copy(preview, yes);
    expect(copy.created).toBe(true);
    expect(await notes.copy(preview, yes)).toEqual({ created: false, id: copy.id });
    expect((await notes.view())[0]!.notes).toMatchObject([
      { id: copy.id, pending: true, values: { note: 'Owner only' } },
    ]);
    expect(await notes.health()).toHaveLength(2);
    await notes.sync();
    for (const key of [id, copy.id])
      expect(JSON.stringify(await owner.get(key))).toContain('Owner only');
    expect(JSON.stringify(requests)).not.toContain('Owner only');
    expect(JSON.stringify(await shared.pull())).not.toContain('Owner only');
    await owner.revokeProjectionGrant(g.id);
    await expect(notes.copy(preview, yes)).rejects.toThrow();
    await expect(notes.health()).rejects.toThrow();
  } finally {
    db.close();
  }
});

test('rechecks a prior scope in the same app and rejects changed source or destination', async () => {
  const { db, owner, grant, transport, driver } = await setup();
  try {
    const old = await grant();
    const prior = await old.open();
    const entry = (await prior.view())[0]!;
    const id = prior.create(entry, { category: 'Private' });
    const other = await grant('example.other');
    expect(await (await other.open()).health(old.g.scope)).toEqual([]);
    const zone = (await owner.createZone('Second')).id;
    const remote = new TupaClient(
      old.identity.origin,
      { ...owner.credentials, zoneId: zone },
      transport,
    );
    const member = await remote.create('tupa.participant', { name: 'Second' });
    const target = await remote.create('tupa.place', { name: 'Somewhere' });
    await remote.create('tupa.visit', {
      visit: { participantId: member.id, placeId: target.id, day: '2027-01-01', selected: true },
    });
    const binding = await owner.bindParticipant(zone, member.id);
    await owner.setProjectionPolicy(zone, old.g.purpose, true);
    const g = await owner.createProjectionGrant({
      bindingId: binding.id,
      purpose: old.g.purpose,
      appId: old.g.appId,
    });
    const reader = new TupaClient(old.identity.origin, { accessToken: g.token }, transport);
    const cache = new ProjectionCache(driver, g, (c) => reader.projectionPage(c), visitPage);
    const notes = await ProjectionAnnotations.open(driver, owner, cache, {
      ...old.identity,
      grantId: g.id,
    });
    const [source] = await notes.health(old.g.scope);
    expect(source).toMatchObject({ state: 'previous-scope', pending: true, id });
    const destination = (await notes.view())[0]!;
    const preview = await notes.previewCopy(source!, destination);
    prior.replace(entry, source!, { category: 'Edited privately' });
    await expect(
      notes.copy(preview, { confirm: true, fingerprint: preview.fingerprint }),
    ).rejects.toThrow('annotation_changed');
    const revised = await notes.previewCopy((await notes.health(old.g.scope))[0]!, destination);
    await remote.update(target.id, { name: 'Changed' });
    await expect(
      notes.copy(revised, { confirm: true, fingerprint: revised.fingerprint }),
    ).rejects.toThrow('annotation_entry_changed');
    expect((await notes.view())[0]?.notes).toEqual([]);
  } finally {
    db.close();
  }
});
