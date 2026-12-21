import { projectionContracts } from '@tupa/schemas/projection-registry';
import { projectionDeltaPage } from '@tupa/schemas/projection-delta';
import { purpose } from '@tupa/schemas/projections';
import { expect, it } from 'vite-plus/test';
import { definitions, registerProjections } from './catalog';
import { render } from './reader';

const viewer = '019375ab-0000-7000-8000-000000000001';
const peer = '019375ab-0000-7000-8000-000000000002';
const outsider = '019375ab-0000-7000-8000-000000000003';
const day = '2026-12-20';
const transfer = { from: viewer, to: peer, minor: 100, purchaseId: peer, currency: 'EUR', day };
const cases: Record<string, object> = {
  'tupa.purchase': {
    purchase: {
      day,
      payer: viewer,
      totalMinor: 100,
      currency: 'EUR',
      shares: [{ participant: peer, minor: 100 }],
    },
  },
  'tupa.repayment': { repayment: transfer },
  'tupa.repaymentReversal': { reversal: { ...transfer, repaymentId: viewer } },
  'tupa.visit': { visit: { selected: true, participantId: viewer, day, placeId: peer } },
  'tupa.highlight': {
    highlight: { selected: true, participantId: viewer, excerpt: 'Text', bookId: peer },
  },
};

it('requires every trusted projector, permits no extras and freezes the assembled registry', () => {
  const projectors = Object.fromEntries(
    Object.entries(definitions).map(([name, d]) => [name, d.project]),
  );
  for (const bad of [
    {},
    { ...projectors, other: () => undefined },
    { ...projectors, [purpose.options[0]!]: null },
  ])
    expect(() => registerProjections(bad as Parameters<typeof registerProjections>[0])).toThrow();
  expect(Object.isFrozen(definitions)).toBe(true);
  expect(Object.keys(definitions).sort()).toEqual([...purpose.options].sort());
});

for (const name of purpose.options)
  it('checks every source and both wire formats for ' + name, async () => {
    const definition = definitions[name];
    const { output, page } = projectionContracts[name];
    for (const type of definition.types) {
      const row = { type, label: 'Public label', data: JSON.stringify(cases[type]), id: outsider };
      const read = (participant: string, seed = 'a') =>
        render(definition, [row], { participant, seed });
      const [entry] = await read(viewer);
      expect(entry).toBeDefined();
      expect(await read(outsider)).toEqual([]);
      expect(await read(viewer)).toEqual([entry]);
      const [other] = await read(viewer, 'b');
      expect(other!.key).not.toEqual(entry!.key);
      expect(other!.revision).not.toEqual(entry!.revision);
      expect(
        await render(definition, [{ ...row, type: 'tupa.note' }], {
          participant: viewer,
          seed: 'a',
        }),
      ).toEqual([]);
      const { key, revision, ...fields } = entry!;
      expect(output.safeParse({ ...fields, private: 'hidden' }).success).toBe(false);
      const body = {
        version: 1,
        purpose: name,
        scope: key,
        snapshot: revision,
        expiresAt: 1,
        items: [entry],
      };
      expect(page.parse(body)).toEqual(body);
      expect(projectionDeltaPage.parse({ ...body, removed: [] })).toEqual({ ...body, removed: [] });
      const bad = { ...body, items: [{ ...entry, participantId: viewer }] };
      expect(page.safeParse(bad).success).toBe(false);
      expect(projectionDeltaPage.safeParse({ ...bad, removed: [] }).success).toBe(false);
    }
  });
