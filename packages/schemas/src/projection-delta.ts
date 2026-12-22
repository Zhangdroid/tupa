import { z } from 'zod';
import {
  entryHeader,
  appProjectionPage,
  financialPage,
  highlightPage,
  visitPage,
} from './projections';

const opaque = entryHeader.shape.key;
export const projectionDeltaInput = z
  .strictObject({
    scope: opaque,
    since: opaque.optional(),
    known: z.array(entryHeader).max(100).default([]),
    more: z.boolean().default(false),
    after: opaque.optional(),
    snapshot: opaque.optional(),
    limit: z.int().min(1).max(100).default(100),
  })
  .refine(
    ({ known, more, after, snapshot, since }) =>
      Boolean(after) === Boolean(snapshot) &&
      !(after && since) &&
      !(more && !known.length) &&
      known.every(({ key }, i) => key > (i === 0 ? (after ?? '') : known[i - 1]!.key)),
  );

const changes = { removed: z.array(opaque).max(100) };
export const projectionDeltaPage = z
  .union([
    appProjectionPage.safeExtend(changes),
    financialPage.extend(changes),
    visitPage.extend(changes),
    highlightPage.extend(changes),
  ])
  .refine(({ items, removed }) => items.length + removed.length <= 100);
export type ProjectionDeltaInput = z.input<typeof projectionDeltaInput>;
export type ProjectionDeltaPage = z.infer<typeof projectionDeltaPage>;
