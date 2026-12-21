import { expect, test } from 'vite-plus/test';
import {
  entityLink,
  resolveEvidence,
  entityMatcher,
  validEndpoints,
  duplicateKind,
} from './entities';
import type { EvidenceRef } from './evidence';

test('links store local IDs and attribution without copying endpoint payloads', () => {
  const party = { id: 'party', zoneId: 'one', type: 'tupa.event', payload: { title: 'Private' } };
  const person = { id: 'person', zoneId: 'one', type: 'tupa.person' };
  const manual = { origin: 'manual' } as const;
  expect(entityLink('attendee', party, person, manual)).toEqual({
    from: 'party',
    to: 'person',
    kind: 'tupa.entity.v1.attendee',
    origin: 'manual',
  });
  expect(() => entityLink('attendee', person, party, manual)).toThrow();
  expect(() => entityLink('attendee', party, { ...person, zoneId: 'two' }, manual)).toThrow();
});

test('a private app reference resolves only against current matching evidence', async () => {
  const ref: EvidenceRef = {
    zoneId: 'source',
    recordId: 'event',
    revision: 'one',
    digest: 'digest',
    version: 1,
    method: 'field',
    anchor: 'start',
    kind: 'event.time',
  };
  const live = { ref: { ...ref }, value: 'start' };
  const read = async () => ({ items: [live] });
  expect(await resolveEvidence(ref, read)).toBe('start');
  live.ref.revision = 'two';
  expect(await resolveEvidence(ref, read)).toBeUndefined();
  await expect(
    resolveEvidence(ref, async () => {
      throw Error('revoked');
    }),
  ).rejects.toThrow('revoked');
});

test('follows ongoing grant pages and propagates revocation during lookup', async () => {
  const ref: EvidenceRef = {
    zoneId: 'source',
    recordId: 'second',
    revision: 'one',
    digest: 'digest',
    version: 1,
    method: 'field',
    anchor: 'event.start',
    kind: 'event.time',
  };
  const first = { items: [{ ref: { ...ref, recordId: 'first' }, value: 'other' }], next: 'first' };
  expect(
    await resolveEvidence(ref, async (page) => {
      if (!page) return first;
      expect(page.after).toBe('first');
      return { items: [{ ref, value: 'approved' }] };
    }),
  ).toBe('approved');
  await expect(
    resolveEvidence(ref, async (page) => {
      if (!page) return first;
      throw Error('revoked');
    }),
  ).rejects.toThrow('revoked');
  await expect(resolveEvidence(ref, async () => first)).rejects.toThrow('invalid_evidence_cursor');
});

test('entity hints use whole normalized names and aliases without folding accents or punctuation', () => {
  const match = entityMatcher('  ＳＡＭ\u3000 Liu ', ['Café', '王 小 明', '']);
  expect(match('sam\nliu', [])).toBe('name');
  expect(match('Other', ['SAM LIU'])).toBe('alias');
  expect(match('Cafe\u0301', [])).toBe('alias');
  expect(match('Other', ['王  小 明'])).toBe('alias');
  for (const value of ['Sam', 'Cafe', 'Liu Sam', 'Sam-Liu', '  ']) {
    expect(match(value, [])).toBeUndefined();
  }
  expect(validEndpoints(duplicateKind, 'tupa.event', 'tupa.event')).toBe(true);
  expect(validEndpoints(duplicateKind, 'tupa.event', 'tupa.person')).toBe(false);
  expect(validEndpoints(duplicateKind, 'tupa.note', 'tupa.note')).toBe(false);
});
