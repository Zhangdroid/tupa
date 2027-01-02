import { z } from 'zod';

// Names identify installed adapters, tasks and local aliases. Model IDs belong to the runtime.
export const identifier = z.string().regex(/^[a-z][a-z0-9._-]{0,79}$/);
export const modelProfile = z.strictObject({
  version: z.literal(1),
  id: identifier,
  protocol: identifier,
  model: z.string().trim().min(1).max(512),
  endpoint: z.string().url().max(2048).optional(),
  tasks: z.array(identifier).min(1).max(32),
});
export type ModelProfile = z.infer<typeof modelProfile>;
export const planInput = z.strictObject({
  version: z.literal(1),
  model: identifier,
  task: identifier,
  input: z.json(),
});
export type PlanInput = z.infer<typeof planInput>;
const planId = z.string().regex(/^[a-f0-9]{64}$/);
export const inferencePlan = z.strictObject({
  version: z.literal(1),
  model: identifier,
  task: identifier,
  runtimeModel: modelProfile.shape.model,
  protocol: identifier,
  destination: z.enum(['in-process', 'loopback', 'remote']),
  endpoint: modelProfile.shape.endpoint,
  requiresApproval: z.boolean(),
  inputBytes: z.int().nonnegative(),
  fingerprint: planId,
});
export type InferencePlan = z.infer<typeof inferencePlan>;
export const invocation = planInput.extend({
  expectedPlan: planId.optional(),
  approvedEndpoint: z.string().max(2048).optional(),
});
export type Invocation = z.infer<typeof invocation>;
export const chatInput = z.strictObject({
  system: z.string().max(32000).optional(),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(64000),
      }),
    )
    .min(1)
    .max(100),
  maxTokens: z.int().positive().max(32768),
  /** A JSON schema. The answer is then an object that follows it, as text. */
  schema: z.record(z.string(), z.json()).optional(),
});
export const chatOutput = z.strictObject({
  text: z.string().max(1000000),
  reason: z.string().max(128),
  usage: z
    .strictObject({
      inputTokens: z.int().nonnegative(),
      outputTokens: z.int().nonnegative(),
      totalTokens: z.int().nonnegative(),
    })
    .optional(),
});
export type ChatInput = z.infer<typeof chatInput>;
export type ChatOutput = z.infer<typeof chatOutput>;

// Operator-defined reservations in millionths of a US dollar, never a provider invoice.
export const backgroundTask = z.enum(['ocr', 'vision', 'transcribe', 'embed', 'chat']);
const amount = z.int().nonnegative();
export const backgroundLimits = z.strictObject({
  maxCalls: amount.optional(),
  maxMicros: amount.optional(),
});
export const backgroundPrivacy = z.enum(['approved', 'local', 'no-http']);
export const backgroundStatus = z.strictObject({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  resetsAt: amount,
  privacy: backgroundPrivacy,
  limits: backgroundLimits,
  calls: amount,
  reservedMicros: amount,
  tasks: z.array(
    z.strictObject({
      task: backgroundTask,
      limits: backgroundLimits,
      calls: amount,
      remoteCalls: amount,
      largeCalls: amount,
      reservedMicros: amount,
    }),
  ),
});
