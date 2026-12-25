import type { NamedGrant } from '@tupa/schemas/authorizations';
import { connectionChange } from '@tupa/schemas/connections';
import { expect, test } from 'vite-plus/test';
import { allowedBy, choiceOf, give, hasAll, hasSome, isEmpty, nothing } from './connect-topics';

test('the server accepts everything that can be chosen, and records only for reading', () => {
  const all = allowedBy(give(nothing, 'write', true));
  expect(connectionChange.parse(all)).toEqual(all);
  expect(all.access.every((entry) => 'mode' in entry && entry.mode === 'read')).toBe(true);
  expect(all).toMatchObject({ apps: [{ app: 'trip', mode: 'write' }], allowMemory: true });
  expect(connectionChange.safeParse(allowedBy(nothing)).success).toBe(false);
});

test('reading and editing go together', () => {
  const edit = give(nothing, 'write', true, ['trip']);
  expect(edit.modes.trip).toBe('write');
  expect(give(edit, 'write', false, ['trip']).modes.trip).toBe('read');
  expect(isEmpty(give(edit, 'read', false, ['trip']))).toBe(true);
  // Reading again does not take the editing away.
  expect(give(edit, 'read', true, ['trip']).modes.trip).toBe('write');
  expect(give(nothing, 'write', false)).toEqual(nothing);
});

test('the first line is ticked once everything is given, and gives or takes all of it', () => {
  const some = give(nothing, 'read', true, ['notes']);
  expect([hasAll(some, 'read'), hasAll(some, 'write')]).toEqual([false, false]);
  expect(some.memory).toBe(false);
  const read = give(some, 'read', true);
  expect([hasAll(read, 'read'), hasAll(read, 'write'), read.memory]).toEqual([true, false, true]);
  const all = give(nothing, 'write', true);
  expect([hasAll(all, 'read'), hasAll(all, 'write')]).toEqual([true, true]);
  expect(give(all, 'read', false)).toEqual(nothing);
  // Editing the one part that can be edited is not yet everything.
  expect(hasAll(give(nothing, 'write', true, ['trip']), 'write')).toBe(false);
});

test('a connection shows what it may do now', () => {
  const grant = (choice: ReturnType<typeof allowedBy>) =>
    ({
      ...{ kind: 'app', id: 'one', expiresAt: 1, zoneId: 'zone', types: [], allowMcp: true },
      ...{ connection: { clientName: 'ChatGPT', redirectHost: 'chatgpt.com' }, ...choice },
    }) as NamedGrant;
  const notes = give(nothing, 'read', true, ['notes', 'media']);
  const trip = give(nothing, 'write', true, ['trip']);
  const all = give(nothing, 'write', true);
  for (const choice of [notes, trip, all])
    expect(choiceOf([grant(allowedBy(choice))])).toEqual(choice);
  // Connected twice, it can do what either may.
  expect(choiceOf([grant(allowedBy(notes)), grant(allowedBy(trip))])).toEqual(
    give(notes, 'write', true, ['trip']),
  );
});

test('saving without a change opens nothing more than before', () => {
  const access = [
    { type: 'tupa.note', mode: 'read' },
    { type: 'tupa.book', fields: ['title'] },
    ...['photo', 'video', 'audio'].map((name) => ({ type: `tupa.${name}`, mode: 'read' })),
  ];
  const grant = {
    ...{ kind: 'app', id: 'one', expiresAt: 1, zoneId: 'zone', types: [], allowMcp: true },
    ...{ connection: { clientName: 'ChatGPT', redirectHost: 'chatgpt.com' } },
    ...{ access, apps: [{ app: 'trip', mode: 'write' }], allowMemory: false },
  } as unknown as NamedGrant;
  const choice = choiceOf([grant]);
  expect(allowedBy(choice).access).toEqual(access);
  // Another line does not touch it either.
  expect(allowedBy(give(choice, 'write', false, ['trip'])).access).toEqual(access);
  expect([hasAll(choice, 'read', ['notes']), hasSome(choice, 'read', ['notes'])]).toEqual([
    false,
    true,
  ]);
  expect(hasSome(choice, 'read', ['media'])).toBe(false);
  // A press gives the whole topic, which then has a tick.
  const whole = give(choice, 'read', true, ['notes']);
  expect(hasAll(whole, 'read', ['notes'])).toBe(true);
  expect(allowedBy(whole).access).toHaveLength(7);
});
