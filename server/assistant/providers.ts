import type { AssistantFailure, AssistantProvider } from '@tupa/schemas/assistant';
import { checkedEndpoint } from '../ai/endpoint';
import type { Protocol } from './wire';

interface Hosted {
  protocol: Protocol;
  endpoint: string;
  models: string;
  /** The first of these that the key can use is the first choice. */
  prefer: readonly string[];
}
// Models change every few weeks, so people choose from the list that the provider gives.
export const hosted: Record<Exclude<AssistantProvider, 'own'>, Hosted> = {
  anthropic: {
    protocol: 'messages',
    endpoint: 'https://api.anthropic.com/v1/messages',
    models: 'https://api.anthropic.com/v1/models?limit=100',
    prefer: ['claude-opus-5-6'],
  },
  openai: {
    // OpenAI's newer models use tools only through this address, not through chat completions.
    protocol: 'responses',
    endpoint: 'https://api.openai.com/v1/responses',
    models: 'https://api.openai.com/v1/models',
    prefer: ['gpt-6.2-sol', 'gpt-6.1-sol'],
  },
  deepseek: {
    protocol: 'messages',
    endpoint: 'https://api.deepseek.com/anthropic/v1/messages',
    models: 'https://api.deepseek.com/models',
    prefer: ['deepseek-flash'],
  },
};

export class ProviderError extends Error {
  constructor(readonly failure: AssistantFailure) {
    super(failure);
  }
}

export function authorization(provider: AssistantProvider, key: string | undefined) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (provider === 'anthropic') headers['anthropic-version'] = '2023-06-01';
  if (key) {
    if (provider === 'anthropic') headers['x-api-key'] = key;
    else headers.Authorization = 'Bearer ' + key;
  }
  return headers;
}

/** Why a provider refused. Its own words can repeat the request, so they are not passed on. */
export async function refusal(response: Response): Promise<ProviderError> {
  const text = (await response.text().catch(() => '')).slice(0, 4000);
  const { status } = response;
  if (/credit balance|insufficient_quota|insufficient balance/i.test(text) || status === 402)
    return new ProviderError('no_credit');
  if (status === 401 || status === 403) return new ProviderError('key_rejected');
  if (/context_length|prompt is too long|maximum context|context window/i.test(text))
    return new ProviderError('too_long');
  if (status === 413) return new ProviderError('too_long');
  if (status === 404 || /model_not_found/.test(text)) return new ProviderError('model_missing');
  if (status === 429 || status === 529 || status === 503) return new ProviderError('busy');
  return new ProviderError('failed');
}

export async function send(
  transport: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  let response;
  try {
    // A redirect could carry the key to another host. Workers know "manual" but not "error".
    response = await transport(url, { ...init, redirect: 'manual' });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ProviderError('unreachable');
  }
  if (!response.ok || !response.body) throw await refusal(response);
  return response;
}

const names = (list: unknown, field: string) =>
  Array.isArray(list)
    ? list.flatMap((entry: Record<string, unknown> | null) => {
        const name = entry?.[field];
        return typeof name === 'string' && name && name.length <= 200 ? [name] : [];
      })
    : [];

async function get(
  transport: typeof fetch,
  provider: AssistantProvider,
  url: string,
  key?: string,
): Promise<Record<string, unknown>> {
  const response = await send(transport, url, {
    headers: authorization(provider, key),
    signal: AbortSignal.timeout(15_000),
  }).catch((error: unknown) => {
    throw error instanceof ProviderError ? error : new ProviderError('unreachable');
  });
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    throw new ProviderError('unreachable');
  }
}

const chats = /^(gpt-\d|o\d|chat)/;
const others = /audio|realtime|transcribe|tts|image|search|instruct|embedding|codex|live/;

/** Asks a provider what the key can use. This also shows whether the key works at all. */
export async function hostedModels(
  transport: typeof fetch,
  provider: keyof typeof hosted,
  key: string,
) {
  const { data } = await get(transport, provider, hosted[provider].models, key);
  if (provider !== 'openai') return names(data, 'id');
  const list = (Array.isArray(data) ? data : []) as { id?: unknown; created?: unknown }[];
  return names(
    list.toSorted((a, b) => Number(b.created ?? 0) - Number(a.created ?? 0)),
    'id',
  ).filter((id) => chats.test(id) && !others.test(id));
}

/** Finds out what answers at an address: Ollama, or any server that speaks chat completions. */
export async function ownModels(transport: typeof fetch, address: string, key?: string) {
  const base = checkedEndpoint(address).href.replace(/\/+$/, '').replace(/\/v1$/, '');
  try {
    const { models } = await get(transport, 'own', base + '/api/tags', key);
    if (Array.isArray(models))
      return {
        protocol: 'ollama-chat' as const,
        endpoint: base + '/api/chat',
        items: names(models, 'name'),
      };
  } catch (error) {
    if (error instanceof ProviderError && error.failure === 'unreachable') throw error;
  }
  const { data } = await get(transport, 'own', base + '/v1/models', key);
  return {
    protocol: 'chat-completions' as const,
    endpoint: base + '/v1/chat/completions',
    items: names(data, 'id'),
  };
}
