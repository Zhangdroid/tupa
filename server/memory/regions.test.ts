import { expect, it, vi } from 'vite-plus/test';
import { capabilityTask } from '../ai/capabilities';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { loadRegions, resolveRegion } from './regions';
import { processJobs } from './jobs';

const region = {
  id: 'harbour',
  version: 'survey-1',
  aliases: ['Example Harbour', '三角港', 'EH'],
  geometry: {
    type: 'Polygon' as const,
    coordinates: [
      [
        [110, 10],
        [116, 10],
        [116, 16],
        [110, 10],
      ],
      [
        [113, 11],
        [114, 11],
        [114, 12],
        [113, 12],
        [113, 11],
      ],
    ] as [number, number][][],
  },
};

it('resolves whole multilingual names and isolates mentions from boundary matches', async () => {
  const { client, platform } = await fixture({ version: 1, regionCatalog: () => [region] });
  const note = await client.create('tupa.note', {
    title: 'Example Harbour',
    content: 'See you there',
  });
  const points = [];
  for (const [lng, lat] of [
    [115, 12],
    [116, 11],
    [114, 13],
    [111, 14],
    [113.5, 11.5],
    [113, 11],
    [106, 10],
  ] as const) {
    points.push(await client.create('tupa.location', { location: { lng, lat } }));
  }
  await processJobs(platform, 20);
  for (const q of ['Example Harbour', '三角港相关地点']) {
    const result = await client.searchMemory({ q });
    expect(result.region).toEqual({ state: 'resolved', id: region.id, version: region.version });
    expect(result.items.find((r) => r.recordId === note.id)?.methods).toEqual(['text']);
    expect(
      result.items
        .filter((r) => r.methods.includes('location'))
        .map((r) => r.recordId)
        .sort(),
    ).toEqual(
      points
        .slice(0, 3)
        .map((p) => p.id)
        .sort(),
    );
  }
  for (const q of ['Examples Harbour', 'Harbour', 'EH']) {
    expect((await client.searchMemory({ q, inside: true })).items).toEqual([]);
  }
  const ids: string[] = [];
  let after: string | undefined;
  do {
    const page = await client.searchMemory({
      q: '三角港',
      inside: true,
      limit: 1,
      ...(after ? { after } : {}),
    });
    ids.push(...page.items.map((i) => i.recordId));
    after = page.next ?? undefined;
  } while (after && ids.length <= points.length);
  expect(ids).toEqual(
    points
      .slice(0, 3)
      .map((p) => p.id)
      .sort(),
  );
});

it('uses EXIF only as a fallback and resolves a coordinate citation as metadata', async () => {
  const { client, platform } = await fixture(
    {
      version: 1,
      media: {
        async metadata() {
          return { latitude: 12, longitude: 115 };
        },
        async audio() {
          return undefined;
        },
        async frames() {
          return [];
        },
      },
    },
    { TUPA_MEMORY_REGIONS: JSON.stringify([region]) },
  );
  const bytes = new Uint8Array([5, 3, 1]).buffer;
  const assetId = await digest(bytes);
  await client.upload(assetId, bytes);
  const derived = await client.create('tupa.photo', { assetId });
  await client.create('tupa.photo', { assetId, location: { lat: 1, lng: 2 } });
  await processJobs(platform, 4);
  const results = await client.searchMemory({ q: '三角港', inside: true });
  expect(results.items).toHaveLength(1);
  expect(results.items[0]).toMatchObject({
    recordId: derived.id,
    anchor: 'exif.location',
    methods: ['location'],
    evidence: [{ ref: { method: 'metadata' } }],
  });
});

it('does not send private aliases, boundary coordinates or coordinate-only searches to an embedding adapter', async () => {
  const embed = vi.fn(async (_text: string) => ({ vector: [0, 1] }));
  const { client, platform } = await fixture(
    {
      version: 1,
      models: [
        {
          id: 'fixture',
          version: 1,
          transport: 'in-process',
          tasks: [capabilityTask('embed', async ({ text }) => embed(text))],
        },
      ],
      profiles: [
        { version: 1, id: 'language', protocol: 'fixture', model: 'two', tasks: ['embed'] },
      ],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const place = await client.create('tupa.place', {
    name: 'Example Harbour',
    entityV1: { aliases: ['三角港'] },
    regionV1: region.geometry,
  });
  const point = await client.create('tupa.location', { location: { lat: 12, lng: 115 } });
  await processJobs(platform, 5);
  const exact = await client.searchMemory({ q: '三角港', inside: true });
  expect(exact.items[0]?.recordId).toBe(point.id);
  expect(embed).not.toHaveBeenCalled();
  await client.searchMemory({ q: '三角港' });
  expect(embed.mock.calls).toEqual([['三角港']]);
  const all = await client.searchMemory({ q: '三角港', scope: 'all' });
  expect(all.items.some((i) => i.recordId === point.id)).toBe(false);
  await client.delete(place.id);
  expect((await client.searchMemory({ q: '三角港', inside: true })).items).toEqual([]);
});

it('rejects invalid host shapes and ignores malformed or ambiguous zone definitions', async () => {
  const { client, platform } = await fixture();
  const zone = client.credentials.zoneId!;
  const shapes = [
    [],
    [[]],
    [
      [
        [1, 1],
        [1, 2],
        [2, 2],
        [3, 3],
      ],
    ],
    [
      [
        [12, 115],
        [11, 113],
        [12, 116],
        [12, 115],
      ],
    ],
    [
      [
        [179, 0],
        [-179, 2],
        [179, 3],
        [179, 0],
      ],
    ],
    [
      [
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
        [0, 0],
      ],
    ],
    [
      [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 0],
      ],
      [
        [4, 3],
        [5, 3],
        [5, 4],
        [4, 3],
      ],
    ],
    [Array.from({ length: 513 }, (_, i) => [i / 10, 0])],
  ];
  for (const coordinates of shapes) {
    const geometry = { type: 'Polygon', coordinates };
    expect(() => loadRegions(JSON.stringify([{ ...region, geometry }]))).toThrow();
    const place = await client.create('tupa.place', { name: 'Faulty', regionV1: geometry });
    expect((await resolveRegion(platform.db, [], 'Faulty', zone)).state).toBe('unresolved');
    await client.delete(place.id);
  }
  expect(
    (await resolveRegion(platform.db, [region, { ...region, id: 'other' }], '三角港', zone)).state,
  ).toBe('ambiguous');
  expect((await resolveRegion(platform.db, [region], 'EH', zone)).state).toBe('ambiguous');
});
