import { z } from 'zod';
import { kind } from './index';
import { evidencePolicy, revokeAppGrantsInput } from './evidence';
import { projectionPurpose as purpose } from './projections';

const request = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('projection'), purpose }),
  z.strictObject({ kind: z.literal('evidence'), policy: evidencePolicy, allowMcp: z.boolean() }),
]);

// Format validation only. Any publisher can write a declaration, including one
// that copies an existing app ID. No runtime or approval authority is implied.
export const appManifest = revokeAppGrantsInput
  .pick({ appId: true })
  .extend({
    version: z.literal(1),
    recordTypes: z
      .array(kind)
      .max(128)
      .refine((values) => new Set(values).size === values.length),
    requests: z
      .array(request)
      .max(32)
      .refine((requests) => {
        const keys = requests.map((r) => (r.kind === 'projection' ? r.purpose : r.policy.kind));
        return new Set(keys).size === keys.length;
      }),
  })
  .refine((app) => app.recordTypes.length + app.requests.length > 0);
export type AppManifest = z.infer<typeof appManifest>;

export const appManifestCatalog = z.strictObject({
  version: z.literal(1),
  items: z
    .array(appManifest)
    .min(1)
    .refine((items) => new Set(items.map((app) => app.appId)).size === items.length),
});
export type AppManifestCatalog = z.infer<typeof appManifestCatalog>;

const sharedBills = [
  'tupa.participant',
  'tupa.purchase',
  'tupa.repayment',
  'tupa.repaymentReversal',
];

// Compile-time declarations only. Keep the source private and return new trees
// so a caller cannot mutate the trust reference used for subsequent checks.
const catalog: AppManifestCatalog = {
  version: 1,
  items: [
    {
      version: 1,
      appId: 'tupa.books',
      recordTypes: ['tupa.book', 'tupa.highlight'],
      requests: [],
    },
    {
      version: 1,
      appId: 'tupa.home',
      recordTypes: ['tupa.task', ...sharedBills],
      requests: [],
    },
    {
      version: 1,
      appId: 'tupa.money',
      recordTypes: ['tupa.projectionNote'],
      requests: [{ kind: 'projection', purpose: 'finance.activity.v1' }],
    },
    {
      version: 1,
      appId: 'tupa.notes',
      recordTypes: ['tupa.note'],
      requests: [{ kind: 'projection', purpose: 'books.highlights.v1' }],
    },
    {
      version: 1,
      appId: 'tupa.places',
      recordTypes: ['tupa.place', 'tupa.visit'],
      requests: [{ kind: 'projection', purpose: 'places.visits.v1' }],
    },
    {
      version: 1,
      appId: 'tupa.trip',
      recordTypes: [
        'tupa.trip',
        'tupa.event',
        'tupa.booking',
        'tupa.task',
        'tupa.visit',
        ...sharedBills,
      ],
      requests: [
        {
          kind: 'evidence',
          policy: { kind: 'place.name', recordTypes: ['tupa.place'] },
          allowMcp: false,
        },
      ],
    },
  ],
};

export function builtinAppManifests(): AppManifestCatalog {
  return appManifestCatalog.parse(catalog);
}
