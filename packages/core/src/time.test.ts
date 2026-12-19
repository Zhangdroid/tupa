import { describe, expect, it } from 'vite-plus/test';

import { addDays, daysBetween, isLocalDate, isTimeZone, normalizeMoment, timeOf } from './time';

describe('isLocalDate', () => {
  it.each(['2027-03-27', '2028-02-29', '2027-12-31'])('accepts %s', (date) => {
    expect(isLocalDate(date)).toBe(true);
  });

  it.each(['2027-02-29', '2027-13-01', '2027-04-31', '2027-3-1', '27-03-01', '2027-03-27T10:00'])(
    'rejects %s',
    (date) => {
      expect(isLocalDate(date)).toBe(false);
    },
  );
});

describe('normalizeMoment', () => {
  it.each([
    ['2027-03-27', undefined, '2027-03-27'],
    ['2027-03-27T09:40', undefined, '2027-03-27T09:40'],
    ['2027-03-27 09:40', undefined, '2027-03-27T09:40'],
    ['2027-03-27T09:40:59', undefined, '2027-03-27T09:40'],
    ['2027-03-27T09:40:59.250', undefined, '2027-03-27T09:40'],
    ['  2027-03-27T09:40 ', undefined, '2027-03-27T09:40'],
    ['09:40', '2027-03-27', '2027-03-27T09:40'],
    ['23:59:00', '2027-03-27', '2027-03-27T23:59'],
  ])('reads %j', (input, onDate, expected) => {
    expect(normalizeMoment(input, onDate)).toBe(expected);
  });

  it.each([
    ['09:40', undefined],
    ['24:00', '2027-03-27'],
    ['2027-03-27T09:40Z', undefined],
    ['2027-03-27T09:40+09:00', undefined],
    ['2027-02-30T09:40', undefined],
    ['tomorrow', '2027-03-27'],
    ['', '2027-03-27'],
  ])('rejects %j', (input, onDate) => {
    expect(normalizeMoment(input, onDate)).toBeUndefined();
  });
});

describe('date arithmetic', () => {
  it('counts and adds days across month and year ends', () => {
    expect(daysBetween('2027-12-30', '2028-01-02')).toBe(3);
    expect(daysBetween('2027-03-31', '2027-03-27')).toBe(-4);
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('reads the time of a moment', () => {
    expect(timeOf('2027-03-27T09:40')).toBe('09:40');
    expect(timeOf('2027-03-27')).toBeUndefined();
  });
});

describe('isTimeZone', () => {
  it.each(['Asia/Tokyo', 'America/Argentina/Buenos_Aires', 'UTC', 'Europe/Paris'])(
    'accepts %s',
    (zone) => {
      expect(isTimeZone(zone)).toBe(true);
    },
  );

  it.each(['Mars/Olympus', 'Tokyo', '+09:00', 'Asia/Tokyo; drop table', ''])(
    'rejects %j',
    (zone) => {
      expect(isTimeZone(zone)).toBe(false);
    },
  );
});
