import { z } from 'zod';
import { uuid } from './index';

/** Where answers come from. `own` is an address of the owner, such as Ollama at home. */
export const assistantProvider = z.enum(['anthropic', 'openai', 'deepseek', 'own']);
export type AssistantProvider = z.infer<typeof assistantProvider>;

const model = z.string().trim().min(1).max(200);
const key = z.string().trim().min(1).max(1000);

/**
 * How much a piece of work asks of a model. `quick` reads a line into a form, `daily` answers and
 * makes small changes, and `deep` plans something large.
 */
export const assistantTiers = ['quick', 'daily', 'deep'] as const;
export type AssistantTier = (typeof assistantTiers)[number];
/** A kind of work that is left out gets the model that Tupa recommends. */
export const assistantModelChoice = z.strictObject({
  quick: model.optional(),
  daily: model.optional(),
  deep: model.optional(),
});
export type AssistantModelChoice = z.infer<typeof assistantModelChoice>;

/** Leave out the key to keep the saved one, and both models to keep the choice of models. */
export const assistantSettingsInput = z.strictObject({
  provider: assistantProvider,
  /** One model for everything. */
  model: model.optional(),
  /** Models for some kinds of work. `{}` leaves all of them to Tupa. */
  models: assistantModelChoice.optional(),
  key: key.optional(),
  /** Only for `own`. */
  endpoint: z.string().trim().min(1).max(500).optional(),
});
export type AssistantSettingsInput = z.input<typeof assistantSettingsInput>;

// Pages that a browser kept meet a newer server, so fields they do not know are no error.
export const assistantSettings = z.object({
  provider: assistantProvider,
  /** The model for everyday questions. */
  model,
  models: assistantModelChoice.default({}),
  hasKey: z.boolean(),
  /** The host that receives messages and the records they need. */
  host: z.string(),
  endpoint: z.string().optional(),
});
export type AssistantSettings = z.infer<typeof assistantSettings>;

export const assistantState = z.object({
  settings: assistantSettings.nullable(),
  /** Whether this person may enter an address of their own. */
  ownAddress: z.boolean(),
  /**
   * Answers while there are no settings. The server brings it along, with an allowance for each day.
   * `null` until this person agreed that it receives what they ask.
   */
  server: z
    .object({
      model,
      /** The host that receives messages and the records they need. */
      host: z.string(),
      company: z.string().optional(),
      /** When the allowance starts again. */
      renewsAt: z.string(),
      /** When the person agreed. A server that never asked leaves it out, so do not use its model. */
      agreedAt: z.string().optional(),
    })
    .nullable()
    .default(null),
  /** The same model before the person agreed. Say who receives what, and ask. */
  offer: z
    .object({
      model,
      host: z.string(),
      company: z.string(),
      /** Where the company says how it treats what it receives. */
      terms: z.string(),
      /** The person turned it off, so ask only when they come back to it by themselves. */
      refused: z.boolean(),
    })
    .nullable()
    .default(null),
});
export type AssistantState = z.infer<typeof assistantState>;

/** The answer of a person who was asked. `host` is the one they were shown. */
export const assistantAgreement = z.strictObject({
  host: z.string().max(253),
  agreed: z.boolean(),
});
export type AssistantAgreement = z.infer<typeof assistantAgreement>;

export const assistantModels = z.object({
  items: z.array(model),
  /** What Tupa would use for each kind of work with this key. */
  recommended: z.strictObject({ quick: model, daily: model, deep: model }),
});
export type AssistantModels = z.infer<typeof assistantModels>;

/** What the person has in front of them, so "this trip" means something. */
export const assistantContext = z.strictObject({
  /** The path of the app, such as `trip`. */
  app: z.string().max(60).optional(),
  open: z
    .strictObject({ type: z.string().max(120), id: uuid, title: z.string().max(200) })
    .optional(),
  timeZone: z.string().max(60).optional(),
});
export type AssistantContext = z.infer<typeof assistantContext>;

export const assistantQuestion = z.strictObject({
  /** Leave it out to start a conversation. */
  conversationId: uuid.optional(),
  text: z.string().trim().min(1).max(20_000),
  context: assistantContext.default({}),
});
export type AssistantQuestion = z.input<typeof assistantQuestion>;

/** A person sees these in order. A change set is only an ID here. Its own address has the state. */
export const assistantPart = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text'), text: z.string() }),
  z.strictObject({ type: z.literal('tool'), name: z.string(), ok: z.boolean().optional() }),
  z.strictObject({ type: z.literal('change-set'), id: z.string() }),
]);
export type AssistantPart = z.infer<typeof assistantPart>;

export const assistantFailure = z.enum([
  'key_rejected',
  'no_credit',
  'busy',
  /** The free allowance of the server's own model. It starts again on the next day. */
  'used_up',
  'model_missing',
  'declined',
  'too_long',
  'unreachable',
  'failed',
]);
export type AssistantFailure = z.infer<typeof assistantFailure>;

export const assistantMessage = z.strictObject({
  id: uuid,
  role: z.enum(['user', 'assistant']),
  state: z.enum(['running', 'done', 'stopped', 'failed']),
  parts: z.array(assistantPart),
  failure: assistantFailure.optional(),
  createdAt: z.string(),
});
export type AssistantMessage = z.infer<typeof assistantMessage>;

const summary = z.strictObject({ id: uuid, title: z.string(), updatedAt: z.string() });
export const assistantConversations = z.strictObject({ items: z.array(summary) });
export const assistantConversation = summary.extend({ messages: z.array(assistantMessage) });
export type AssistantConversation = z.infer<typeof assistantConversation>;
export type AssistantConversationSummary = z.infer<typeof summary>;

/** The answer to a question, as server-sent events. */
export const assistantEvent = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('start'),
    conversationId: uuid,
    questionId: uuid,
    answerId: uuid,
  }),
  z.strictObject({ type: z.literal('text'), text: z.string() }),
  z.strictObject({ type: z.literal('tool'), name: z.string() }),
  z.strictObject({ type: z.literal('tool-done'), ok: z.boolean() }),
  z.strictObject({ type: z.literal('change-set'), id: z.string() }),
  z.strictObject({
    type: z.literal('end'),
    state: z.enum(['done', 'stopped', 'failed']),
    failure: assistantFailure.optional(),
  }),
]);
export type AssistantEvent = z.infer<typeof assistantEvent>;

/** Adds an event to what is already shown. The server and every screen use the same rule. */
export function addAssistantEvent(parts: readonly AssistantPart[], event: AssistantEvent) {
  const last = parts.at(-1);
  switch (event.type) {
    case 'text':
      return last?.type === 'text'
        ? [...parts.slice(0, -1), { ...last, text: last.text + event.text }]
        : [...parts, event];
    case 'tool':
      return [...parts, event];
    case 'tool-done': {
      const index = parts.findIndex((part) => part.type === 'tool' && part.ok === undefined);
      return parts.map((part, i) =>
        i === index && part.type === 'tool' ? { ...part, ok: event.ok } : part,
      );
    }
    case 'change-set':
      return [...parts, event];
    default:
      return [...parts];
  }
}
