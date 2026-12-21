import { z } from 'zod';

const opaque = z.string().regex(/^[a-f0-9]{64}$/);
export const annotationFields = z.strictObject({
  category: z.string().trim().min(1).max(1024).optional(),
  note: z.string().optional(),
  accountId: z.uuidv7().optional(),
});
export const projectionNote = annotationFields.extend({
  key: opaque,
  annotationV1: z
    .strictObject({ namespace: opaque, revision: opaque, values: annotationFields })
    .optional(),
});
export type AnnotationFields = z.output<typeof annotationFields>;
