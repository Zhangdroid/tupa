import { expect, test } from 'vite-plus/test';
import { readChanges, readFields } from './api';
import { readCode, writeCode } from './code';
import { type Entry, find } from './find';

test('JSON Schema becomes rows that say what is required', () => {
  const rows = readFields({
    type: 'object',
    required: ['kind', 'days'],
    properties: {
      kind: { enum: ['bus', 'train'] },
      days: {
        type: 'array',
        items: { type: 'object', properties: { date: { type: 'string', format: 'date' } } },
      },
      note: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'For yourself.' },
    },
  }).inside();
  expect(rows).toEqual([
    { name: 'kind', type: 'one of', required: true, values: ['bus', 'train'] },
    {
      name: 'days',
      type: 'list of object',
      required: true,
      fields: [{ name: 'date', type: 'day', required: false }],
    },
    { name: 'note', type: 'text', required: false, about: 'For yourself.' },
  ]);
});

test('A schema that contains itself ends', () => {
  const node = { type: 'object', properties: { child: { $ref: '#' } } };
  expect(readFields(node).inside()[0]?.name).toBe('child');
});

test('Only what people notice is a change', () => {
  const log =
    '2027-01-02 feat(trip): add a map (#12)\n2027-01-02 chore: tidy\n2027-01-01 fix: start again';
  expect(readChanges(log)).toEqual([
    { day: '2027-01-02', kind: 'new', part: 'trip', text: 'add a map', pull: 12 },
    { day: '2027-01-01', kind: 'fixed', part: '', text: 'start again' },
  ]);
});

test('A request can be pasted into a shell and into Python', () => {
  const request = {
    method: 'POST',
    path: '/v1/records',
    headers: { 'Content-Type': 'application/json' },
    body: '{"title":"Mei\'s true key","done":true}',
  };
  expect(writeCode('curl', request, true)).toContain(
    `-d '{"title":"Mei'\\''s true key","done":true}'`,
  );
  expect(writeCode('curl', request, false)).not.toContain('Authorization');
  expect(writeCode('python', request, true)).toContain(`{"title":"Mei's true key","done":True}`);
});

test('Coloring code loses nothing of it', () => {
  const code = '{\n  "a": "b: 1",\n  "n": 12\n}';
  const pieces = readCode(code);
  expect(pieces.map(({ text }) => text).join('')).toBe(code);
  expect(pieces.filter(({ is }) => is === 'name').map(({ text }) => text)).toEqual(['"a"', '"n"']);
});

test('Search wants every word and puts the closest first', () => {
  const entries: Entry[] = [
    { kind: 'request', title: 'List records', about: 'GET /v1/records', href: '/a' },
    { kind: 'request', title: 'Create a record', about: 'POST /v1/records', href: '/b' },
    { kind: 'guide', title: 'Records that work offline', href: '/c' },
  ];
  expect(find(entries, 'record').map(({ href }) => href)).toEqual(['/c', '/a', '/b']);
  expect(find(entries, 'post records').map(({ href }) => href)).toEqual(['/b']);
  expect(find(entries, ' ')).toEqual([]);
});
