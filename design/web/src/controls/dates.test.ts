import { expect, test } from 'vite-plus/test';
import {
  addDays,
  addMonths,
  daysBetween,
  formatDuration,
  isDay,
  parseTime,
  timeOf,
  weekStart,
  weeksOf,
} from './dates';

test('days cross months, years and summer time', () => {
  expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
  expect(addDays('2027-03-13', 2)).toBe('2027-03-15');
  expect(daysBetween('2027-03-13', '2027-03-15')).toBe(2);
  expect(isDay('2027-02-29')).toBe(false);
  expect(isDay('2028-02-29')).toBe(true);
  expect(isDay('')).toBe(false);
});

test('a month step keeps the day, or takes the last one', () => {
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
  expect(addMonths('2027-05-05', 12)).toBe('2028-05-05');
});

test('a calendar page has six weeks and starts where the language does', () => {
  const weeks = weeksOf('2027-04', weekStart('en-GB'));
  expect(weeks).toHaveLength(6);
  expect(weeks[0]?.[0]).toBe('2027-03-29');
  expect(weeksOf('2027-04', weekStart('en-US'))[0]?.[0]).toBe('2027-03-28');
});

test('a time can be typed in many ways', () => {
  const cases = {
    '9': '09:00',
    '930': '09:30',
    '9:30': '09:30',
    '9：30': '09:30',
    '21.15': '21:15',
    '1005': '10:05',
    '9pm': '21:00',
    '9:20 p.m.': '21:20',
    '12 AM': '00:00',
    '12pm': '12:00',
    下午3点20分: '15:20',
    上午9点: '09:00',
    '0:05': '00:05',
    '7点半': '07:30',
    晚上7点: '19:00',
    下午六点一刻: '18:15',
    晚上12点: '00:00',
    中午12点: '12:00',
    中午1点: '13:00',
    凌晨一点: '01:00',
    十二点二十: '12:20',
  };
  for (const [input, time] of Object.entries(cases)) expect(parseTime(input), input).toBe(time);
  for (const input of ['', '24', '9:75', 'noon', '9:3', '12345'])
    expect(parseTime(input), input).toBeNull();
});

test('a time without a half is near the one before it', () => {
  expect(parseTime('7:30', { near: '18:30' })).toBe('19:30');
  expect(parseTime('7:30', { near: '09:00' })).toBe('07:30');
  expect(parseTime('7:30am', { near: '18:30' })).toBe('07:30');
  expect(parseTime('07:30', { near: '18:30' })).toBe('07:30');
  expect(parseTime('8', { near: '20:30', after: '18:30' })).toBe('20:00');
  expect(parseTime('1', { near: '20:30', after: '18:30' })).toBe('01:00');
});

test('times run past midnight and durations are short', () => {
  expect(timeOf(23 * 60 + 90)).toBe('00:30');
  expect(formatDuration(45, 'en')).toBe('45 min');
  expect(formatDuration(90, 'en')).toBe('1.5 hr');
  expect(formatDuration(120, 'zh-Hans')).toBe('2小时');
});
