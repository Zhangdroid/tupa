import { describe, expect, it } from 'vite-plus/test';

import { formatDay, formatMoney, formatRange, formatWhen, platformOf, schemeLink } from './format';

describe('formatting', () => {
  it('formats local dates without shifting them by the reader’s time zone', () => {
    expect(formatDay('en', '2027-02-13')).toBe('Sat, Feb 13');
    expect(formatWhen('en', '2027-02-13T09:30')).toMatch(/^Sat, Feb 13.*9:30\sAM$/);
    expect(formatWhen('en', '2027-02-13')).toBe('Sat, Feb 13');
  });

  it('formats a range with the year once', () => {
    expect(formatRange('en', '2027-02-12', '2027-02-16')).toMatch(/^Feb 12\s–\s16, 2027$/);
    expect(formatRange('en', '2027-02-12', '2027-02-12')).toBe('Feb 12, 2027');
  });

  it('formats money with each currency’s decimals', () => {
    expect(formatMoney('en', 86.4, 'USD')).toBe('$86.40');
    expect(formatMoney('en', 3200, 'JPY')).toBe('¥3,200');
    expect(formatMoney('en', 5, 'ZZZ')).toMatch(/5/);
  });
});

describe('platformOf', () => {
  it('tells iPhone, iPad, Android and the rest apart', () => {
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)')).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('other');
    expect(platformOf('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('android');
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('other');
  });
});

describe('schemeLink', () => {
  it('puts the link under the app’s scheme, as the app expects', () => {
    expect(schemeLink('tupa', '/i', '#2.abc')).toBe('tupa://i#2.abc');
    expect(schemeLink('voyage', '/open', '2.abc')).toBe('voyage://open#2.abc');
  });
});
