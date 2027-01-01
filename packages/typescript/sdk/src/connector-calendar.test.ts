/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { ConnectorRunner, icsConnector } from './connector';
import { sqliteDriver } from './offline';

function calendar(...lines: string[]) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:lesson',
    'SUMMARY:Lesson',
    ...lines,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

function read(...lines: string[]) {
  return icsConnector(async () => calendar(...lines)).read();
}

it('converts independently zoned endpoints without using the device timezone', async () => {
  const [event] = await read(
    'DTSTART;VALUE=DATE-TIME;TZID="Asia/Kathmandu":20260301T124500',
    'DTEND;TZID=Asia/Kolkata:20260301T150000',
    'DTSTAMP:20260101T000000Z',
  );
  expect(event).toMatchObject({
    key: 'lesson',
    revision: '0000000000/2026-01-01T00:00:00.000Z',
    payload: {
      start: '2026-03-01T07:00:00.000Z',
      end: '2026-03-01T09:30:00.000Z',
      timeZone: 'Asia/Kathmandu',
      modifiedAt: '2026-01-01T00:00:00.000Z',
    },
  });
});

it('keeps local starts across daylight transitions and honors exact DTEND duration', async () => {
  const events = await read(
    'DTSTART;TZID=America/New_York:20260301T013000',
    'DTEND;TZID=America/New_York:20260301T033000',
    'RRULE:FREQ=WEEKLY;COUNT=3',
  );
  expect(events.map(({ payload }) => [payload.start, payload.end])).toEqual([
    ['2026-03-01T06:30:00.000Z', '2026-03-01T08:30:00.000Z'],
    ['2026-03-08T06:30:00.000Z', '2026-03-08T08:30:00.000Z'],
    ['2026-03-15T05:30:00.000Z', '2026-03-15T07:30:00.000Z'],
  ]);
  expect(new Set(events.map((item) => item.payload.eventUid)).size).toBe(3);
});

it('supports leap days, all-day events, UTC and an explicit interval', async () => {
  const dates = await read(
    'DTSTART;VALUE=DATE:20280227',
    'DTEND;VALUE=DATE:20280228',
    'RRULE:COUNT=2;INTERVAL=2;FREQ=DAILY',
  );
  expect(dates[1]?.payload).toMatchObject({
    start: '2028-02-29T00:00:00.000Z',
    end: '2028-03-01T00:00:00.000Z',
  });
  const utc = await read('DTSTART:20260101T000000Z', 'RRULE:FREQ=WEEKLY;COUNT=2;INTERVAL=2');
  expect(utc[1]?.payload.start).toBe('2026-01-15T00:00:00.000Z');
  expect(utc[1]?.payload.timeZone).toBeUndefined();
});

it('diagnoses gaps and overlaps at the start, end and later instances', async () => {
  const start = 'DTSTART;TZID=America/New_York:';
  await expect(read(start + '20260308T023000')).rejects.toThrow('nonexistent_calendar_time');
  await expect(read(start + '20261101T013000')).rejects.toThrow('ambiguous_calendar_time');
  await expect(
    read(start + '20261101T003000', 'DTEND;TZID=America/New_York:20261101T013000'),
  ).rejects.toThrow('ambiguous_calendar_time');
  await expect(read(start + '20260307T023000', 'RRULE:FREQ=DAILY;COUNT=2')).rejects.toThrow(
    'nonexistent_calendar_time',
  );
  await expect(read('DTSTART;TZID=Australia/Lord_Howe:20261004T021500')).rejects.toThrow(
    'nonexistent_calendar_time',
  );
});

it('rejects malformed or contradictory dates and unsupported timezone rules', async () => {
  for (const start of [
    'DTSTART;TZID=Europe/Berlin:20260229T090000',
    'DTSTART;TZID=Europe/Berlin:20260228T090000Z',
    'DTSTART;TZID=Europe/Berlin:20260228',
    'DTSTART;VALUE=DATE:20260228T090000Z',
    'DTSTART;TZID=UTC;TZID=UTC:20260228T090000',
    'DTSTART:20260228T090000',
  ])
    await expect(read(start)).rejects.toThrow('invalid_calendar_date');
  await expect(read('DTSTART:20260228', 'DTEND:20260301T090000Z')).rejects.toThrow(
    'invalid_calendar_date',
  );
  await expect(read('DTSTART:20260228', 'DTSTAMP;TZID=UTC:20260201T090000')).rejects.toThrow(
    'invalid_calendar_date',
  );
  await expect(read('DTSTART;TZID=Nowhere/City:20260301T090000')).rejects.toThrow(
    'invalid_calendar_timezone',
  );
  const embedded = calendar('DTSTART;TZID=Europe/Berlin:20260301T090000').replace(
    'BEGIN:VEVENT',
    'BEGIN:VTIMEZONE\nTZID:Europe/Berlin\nEND:VTIMEZONE\nBEGIN:VEVENT',
  );
  await expect(icsConnector(async () => embedded).read()).rejects.toThrow(
    'unsupported_calendar_vtimezone',
  );
});

it('rejects unbounded or unsupported recurrences without truncating the series', async () => {
  for (const rule of [
    'FREQ=DAILY',
    'FREQ=DAILY;COUNT=0',
    'FREQ=DAILY;COUNT=129',
    'FREQ=DAILY;COUNT=2;COUNT=1',
    'FREQ=MONTHLY;COUNT=5',
    'FREQ=WEEKLY;COUNT=5;BYDAY=FR',
    'FREQ=WEEKLY;COUNT=1;INTERVAL=366',
    'FREQ=DAILY;COUNT=2;UNTIL=20260228',
    'FREQ=DAILY;COUNT=1;INTERVAL=0',
  ])
    await expect(read('DTSTART:20260101', 'RRULE:' + rule)).rejects.toThrow(
      'unsupported_calendar_recurrence',
    );
  for (const property of ['RDATE', 'EXRULE', 'RECURRENCE-ID'])
    await expect(
      read('DTSTART:20260101', 'RRULE:FREQ=DAILY;COUNT=3', property + ':20260102'),
    ).rejects.toThrow('unsupported_calendar_event');
  await expect(
    read('DTSTART:20260101', 'RRULE:FREQ=DAILY;COUNT=128', 'DESCRIPTION:' + 'x'.repeat(140000)),
  ).rejects.toThrow('calendar_expansion_too_large');
});

it('updates the same occurrence records, preserves omissions and rejects a bad snapshot before writing', async () => {
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const db = new DatabaseSync(':memory:');
  try {
    let snapshot = calendar(
      'DTSTART;TZID=Europe/Paris:20260301T090000',
      'RRULE:FREQ=DAILY;COUNT=3',
      'SEQUENCE:1',
    );
    const runner = new ConnectorRunner(
      sqliteDriver(db),
      { accountId, zoneId, origin: platform.origin },
      client,
      'lessons',
      icsConnector(async () => snapshot),
    );
    expect(await runner.run()).toMatchObject({ created: 3 });
    const before = (await client.zoneRecords(zoneId)).items;
    snapshot = snapshot
      .replace('T090000', 'T100000')
      .replace('COUNT=3', 'COUNT=2')
      .replace('SEQUENCE:1', 'SEQUENCE:2');
    expect(await runner.run()).toMatchObject({ created: 0, updated: 2 });
    const after = (await client.zoneRecords(zoneId)).items;
    expect(after.map((r) => r.id).sort()).toEqual(before.map((r) => r.id).sort());
    expect(after.filter((r) => r.payload.timeZone === 'Europe/Paris')).toHaveLength(3);
    snapshot = snapshot
      .replace('20260301T100000', '20260328T023000')
      .replace('SEQUENCE:2', 'SEQUENCE:3');
    await expect(runner.run()).rejects.toThrow('nonexistent_calendar_time');
    expect((await client.zoneRecords(zoneId)).items).toEqual(after);
    expect(runner.status()).toEqual({ confirmed: 3, pending: 0, blocked: 0 });
  } finally {
    db.close();
  }
});

it('keeps original occurrence keys when excluding and moving bounded calendar instances', async () => {
  const master = ['DTSTART;TZID=Europe/Paris:20260328T100000', 'RRULE:FREQ=DAILY;COUNT=4'];
  const all = await read(...master);
  const source = calendar(
    'RECURRENCE-ID;TZID=Europe/Paris:20260329T100000',
    'DTSTART:20260329T120000Z',
    'SEQUENCE:3',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:lesson',
    'SUMMARY:Regular',
    ...master,
    'EXDATE;TZID=Europe/Paris:20260328T100000,20260330T100000',
  );
  const edited = await icsConnector(async () => source).read();
  expect(edited.map((row) => row.key)).toEqual([all[1]!.key, all[3]!.key]);
  expect(edited[0]!.payload).toMatchObject({
    eventUid: all[1]!.key,
    start: '2026-03-29T12:00:00.000Z',
    title: 'Lesson',
  });
  expect(edited[1]).toMatchObject({ payload: { title: 'Regular' } });
  await expect(read(...master, 'EXDATE:20260101T000000Z')).rejects.toThrow(
    'invalid_calendar_exception',
  );
  await expect(read(...master, 'EXDATE:20260328')).rejects.toThrow('invalid_calendar_date');
  await expect(read('DTSTART:20260101', 'RECURRENCE-ID:20260102')).rejects.toThrow(
    'invalid_calendar_exception',
  );
  await expect(
    icsConnector(async () => source.replace('20260330T100000', '20260329T100000')).read(),
  ).rejects.toThrow('invalid_calendar_exception');
});
