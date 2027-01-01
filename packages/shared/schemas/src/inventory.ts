import { z } from 'zod';
import { kind, recordEnvelope, uuid } from './index';

/** Someone else who can open a zone, or who has an invitation that still works. */
const reader = z.strictObject({
  /** For the call that ends it: of a guest's contact, a member's account or the link itself. */
  id: z.string(),
  via: z.enum(['guest', 'member', 'link']),
  name: z.string(),
  role: z.enum(['view', 'edit']),
  /** A `link` lets in anyone who holds it. Its name is what they read before they join. */
  state: z.enum(['invited', 'pending', 'active', 'link']),
  /** `null` for a member, who stays until the owner ends it. */
  expiresAt: z.int().nullable(),
});

/** One zone of the owner, in numbers. */
export const inventoryZone = z.strictObject({
  id: uuid,
  name: z.string(),
  /** Holds single things. Every other zone is one thing, such as a trip, with entries inside. */
  personal: z.boolean(),
  /** The first record of a zone that is one thing. It names the whole. */
  header: recordEnvelope.nullable(),
  types: z.array(z.strictObject({ type: kind, count: z.int().positive() })),
  /** Like the types, the files and their size leave out what is only in the bin. */
  files: z.int().nonnegative(),
  bytes: z.int().nonnegative(),
  /** When anything in it last changed, in milliseconds. */
  changedAt: z.int().nullable(),
  people: z.array(reader),
});
export type InventoryZone = z.infer<typeof inventoryZone>;

export const inventory = z.strictObject({
  version: z.literal(1),
  zones: z.array(inventoryZone),
  quota: z.int().nonnegative(),
});
export type Inventory = z.infer<typeof inventory>;

const scope = z.strictObject({
  /** What is left out does not narrow. */
  zoneId: uuid.optional(),
  types: z.array(kind).max(256).optional(),
  ids: z.array(uuid).max(100).optional(),
});
const cursor = z.strictObject({
  occurred: z.iso.datetime(),
  id: uuid,
  zoneId: uuid,
  /** Only in a list by size. */
  bytes: z.int().nonnegative().optional(),
  /** Only in a list by name: whether its name has the words. */
  named: z.boolean().optional(),
});
/** Newest first, over all zones of the owner. Every filter narrows the others. */
export const inventoryQuery = z.strictObject({
  /** `things` counts a trip as one and leaves out what is inside. `entries` lists every record. */
  view: z.enum(['things', 'entries']).default('things'),
  types: z.array(kind).max(256).optional(),
  /** Only records in one of these. */
  within: z.array(scope).max(1000).optional(),
  /** Only records in zones that someone else can open. */
  shared: z.literal(true).optional(),
  /** Matching records that share file content, optionally across distinct owned zones. */
  duplicates: z.enum(['records', 'zones']).optional(),
  /** Only photos that still need a small copy. */
  thumbnail: z.literal(false).optional(),
  /** Every word must be somewhere in the record. */
  q: z.string().trim().min(1).max(256).optional(),
  /**
   * What the words of `q` may mean besides themselves, such as photos of June. A record that fits
   * this counts as found too.
   */
  also: z
    .strictObject({
      types: z.array(kind).max(256).optional(),
      during: z
        .array(z.strictObject({ from: z.iso.datetime(), to: z.iso.datetime() }))
        .max(200)
        .optional(),
      /** The words that are left. */
      q: z.string().trim().min(1).max(256).optional(),
    })
    .optional(),
  /** When nothing has a word of `q`, look for the one that it was meant to be. */
  similar: z.literal(true).optional(),
  /**
   * `size` lists only what has a file, the largest first. `name` puts what has the words of `q` in its
   * name before what only mentions them. `changed` puts what was changed last first, and `occurred`
   * says when that was.
   */
  by: z.enum(['time', 'size', 'name', 'changed']).default('time'),
  after: cursor.optional(),
  limit: z.int().min(1).max(100).default(50),
});
export type InventoryQuery = z.input<typeof inventoryQuery>;

export const inventoryItem = z.strictObject({
  record: recordEnvelope,
  /** The size of its file. */
  bytes: z.int().nonnegative().nullable(),
  /** Whether the server has a small copy of its picture. */
  thumbnail: z.boolean(),
  /** The time that it is sorted by: when it happened, or else when it was added or changed. */
  occurred: z.iso.datetime(),
});
export type InventoryItem = z.infer<typeof inventoryItem>;
export const inventoryPage = z.strictObject({
  items: z.array(inventoryItem),
  next: cursor.nullable(),
  /** The words that were found instead of `q`. Only for a query that asked for `similar`. */
  meant: z.string().optional(),
});
export type InventoryPage = z.infer<typeof inventoryPage>;

/** Deleted things, the last one first. A trip that was deleted is one thing. */
export const binQuery = inventoryQuery.pick({ after: true, limit: true }).extend({
  /** What went with this deleted trip, to bring it back whole. The trip itself is the first one. */
  zoneId: uuid.optional(),
});
export type BinQuery = z.input<typeof binQuery>;
/** One thing in the bin, to erase it with its earlier versions and its file. */
export const eraseInput = z.strictObject({ zoneId: uuid, id: uuid });
export type EraseInput = z.infer<typeof eraseInput>;
/** A large trip takes several calls. It stays in the bin until it is `done`. */
export const eraseResult = z.strictObject({ done: z.boolean() });
