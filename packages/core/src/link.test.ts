import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';

import { toBase64Url } from './base64url';
import { japanTrip } from './fixtures/japan';
import { LIMITS, type Item, type Trip } from './itinerary';
import {
  LINK_BASE,
  LINK_MAX_JSON_BYTES,
  LINK_MAX_LENGTH,
  LINK_SOFT_LIMIT,
  decodeTripLink,
  encodeTripLink,
  type ImportPayload,
} from './link';
import { sanDiegoReceipts, sanDiegoTrip } from './fixtures/san-diego';
import { formatIssues, parseExpenses, parseTrip } from './validate';

function validTrip(input: unknown): Trip {
  const result = parseTrip(input);
  if (!result.ok) throw new Error(formatIssues(result.issues));
  return result.value;
}

/** Builds a link around arbitrary JSON, bypassing validation. */
function rawLink(value: unknown, version = '2'): string {
  const data = toBase64Url(deflateSync(strToU8(JSON.stringify(value))));
  return `${LINK_BASE}#${version}.${data}`;
}

const japan = validTrip(japanTrip);

/** Deterministic text that compresses poorly, like booking references. */
function noise(seed: number, length = 48): string {
  let x = seed + 1;
  let out = '';
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out += ((x >>> 16) % 36).toString(36);
  }
  return out;
}

describe('encodeTripLink', () => {
  it('writes a versioned, URL-safe fragment', () => {
    const link = encodeTripLink({ type: 'trip', trip: japan });
    expect(link.url).toMatch(/^https:\/\/tupa\.one\/i#3\.[A-Za-z0-9_-]+$/);
    expect(link.length).toBe(link.url.length);
  });

  it('is deterministic', () => {
    const a = encodeTripLink({ type: 'trip', trip: japan });
    const b = encodeTripLink({ type: 'trip', trip: validTrip(japanTrip) });
    expect(a.url).toBe(b.url);
  });

  it('keeps a realistic five-day trip well under the soft limit', () => {
    const link = encodeTripLink({ type: 'trip', trip: japan });
    expect(link.jsonBytes).toBeGreaterThan(3000);
    expect(link.length).toBeLessThan(LINK_SOFT_LIMIT / 2);
    expect(link.long).toBe(false);
  });

  it('flags links over the soft limit', () => {
    const days = Array.from({ length: 30 }, (_, d) => ({
      date: `2027-06-${String(d + 1).padStart(2, '0')}`,
      items: Array.from({ length: 6 }, (_, i) => ({
        kind: 'activity' as const,
        title: `Day ${d + 1} stop ${i + 1}`,
        notes: `Reference ${noise(d * 10 + i)}`,
      })),
    }));
    const trip = validTrip({ title: 'A month away', start: '2027-06-01', end: '2027-06-30', days });
    const link = encodeTripLink({ type: 'trip', trip });
    expect(link.long).toBe(true);
    expect(decodeTripLink(link.url)).toEqual({ ok: true, value: { type: 'trip', trip } });
  });

  it('stays shorter than the JSON even after base64url', () => {
    // About 4 KB of JSON becomes a link of about 2.3 KB.
    const link = encodeTripLink({ type: 'trip', trip: japan });
    expect(link.length).toBeLessThan(link.jsonBytes * 0.6);
  });

  it('flags a valid trip too large for a link, which decoding would refuse', () => {
    // The largest trip the schema allows: every item at its item and note limits.
    const days = Array.from({ length: 30 }, (_, d) => ({
      date: `2027-06-${String(d + 1).padStart(2, '0')}`,
      items: Array.from({ length: LIMITS.items / 30 }, (_, i) => ({
        kind: 'note' as const,
        title: `Day ${d + 1} note ${i + 1}`,
        notes: noise(d * 100 + i, 2000),
      })),
    }));
    const trip = validTrip({ title: 'Too much', start: '2027-06-01', end: '2027-06-30', days });
    const link = encodeTripLink({ type: 'trip', trip });
    expect(link.tooLarge).toBe(true);
    expect(link.length).toBeGreaterThan(LINK_MAX_LENGTH);
    expect(decodeTripLink(link.url)).toMatchObject({ ok: false, code: 'too-large' });
  });

  it('does not flag the five-day trip as too large', () => {
    expect(encodeTripLink({ type: 'trip', trip: japan }).tooLarge).toBe(false);
  });

  it('reads version 2 links, which had no terminals', () => {
    const link = encodeTripLink({ type: 'trip', trip: japan });
    const v2 = link.url.replace('#3.', '#2.');
    expect(decodeTripLink(v2)).toMatchObject({ ok: true });
  });

  it('accepts another base, such as a custom scheme', () => {
    const link = encodeTripLink({ type: 'trip', trip: japan }, 'tupa://i');
    expect(link.url.startsWith('tupa://i#3.')).toBe(true);
    expect(decodeTripLink(link.url).ok).toBe(true);
  });
});

describe('decodeTripLink', () => {
  it('round-trips the five-day trip, including CJK text and emoji', () => {
    const { url } = encodeTripLink({ type: 'trip', trip: japan });
    const result = decodeTripLink(url);
    expect(result).toEqual({ ok: true, value: { type: 'trip', trip: japan } });
    if (!result.ok || result.value.type !== 'trip') return;
    expect(result.value.trip.title).toBe('春の日本 🌸 Tokyo & Kyoto');
    expect(result.value.trip.days[0]?.items[2]?.place?.name).toBe('ホテルグレイスリー新宿');
  });

  it('round-trips additions with a trip hint', () => {
    const items: Item[] = [
      {
        kind: 'flight',
        title: '上海 → 東京',
        start: '2027-03-27T09:40',
        startTz: 'Asia/Shanghai',
        number: 'NH 920',
        confirmation: 'K7Q2XZ',
      },
      { kind: 'activity', title: '팀랩 플래닛 🎟️', start: '2027-03-28T15:00' },
      { kind: 'restaurant', title: 'Sushi someday 🍣', status: 'maybe', timeOfDay: 'evening' },
    ];
    const payload: ImportPayload = {
      type: 'add',
      items,
      trip: { title: '春の日本', start: '2027-03-27' },
    };
    expect(decodeTripLink(encodeTripLink(payload).url)).toEqual({ ok: true, value: payload });
  });

  it('round-trips a partly planned trip with ideas', () => {
    const trip = validTrip(sanDiegoTrip);
    expect(decodeTripLink(encodeTripLink({ type: 'trip', trip }).url)).toEqual({
      ok: true,
      value: { type: 'trip', trip },
    });
  });

  it('round-trips expenses from receipts', () => {
    const parsed = parseExpenses(sanDiegoReceipts);
    if (!parsed.ok) throw new Error(formatIssues(parsed.issues));
    const payload: ImportPayload = { type: 'expenses', ...parsed.value };
    expect(decodeTripLink(encodeTripLink(payload).url)).toEqual({ ok: true, value: payload });
  });

  it('reads version 1 links, upgrading bookings to additions', () => {
    const booking = { kind: 'activity', title: 'Zoo', start: '2027-02-14T09:00' };
    const bookings = decodeTripLink(rawLink({ type: 'bookings', bookings: [booking] }, '1'));
    expect(bookings).toEqual({ ok: true, value: { type: 'add', items: [booking] } });
    const trip = decodeTripLink(rawLink({ type: 'trip', trip: japanTrip }, '1'));
    expect(trip).toEqual({ ok: true, value: { type: 'trip', trip: japan } });
  });

  it('accepts the bare fragment and surrounding whitespace', () => {
    const { url } = encodeTripLink({ type: 'trip', trip: japan });
    const fragment = url.slice(url.indexOf('#') + 1);
    expect(decodeTripLink(fragment).ok).toBe(true);
    expect(decodeTripLink(`  ${url}\n`).ok).toBe(true);
  });

  it('asks for a newer app for a future version', () => {
    const result = decodeTripLink(rawLink({ type: 'trip' }, '4'));
    expect(result).toMatchObject({ ok: false, code: 'unsupported-version' });
  });

  it.each([
    ['an empty string', ''],
    ['a plain URL', 'https://tupa.one/i'],
    ['no version', `${LINK_BASE}#abc`],
    ['a word for a version', `${LINK_BASE}#v1.abc`],
    ['version zero', rawLink({ type: 'trip', trip: japanTrip }, '0')],
    ['version 2 bookings', rawLink({ type: 'bookings', bookings: [] })],
    ['no data', `${LINK_BASE}#2.`],
    ['bad base64', `${LINK_BASE}#2.abc$`],
    ['data that is not DEFLATE', `${LINK_BASE}#2.${toBase64Url(strToU8('hello there'))}`],
    ['DEFLATE that is not JSON', `${LINK_BASE}#2.${toBase64Url(deflateSync(strToU8('{nope')))}`],
    ['JSON that is not an object', rawLink(42)],
    ['an unknown type', rawLink({ type: 'expense' })],
  ])('reports %s as malformed', (_, link) => {
    expect(decodeTripLink(link)).toMatchObject({ ok: false, code: 'malformed' });
  });

  it('never returns unvalidated data from a damaged link', () => {
    const { url } = encodeTripLink({ type: 'trip', trip: japan });
    for (let at = url.indexOf('.') + 1; at < url.length; at += 7) {
      const damaged = url.slice(0, at) + (url[at] === 'A' ? 'B' : 'A') + url.slice(at + 1);
      const result = decodeTripLink(damaged);
      if (!result.ok) expect(['malformed', 'invalid']).toContain(result.code);
      else if (result.value.type === 'trip') expect(parseTrip(result.value.trip).ok).toBe(true);
    }
  });

  it('validates what it decodes', () => {
    const result = decodeTripLink(rawLink({ type: 'trip', trip: { ...japanTrip, title: '' } }));
    expect(result).toMatchObject({ ok: false, code: 'invalid' });
    expect(result.ok ? [] : result.issues.map((issue) => issue.path)).toEqual(['title']);
  });

  it('normalizes what it decodes', () => {
    const result = decodeTripLink(rawLink({ type: 'trip', trip: japanTrip }));
    expect(result).toEqual({ ok: true, value: { type: 'trip', trip: japan } });
  });

  it('refuses compression bombs', () => {
    const bomb = rawLink({ type: 'trip', padding: 'x'.repeat(LINK_MAX_JSON_BYTES) });
    expect(bomb.length).toBeLessThan(10_000);
    expect(decodeTripLink(bomb)).toMatchObject({ ok: false, code: 'too-large' });
  });

  it('refuses absurdly long links before decoding them', () => {
    expect(decodeTripLink(`${LINK_BASE}#2.${'A'.repeat(300_000)}`)).toMatchObject({
      ok: false,
      code: 'too-large',
    });
  });
});
