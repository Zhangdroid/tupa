import { deflateRawSync } from 'node:zlib';
import { expect, it } from 'vite-plus/test';
import { readLink } from './link';

/* Made with the code of the live connector. People keep such links in their chats. */
const TRIP =
  'https://tupa.one/i#3.hVHNasJAEH6VZc8Km1gq5OalRewPWA9C8TAkaxzM7sruKATJqa_TJyj0bXrpW3Q22pqWQE9hv5l8f3OUVO-0zCR53MnB6ZMxilRFeFY7cgKtCDuPthQfb6-fL--8WOhAaIHQ2e81RgOBJ36nKh0P1dVQpQxqW3Sh61YGDrrSPsjs-SgtmKj1BEY2g5_nHCtdy2bFWlCfFgugOPnFjqTNabrFVmhdYbmhKHLOcOeCmNiS9YLgMI8BttDrdZEkWap4tPbOxBZyV7QEkyUbk5zwgs2myyihveEWKgYS2UTzZxOVK0ruq-PiHvIN1iCsBi9uY23NKv7wN9OoLxPkhAekusN3sw8bNCimFjz2xRkt1DgbqbbSM43no8Heg-3WM-e6bT9BkmaKCVbxCFho-M_TQoPItdfGWb7cRbdn9QE8RObmCw';
const ADD =
  'https://tupa.one/i#3.fc6xCsJAEATQXzm2TmA9C_Fq_8CAhVgsuSW3GC8hWZQY7t_dgHXaecMwK-gyMgSgGKECUX7NEO4rPCXHLW5V3qKLmYr2W_OWqGf3IW2T5M5gVprUwKM_1ejrw7HBc0CEUu3tNInddxigPCybZIRgZ_52pewuwp1p-QE';
const EXPENSES =
  'https://tupa.one/i#3.bU49CsIwFL6KvLmVJBaUzB3ESagOIg4hfWjQpCVJwSIBr-H1PInJIG3R7b3v_wG-bxE44L1F49BBNpz8GGnlb4kvlTFoIyt00xkPnMxpBrKzFo3so2BflZGthU9qRtgyJyyni4h5pRNGV7wg8dVo5UWkCFg3tajfz5eDkA1VOyv0pIj9FI3llRHymnZ_DZQRMnFstoc_0woIpzjOqhb4KE2YWanw3EAIHw';
/** From before added plans could be ideas. */
const FIRST =
  'https://tupa.one/i#1.RY3BCsIwEER_RfZsIQShkB9Q9ORNFA-xjWUxZsN2L6Xk3x1B8Da8x8ysZEtNFOgh8uIyzbT9x3BbCWmEzjJOYLDGlr-Fg1jKm73GIekCPltUA_fO953bdc4DDlKerO9oLAXu1J_95UrtjhnlSgH3v7ljrLFQax8';

const read = (link: string) => readLink(new URL(link).hash);
const make = (data: unknown) => `#3.${deflateRawSync(JSON.stringify(data)).toString('base64url')}`;

it('reads a whole trip', async () => {
  expect(await read(TRIP)).toEqual({
    preview: {
      type: 'trip',
      title: 'Kyoto in spring 京都',
      destination: 'Kyoto',
      start: '2027-04-02',
      end: '2027-04-06',
      plans: 4,
      ideas: 2,
      travelers: 2,
      rows: [
        { title: 'Los Angeles to Osaka', when: '2027-04-02T11:20' },
        { title: 'Machiya near Gion', when: '2027-04-02' },
        { title: 'Fushimi Inari', when: '2027-04-03T07:30' },
        { title: 'Ramen', when: '2027-04-03T12:00' },
        { title: 'Tea ceremony' },
      ],
      more: 1,
    },
  });
});

it('reads plans to add, also from version 2', async () => {
  const preview = {
    type: 'add',
    trip: 'San Diego',
    count: 2,
    rows: [{ title: 'Whale watching', when: '2027-02-13T09:00' }, { title: 'The zoo' }],
    more: 0,
  };
  expect(await read(ADD)).toEqual({ preview });
  expect(await read(ADD.replace('#3.', '#2.'))).toEqual({ preview });
});

it('reads version 1, which called them bookings', async () => {
  expect(await read(FIRST)).toEqual({
    preview: {
      type: 'add',
      trip: 'Japan',
      count: 1,
      rows: [{ title: 'Hotel Gracery', when: '2027-04-02' }],
      more: 0,
    },
  });
});

it('adds up expenses in each currency', async () => {
  expect(await read(EXPENSES)).toEqual({
    preview: {
      type: 'expenses',
      trip: 'San Diego',
      count: 3,
      totals: [
        { amount: 0.3, currency: 'USD' },
        { amount: 1200, currency: 'JPY' },
      ],
      rows: [
        {
          title: 'Dinner',
          detail: 'Hodad’s',
          when: '2027-02-13T18:40',
          money: { amount: 0.1, currency: 'USD' },
        },
        { title: 'Tram', money: { amount: 0.2, currency: 'USD' } },
        { title: 'Snacks', when: '2027-02-14', money: { amount: 1200, currency: 'JPY' } },
      ],
      more: 0,
    },
  });
});

it('says what is wrong with a link', async () => {
  expect(await readLink('')).toBeUndefined();
  expect(await readLink('#')).toBeUndefined();
  const damaged = { problem: 'damaged' };
  expect(await readLink('#hello')).toEqual(damaged);
  expect(await readLink('#3.!!!')).toEqual(damaged);
  expect(await read(TRIP.slice(0, -40))).toEqual(damaged);
  expect(await readLink(make({ type: 'trip', trip: { title: 3 } }))).toEqual(damaged);
  expect(await readLink(make({ type: 'add', items: [] }))).toEqual(damaged);
  expect(await readLink(make([]))).toEqual(damaged);
  expect(await readLink('#4.abc')).toEqual({ problem: 'newer' });
  expect(await readLink(`#3.${'A'.repeat(200_000)}`)).toEqual({ problem: 'large' });
  // Small as a link, and too much once it is unpacked.
  expect(await readLink(make('a'.repeat(2_000_000)))).toEqual({ problem: 'large' });
});
