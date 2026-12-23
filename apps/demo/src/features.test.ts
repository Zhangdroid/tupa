import { expect, test } from 'vite-plus/test';
import { featuresOf, featuresOfDemo } from './features';

test('names what was used and never what was written', () => {
  const body = JSON.stringify({
    operations: [
      { type: 'tupa.place', patch: { name: 'Dinner with Sam' } },
      { type: 'tupa.place', patch: {} },
      { deleted: true },
      { type: 'Dinner with Sam' },
    ],
  });
  expect(featuresOf('POST', '/v1/sync', body)).toEqual([
    'save:tupa.place',
    'delete',
    'save:unknown',
  ]);
  expect(featuresOf('POST', '/v1/assistant/questions')).toEqual(['assistant']);
  expect(featuresOf('POST', '/v1/zones/1b/invites')).toEqual(['invite']);
  // The apps do these by themselves.
  for (const path of ['/v1/auth/device/session', '/v1/sync/watch', '/v1/me/data/records'])
    expect(featuresOf('POST', path), path).toEqual([]);
});

test('names what the button of the demo did', () => {
  const opening = { locale: 'en', label: '', settings: {}, isNewPhone: false, now: 0 };
  expect(featuresOfDemo({ do: 'open', app: '/', ...opening })).toEqual([]);
  expect(featuresOfDemo({ do: 'open', app: '/trip/', ...opening })).toEqual(['open:trip']);
  expect(featuresOfDemo({ do: 'change', situation: 'failing' })).toEqual(['situation:failing']);
  expect(featuresOfDemo({ do: 'change', connected: false })).toEqual(['go-offline']);
});
