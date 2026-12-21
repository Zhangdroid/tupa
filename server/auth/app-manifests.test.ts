import { it, expect } from 'vite-plus/test';
import { TupaClient, validateAppManifest, validateBuiltinAppManifest } from '@tupa/sdk';
import { builtinAppManifests } from '@tupa/schemas/app-manifests';
import { fixture } from '../runtime/test-installation';

const thirdParty = {
  version: 1,
  appId: 'example.calendar',
  recordTypes: ['example.appointment'],
  requests: [
    {
      kind: 'evidence',
      policy: { kind: 'event.time', recordTypes: ['tupa.event'] },
      allowMcp: false,
    },
  ],
};

it('distinguishes a well-formed declaration from a built-in and rejects executable or invalid fields', () => {
  expect(validateAppManifest(thirdParty)).toEqual(thirdParty);
  expect(() => validateBuiltinAppManifest(thirdParty)).toThrow('untrusted_app_manifest');
  const evidence = thirdParty.requests[0]!;
  const projection = { kind: 'projection', purpose: 'finance.activity.v1' };
  for (const changed of [
    { version: 2 },
    { appId: '*' },
    { appId: 'https://example.test' },
    { recordTypes: ['tupa.missing'] },
    { recordTypes: ['tupa.note', 'tupa.note'] },
    { recordTypes: [], requests: [] },
    { entrypoint: 'https://example.test' },
    { token: 'sensitive' },
    { requests: [projection, projection] },
    { requests: [{ ...projection, purpose: '*' }] },
    { requests: [{ ...projection, callback: 'https://example.test' }] },
    { requests: [{ ...evidence, allowMcp: undefined }] },
    { requests: [{ ...evidence, policy: { kind: 'event.time', recordTypes: ['tupa.email'] } }] },
    { requests: [{ ...evidence, policy: { ...evidence.policy, path: 'payload.title' } }] },
    { requests: [{ kind: 'write', recordTypes: ['tupa.note'] }] },
  ]) {
    expect(() => validateAppManifest({ ...thirdParty, ...changed })).toThrow(
      'invalid_app_manifest',
    );
  }
});

it('discovers the same pinned declarations with no implicit consent and fresh immutable trust references', async () => {
  const { client } = await fixture();
  const before = await client.authorizations();
  const first = await client.appManifests();
  expect(first).toEqual(builtinAppManifests());
  for (const item of first.items) {
    item.recordTypes.reverse();
    expect(validateBuiltinAppManifest(item)).toEqual(item);
  }
  first.items[0]!.recordTypes.push('tupa.email');
  expect(() => validateBuiltinAppManifest(first.items[0])).toThrow('untrusted_app_manifest');
  expect(await client.appManifests()).toEqual(builtinAppManifests());
  expect(await client.authorizations()).toEqual(before);
});

it('refuses injected declarations without making a second request or exposing the content', async () => {
  const catalog = builtinAppManifests();
  const money = catalog.items.find((item) => item.appId === 'tupa.money')!;
  const trip = catalog.items.find((item) => item.appId === 'tupa.trip')!;
  for (const items of [
    [money, money],
    [thirdParty],
    [{ ...money, recordTypes: ['tupa.email'] }],
    [{ ...money, requests: [] }],
    [{ ...money, requests: [{ kind: 'projection', purpose: 'books.highlights.v1' }] }],
    [{ ...trip, requests: [{ ...trip.requests[0], allowMcp: true }] }],
    [{ ...money, script: 'sensitive' }],
  ]) {
    let calls = 0;
    const client = new TupaClient(
      'https://example.test',
      { accessToken: 'fixture' },
      async (url) => {
        calls++;
        expect(url instanceof URL ? url.href : url).toBe(
          'https://example.test/v1/me/app-manifests',
        );
        return Response.json({ version: 1, items });
      },
    );
    await expect(client.appManifests()).rejects.toThrow(/^invalid_app_catalog$/);
    expect(calls).toBe(1);
  }
});
