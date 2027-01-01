import { z } from 'zod';

/**
 * What an app wants to know about a few words that a person wrote or said, such as the day and place
 * in "dinner in Kyoto on day two". The app describes the answer, and any model can give it.
 */
export const understandInput = z
  .strictObject({
    text: z.string().trim().min(1).max(2000),
    /** What the fields mean, and what the model must know, such as the days of the trip. */
    instructions: z.string().min(1).max(12_000),
    /** A JSON schema of an object. For every model to follow it, all properties are required. */
    schema: z.record(z.string(), z.json()),
    /** Answers to imitate. Small models need them. */
    examples: z
      .array(
        z.strictObject({
          text: z.string().min(1).max(2000),
          value: z.record(z.string(), z.json()),
        }),
      )
      .max(6)
      .default([]),
  })
  .refine(({ schema, examples }) => JSON.stringify([schema, examples]).length <= 24_000, {
    message: 'too_long',
  });
export type UnderstandInput = z.input<typeof understandInput>;

/** `person` is the model from the person's settings, `server` one that the server brings along. */
export const understandingSource = z.enum(['person', 'server']);

export const understandOutput = z.strictObject({
  /** Models make mistakes, so an app checks every field before it uses it. */
  value: z.record(z.string(), z.json()),
  by: understandingSource,
});
export type UnderstandOutput = z.infer<typeof understandOutput>;

/** Who would read the words now. `null` when nobody can. */
export const understandingState = z.strictObject({
  reader: z
    .strictObject({
      by: understandingSource,
      model: z.string(),
      /** The host that receives the words. Missing when they stay on the server. */
      host: z.string().optional(),
    })
    .nullable(),
});
export type UnderstandingState = z.infer<typeof understandingState>;
