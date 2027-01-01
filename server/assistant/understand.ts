import {
  understandInput,
  type UnderstandInput,
  type UnderstandingState,
  type UnderstandOutput,
} from '@tupa/schemas/understanding';
import type { AssistantTier } from '@tupa/schemas/assistant';
import { chatOutput } from '@tupa/schemas/inference';
import type { z } from 'zod';
import { AIError, streamAI } from '../ai/providers';
import { serviceResult } from '../core/health';
import { Failure, type Platform, type Principal } from '../core/platform';
import { candidates } from './models';
import { currentChoice, readChoice, smallModelFor, type Choice } from './settings';

/** Someone waits with a form open. After this long the answer would only be in the way. */
const longest = 20_000;

interface Reader {
  format: string;
  endpoint: string;
  /** The first that the key can use. */
  models: string[];
}
function readerOf(choice: Choice): Reader {
  const { provider, protocol, endpoint } = choice;
  const models = candidates(choice, 'quick');
  switch (provider) {
    case 'anthropic':
      return { format: 'messages', endpoint, models };
    case 'openai':
      return {
        format: 'chat-completions-strict',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        models,
      };
    case 'deepseek':
      return {
        format: 'chat-completions',
        endpoint: 'https://api.deepseek.com/chat/completions',
        models,
      };
    case 'own':
      return { format: protocol, endpoint, models };
  }
}

/** Nothing to use while there is no key, or after the server's secret changed. */
export const usable = (choice: Choice | undefined): choice is Choice =>
  Boolean(choice && (choice.key || choice.provider === 'own'));

/** A model that runs with the server. One elsewhere would receive words that nobody agreed to send. */
export const localModel = (models: Platform['models']) =>
  models?.list().find(({ requiresApproval, tasks }) => !requiresApproval && tasks.includes('chat'));

/** The person's own choice comes first, then what the server brings along. */
export async function understandingOf(
  platform: Platform,
  user: string,
): Promise<UnderstandingState> {
  const choice = await readChoice(platform, user);
  if (usable(choice)) {
    const { endpoint, models } = readerOf(choice);
    return { reader: { by: 'person', model: models[0]!, host: new URL(endpoint).host } };
  }
  const profile = localModel(platform.models);
  if (profile) return { reader: { by: 'server', model: profile.model } };
  const small = await smallModelFor(platform, user, choice);
  return { reader: small ? { by: 'server', model: small.model, host: small.host } : null };
}

type Asked = z.output<typeof understandInput>;
/**
 * A model writes the fields in the order it is given, and does better when a day comes before what
 * follows from it. JSON from an iPhone has no order, so `required` says what it is.
 */
function inOrder(input: Asked): Asked {
  const { properties, required } = input.schema;
  if (!isObject(properties) || !Array.isArray(required)) return input;
  const sorted = (value: Record<string, z.core.util.JSONType>) => {
    const names = new Set([...required.map(String), ...Object.keys(value)]);
    return Object.fromEntries(
      [...names].flatMap((name) => (Object.hasOwn(value, name) ? [[name, value[name]!]] : [])),
    );
  };
  return {
    ...input,
    schema: { ...input.schema, properties: sorted(properties) },
    examples: input.examples.map(({ text, value }) => ({ text, value: sorted(value) })),
  };
}
const conversation = ({ text, examples }: Asked) => [
  ...examples.flatMap((example) => [
    { role: 'user' as const, content: example.text },
    { role: 'assistant' as const, content: JSON.stringify(example.value) },
  ]),
  { role: 'user' as const, content: text },
];

const isObject = (value: unknown): value is UnderstandOutput['value'] =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function askOwn(
  platform: Platform,
  choice: Choice,
  input: Asked,
  signal: AbortSignal,
  current: () => Promise<boolean>,
) {
  const { format, endpoint, models } = readerOf(choice);
  const transport = platform.assistantFetch ?? fetch;
  for (const [index, model] of models.entries())
    try {
      if (!(await current())) throw new Failure(409, 'settings_changed');
      const events = streamAI(
        { provider: format, endpoint, model },
        {
          system: input.instructions,
          messages: conversation(input),
          // Room for a few thoughts. The answer itself is short.
          maxTokens: 4000,
          output: { name: 'answer', schema: input.schema, parse: (value) => value },
          ...(choice.provider === 'anthropic' || choice.provider === 'openai'
            ? { effort: 'low' as const }
            : {}),
        },
        {
          signal,
          credentials: { apiKey: choice.key },
          approvedEndpoint: endpoint,
          // A redirect could carry the key to another host. Workers know "manual" but not "error".
          fetch: (url, init) => transport(url, { ...init, redirect: 'manual' }),
        },
      );
      for await (const event of events) if (event.type === 'structured') return event.value;
      return undefined;
    } catch (error) {
      const missing = error instanceof AIError && [400, 403, 404].includes(error.status ?? 0);
      if (!missing || index === models.length - 1) throw error;
    }
}

async function askServer(platform: Platform, input: Asked, signal: AbortSignal) {
  const profile = localModel(platform.models);
  if (!profile)
    return platform.smallModel!.read(
      {
        messages: [{ role: 'system', content: input.instructions }, ...conversation(input)],
        schema: input.schema,
        maxTokens: 500,
      },
      signal,
    );
  const { output } = await platform.models!.invoke(
    {
      version: 1,
      model: profile.id,
      task: 'chat',
      input: {
        system: input.instructions,
        messages: conversation(input),
        maxTokens: 500,
        schema: input.schema,
      },
    },
    signal,
  );
  return JSON.parse(chatOutput.parse(output).text) as unknown;
}

/** Nothing of it is saved or logged. */
export async function understand(
  platform: Platform,
  p: Principal,
  raw: UnderstandInput,
  leaves: AbortSignal,
): Promise<UnderstandOutput> {
  const user = p.user;
  const input = inOrder(understandInput.parse(raw));
  const choice = await readChoice(platform, user);
  const own = choice && usable(choice) ? choice : undefined;
  const small = await smallModelFor(platform, user, choice);
  if (!own && !localModel(platform.models) && !small) throw new Failure(409, 'understanding_off');
  const signal = AbortSignal.any([leaves, AbortSignal.timeout(longest)]);
  let value;
  try {
    value = own
      ? await askOwn(platform, own, input, signal, () => currentChoice(platform, p, own))
      : await askServer(platform, input, signal);
  } catch (error) {
    if (!own && !leaves.aborted) serviceResult(platform, 'model', false);
    if (error instanceof Failure && error.message === 'settings_changed') throw error;
    // The provider's words can repeat the request, so they are not passed on.
    throw new Failure(502, 'understanding_failed');
  }
  if (!own && !leaves.aborted) serviceResult(platform, 'model', isObject(value));
  if (!isObject(value)) throw new Failure(502, 'understanding_failed');
  return { value, by: own ? 'person' : 'server' };
}

const depth = `Decide how much thinking the last message to an assistant for personal records needs. Write JSON only.
deep: true only to plan or rework something large, such as a whole trip or several days, to compare many options, or to draw conclusions from many records. A follow-up to such work, such as "make it slower", is deep too.
deep: false for everything else, such as a question about one record, adding or changing a few things, or small talk.`;

/** Large plans get a stronger model. A person who chose one model for both never waits for this. */
export async function tierOf(
  platform: Platform,
  choice: Choice,
  { text, before }: { text: string; before: string | undefined },
  leaves: AbortSignal,
  current: () => Promise<boolean>,
): Promise<AssistantTier> {
  if (candidates(choice, 'deep')[0] === candidates(choice, 'daily')[0]) return 'daily';
  try {
    const value = await askOwn(
      platform,
      choice,
      understandInput.parse({
        text: [...(before ? [`Before: ${before.slice(0, 600)}`] : []), text.slice(0, 1200)].join(
          '\n\nLast message: ',
        ),
        instructions: depth,
        schema: {
          type: 'object',
          properties: { deep: { type: 'boolean' } },
          required: ['deep'],
          additionalProperties: false,
        },
      }),
      AbortSignal.any([leaves, AbortSignal.timeout(5000)]),
      current,
    );
    return isObject(value) && value.deep === true ? 'deep' : 'daily';
  } catch {
    return 'daily';
  }
}
