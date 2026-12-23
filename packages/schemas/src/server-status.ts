import { z } from 'zod';

const bytes = z.int().nonnegative();
/** Who provides it, such as `D1` or `Unsplash`. `null` when an extension did not say. */
const name = z.string().max(80).nullable();

/** What the server can use besides its records and files. */
export const serverServiceId = z.enum([
  'photos',
  'places',
  'weather',
  'landmarks',
  'rates',
  'flights',
  'model',
  'assistants',
]);
export type ServerServiceId = z.infer<typeof serverServiceId>;

/** What needs the attention of the administrator, the most urgent first. */
export const serverIssue = z.enum([
  /** A file that should be there could not be read. */
  'files_unavailable',
  /** The disk of the server is nearly full. */
  'disk_low',
  /** The administrator's own files have nearly reached what their account may keep. */
  'account_low',
  /** The records come close to what the free plan of the host allows. */
  'records_low',
]);
export type ServerIssue = z.infer<typeof serverIssue>;

/** How the server is doing, for its administrator. It never says what anyone keeps. */
export const serverStatus = z.strictObject({
  version: z.literal(1),
  /** Where it runs: `local`, `cloudflare`, `aws` or another name that the operator chose. */
  place: z.string(),
  issues: z.array(serverIssue),
  records: z.strictObject({
    name,
    bytes: bytes.nullable(),
    /** What the free plan of the host covers. `null` where there is no such plan. */
    included: bytes.nullable(),
  }),
  files: z.strictObject({
    name,
    /** `untested` while there is no small file to read. */
    state: z.enum(['ok', 'failing', 'untested']),
    /** Files of everyone on the server. */
    bytes,
    count: z.int().nonnegative(),
    included: bytes.nullable(),
  }),
  /** The disk that holds the data. `null` when the host has none to fill. */
  disk: z.strictObject({ free: bytes, total: bytes }).nullable(),
  /** What the administrator's own files use, and may use. */
  account: z.strictObject({ used: bytes, quota: bytes }),
  services: z.array(
    z.strictObject({
      id: serverServiceId,
      name,
      /** Set up on this server. Nobody has asked the service whether it answers. */
      on: z.boolean(),
    }),
  ),
});
export type ServerStatus = z.infer<typeof serverStatus>;
