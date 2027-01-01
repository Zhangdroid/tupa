import { expect, test } from 'vite-plus/test';
import { readChanges, readFields } from './api';
import { writeCode } from './code';
import { type Entry, find } from './find';
import { highlight, readLines } from './highlight';
import { areaOf, wayOf } from './travel';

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
  expect(writeCode('js', { ...request, body: '{\n  "done": true\n}' }, true)).toContain(
    'done: true',
  );
  expect(writeCode('python', request, true)).toContain(`{"title":"Mei's true key","done":True}`);
});

test('Coloring code loses nothing of it, and shows what curl sends as JSON', () => {
  const shell = `curl https://x.example -d '{\n  "a": "b: 1",\n  "n": 12\n}'`;
  const pieces = highlight(shell, 'bash');
  expect(pieces.map(({ text }) => text).join('')).toBe(shell);
  const of = (kind: string) => pieces.filter(({ is }) => is === kind).map(({ text }) => text);
  expect(of('key')).toEqual(expect.arrayContaining(['"a"', '"n"']));
  expect(of('value')).toEqual(['12']);
  expect(highlight('plain', 'unknown')).toEqual([{ text: 'plain' }]);
});

test('Objects and lists of an answer can be folded', () => {
  const lines = readLines(highlight('{\n  "a": {\n    "b": [1]\n  },\n  "c": {}\n}', 'json'));
  expect(lines.map(({ end, depth }) => [end, depth])).toEqual([
    [5, 0],
    [3, 1],
    [undefined, 2],
    [undefined, 1],
    [undefined, 1],
    [undefined, 0],
  ]);
});

test('Pages of one area keep their frame', () => {
  expect(areaOf('/types/tupa-note')).toBe(areaOf('/api/records'));
  expect(areaOf('/runs')).toBe(areaOf('/quality'));
  expect(areaOf('/guides/data/protocol')).not.toBe(areaOf('/api'));
  expect(wayOf('/api', '/api/records')).toBe('forward');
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
