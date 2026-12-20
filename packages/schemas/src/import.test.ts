import { describe, expect, it } from 'vite-plus/test';
import { parseImport } from './import';

describe('parseImport', () => {
  it('imports Markdown headings and checkbox tasks', () => {
    expect(parseImport('markdown', '# Plans\nA short note\n- [x] Book hotel')).toEqual([
      { type: 'tupa.note', payload: { title: 'Plans', content: 'A short note' } },
      { type: 'tupa.task', payload: { title: 'Book hotel', done: true } },
    ]);
  });

  it('imports typed JSON and keeps external identity', () => {
    expect(
      parseImport(
        'json',
        '[{"type":"event","uid":"remote-1","payload":{"title":"Dinner","start":"2025-02-01T10:00:00Z"}}]',
      ),
    ).toEqual([
      {
        type: 'tupa.event',
        source: 'remote-1',
        payload: { title: 'Dinner', start: '2025-02-01T10:00:00Z' },
      },
    ]);
  });

  it('imports calendar dates deterministically in UTC and preserves UID', () => {
    const input =
      'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:evt-1\nSUMMARY:Meet\nDTSTART:20250102T030405Z\nDTEND:20250102T040000Z\nEND:VEVENT\nEND:VCALENDAR';
    expect(parseImport('ics', input)).toEqual([
      {
        type: 'tupa.event',
        source: 'evt-1',
        payload: {
          title: 'Meet',
          start: '2025-01-02T03:04:05.000Z',
          end: '2025-01-02T04:00:00.000Z',
        },
      },
    ]);
  });

  it('imports vCards with UID and email', () => {
    expect(
      parseImport(
        'vcard',
        'BEGIN:VCARD\nVERSION:3.0\nUID:p-1\nFN:Alex Example\nEMAIL:alex@example.com\nEND:VCARD',
      ),
    ).toEqual([
      {
        type: 'tupa.contact',
        source: 'p-1',
        payload: { name: 'Alex Example', email: 'alex@example.com' },
      },
    ]);
  });

  it('rejects malformed input', () => {
    expect(() => parseImport('json', '{')).toThrow();
    expect(() => parseImport('ics', 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT')).toThrow();
    expect(() => parseImport('vcard', 'BEGIN:VCARD')).toThrow();
  });

  it('rejects calendar date-times without a UTC zone and TZID values', () => {
    const event = (date: string) =>
      `BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Meet\n${date}\nEND:VEVENT\nEND:VCALENDAR`;
    expect(() => parseImport('ics', event('DTSTART:20250102T030405'))).toThrow(/Floating/);
    expect(() =>
      parseImport('ics', event('DTSTART;TZID=America/New_York:20250102T030405')),
    ).toThrow(/timezone/);
  });
});
