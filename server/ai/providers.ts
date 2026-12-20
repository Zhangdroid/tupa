import type { CloudRecord } from '@tupa/schemas';

type JsonObject = Record<string, unknown>;

export type AIProviderConfig =
  | { provider: 'mock' }
  | { provider: 'openai' | 'anthropic'; model: string }
  | { provider: 'openai-compatible'; model: string; baseUrl: string }
  | { provider: 'deepseek' | 'ollama'; model: string; baseUrl?: string };

export interface AICredentials {
  apiKey?: string;
}

export interface AITool {
  name: string;
  description: string;
  schema: JsonObject;
}

export interface AIToolCall {
  id: string;
  name: string;
  arguments: JsonObject;
}

export interface AIUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AIRequest {
  system?: string;
  messages: readonly { role: 'user' | 'assistant'; content: string }[];
  maxTokens: number;
  tools?: readonly AITool[];
  output?: { name: string; schema: JsonObject; parse: (value: unknown) => unknown };
}

export type AIEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; call: AIToolCall }
  | { type: 'structured'; value: unknown }
  | { type: 'usage'; usage: AIUsage }
  | { type: 'finish'; reason: string };

export interface AIExecution {
  credentials?: AICredentials;
  approvedEndpoint?: string;
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
  mock?: { text?: string; toolCalls?: readonly AIToolCall[]; usage?: AIUsage };
}

export class AIError extends Error {
  constructor(
    readonly code: string,
    readonly status?: number,
  ) {
    super(code);
  }
}

type NetworkConfig = Exclude<AIProviderConfig, { provider: 'mock' }>;

const endpoints = {
  openai: ['https://api.openai.com/v1', '/chat/completions'],
  anthropic: ['https://api.anthropic.com/v1', '/messages'],
  'openai-compatible': ['', '/chat/completions'],
  deepseek: ['https://api.deepseek.com', '/chat/completions'],
  ollama: ['http://127.0.0.1:11434', '/api/chat'],
} as const;

const isLoopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

export function aiEndpoint(config: AIProviderConfig): string | undefined {
  if (config.provider === 'mock') return;
  const [baseUrl, path] = endpoints[config.provider];
  let url: URL;
  try {
    url = new URL(('baseUrl' in config ? config.baseUrl : undefined) ?? baseUrl);
  } catch {
    throw new AIError('invalid_config');
  }
  const local =
    (config.provider === 'ollama' || config.provider === 'openai-compatible') &&
    url.protocol === 'http:' &&
    isLoopback(url);
  if (
    (!local && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.href.includes('?') ||
    url.href.includes('#')
  )
    throw new AIError('invalid_config');
  url.pathname = url.pathname.replace(/\/+$/, '') + path;
  return url.href;
}

function providerBody(config: NetworkConfig, request: AIRequest) {
  const { messages, system, maxTokens, output, tools = [] } = request;
  const base = { model: config.model, stream: true };
  if (config.provider === 'anthropic') {
    return {
      ...base,
      messages,
      system,
      max_tokens: maxTokens,
      ...(tools.length
        ? {
            tools: tools.map(({ name, description, schema }) => ({
              name,
              description,
              input_schema: schema,
            })),
          }
        : {}),
      ...(output
        ? { output_config: { format: { type: 'json_schema', schema: output.schema } } }
        : {}),
    };
  }
  const chatMessages: { role: string; content: string }[] = system
    ? [{ role: 'system', content: system }, ...messages]
    : [...messages];
  const body = {
    ...base,
    messages: chatMessages,
    ...(tools.length
      ? {
          tools: tools.map(({ name, description, schema }) => ({
            type: 'function',
            function: { name, description, parameters: schema },
          })),
        }
      : {}),
  };
  if (config.provider === 'ollama') {
    return {
      ...body,
      options: { num_predict: maxTokens },
      ...(output ? { format: output.schema } : {}),
    };
  }
  const chat = { ...body, stream_options: { include_usage: true } };
  if (config.provider === 'deepseek' || config.provider === 'openai-compatible') {
    if (output)
      chatMessages.unshift({
        role: 'system',
        content: 'Return a JSON object that follows this schema: ' + JSON.stringify(output.schema),
      });
    return {
      ...chat,
      max_tokens: maxTokens,
      ...(output ? { response_format: { type: 'json_object' } } : {}),
    };
  }
  return {
    ...chat,
    max_completion_tokens: maxTokens,
    ...(output
      ? {
          response_format: {
            type: 'json_schema',
            json_schema: { name: output.name, schema: output.schema, strict: true },
          },
        }
      : {}),
  };
}

function object(value: unknown): JsonObject | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value))
    return value as JsonObject;
}

const string = (value: unknown) => (typeof value === 'string' ? value : undefined);
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function providerObject(text: string): JsonObject {
  try {
    const value = object(JSON.parse(text));
    if (value) return value;
  } catch {
    // Provider responses may include sensitive request details.
  }
  throw new AIError('invalid_provider_response');
}

async function* frames(body: ReadableStream<Uint8Array>, sse: boolean): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = [];
  let done = false;
  try {
    while (!done) {
      const chunk = await reader.read();
      done = chunk.done;
      buffer += done ? decoder.decode() + '\n' : decoder.decode(chunk.value, { stream: true });
      const available = !done && buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer;
      let start = 0;
      for (const match of available.matchAll(/\r\n|\r|\n/g)) {
        const line = available.slice(start, match.index);
        start = match.index + match[0].length;
        if (!sse) {
          if (line.trim()) yield line;
        } else if (!line) {
          if (data.length) yield data.join('\n');
          data = [];
        } else if (line === 'data' || line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''));
        }
      }
      buffer = buffer.slice(start);
    }
    if (data.length) yield data.join('\n');
  } finally {
    if (!done) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

interface PendingTool {
  id?: string | undefined;
  name?: string | undefined;
  args?: JsonObject | undefined;
  partial: string;
}

class StreamState {
  tools = new Map<number, PendingTool>();
  input?: number | undefined;
  output?: number | undefined;
  total?: number | undefined;
  finish?: string | undefined;
  done = false;

  tool(index: number): PendingTool {
    const existing = this.tools.get(index);
    if (existing) return existing;
    const entry = { partial: '' };
    this.tools.set(index, entry);
    return entry;
  }
}

function chatTools(state: StreamState, calls: unknown, ollama: boolean) {
  for (const value of array(calls)) {
    const call = object(value);
    const fn = object(call?.function);
    if (!fn) throw new AIError('invalid_provider_response');
    const index = ollama
      ? (count(fn.index) ?? count(call?.index) ?? state.tools.size)
      : count(call?.index);
    if (index === undefined) throw new AIError('invalid_provider_response');
    const tool = state.tool(index);
    tool.id ??= string(call?.id) ?? (ollama ? 'tool_' + index : undefined);
    tool.name ??= string(fn.name);
    tool.args ??= object(fn.arguments);
    tool.partial += string(fn.arguments) ?? '';
  }
}

function chatChunk(state: StreamState, value: JsonObject, ollama: boolean): string | undefined {
  if (ollama) {
    const message = object(value.message);
    chatTools(state, message?.tool_calls, true);
    if (value.done === true) {
      state.done = true;
      state.finish = string(value.done_reason);
      state.input = count(value.prompt_eval_count);
      state.output = count(value.eval_count);
    }
    return string(message?.content);
  }
  const usage = object(value.usage);
  state.input = count(usage?.prompt_tokens) ?? state.input;
  state.output = count(usage?.completion_tokens) ?? state.output;
  state.total = count(usage?.total_tokens) ?? state.total;
  const choice = object(array(value.choices)[0]);
  const delta = object(choice?.delta);
  state.finish = string(choice?.finish_reason) ?? state.finish;
  chatTools(state, delta?.tool_calls, false);
  return string(delta?.content);
}

function anthropicChunk(state: StreamState, value: JsonObject): string | undefined {
  switch (value.type) {
    case 'message_start': {
      const usage = object(object(value.message)?.usage);
      const input = count(usage?.input_tokens);
      if (input !== undefined) {
        state.input =
          input +
          (count(usage?.cache_creation_input_tokens) ?? 0) +
          (count(usage?.cache_read_input_tokens) ?? 0);
      }
      state.output = count(usage?.output_tokens);
      return;
    }
    case 'message_delta':
      state.output = count(object(value.usage)?.output_tokens) ?? state.output;
      state.finish = string(object(value.delta)?.stop_reason) ?? state.finish;
      return;
    case 'message_stop':
      state.done = true;
      return;
    case 'content_block_start': {
      const block = object(value.content_block);
      if (block?.type === 'text') return string(block.text);
      if (block?.type === 'tool_use') {
        const index = count(value.index);
        if (index === undefined) throw new AIError('invalid_provider_response');
        Object.assign(state.tool(index), {
          id: string(block.id),
          name: string(block.name),
          args: object(block.input),
        });
      }
      return;
    }
    case 'content_block_delta': {
      const delta = object(value.delta);
      if (delta?.type === 'text_delta') return string(delta.text);
      if (delta?.type === 'input_json_delta') {
        const index = count(value.index);
        const tool = index === undefined ? undefined : state.tools.get(index);
        if (!tool) throw new AIError('invalid_provider_response');
        tool.partial += string(delta.partial_json) ?? '';
      }
      return;
    }
    default:
      return;
  }
}

function* finalEvents(
  request: AIRequest,
  text: string,
  calls: readonly AIToolCall[],
  usage: AIUsage | undefined,
  reason?: string,
): Generator<AIEvent> {
  if (
    calls.some(
      (call) =>
        !call.id ||
        !object(call.arguments) ||
        !request.tools?.some((tool) => tool.name === call.name),
    )
  ) {
    throw new AIError('invalid_provider_response');
  }
  for (const call of calls) yield { type: 'tool_call', call };
  if (request.output && !calls.length) {
    try {
      if (reason === 'length' || reason === 'max_tokens')
        throw new AIError('invalid_structured_output');
      yield { type: 'structured', value: request.output.parse(JSON.parse(text)) };
    } catch {
      throw new AIError('invalid_structured_output');
    }
  }
  if (usage) yield { type: 'usage', usage };
  yield { type: 'finish', reason: reason ?? (calls.length ? 'tool_calls' : 'stop') };
}

export async function* streamAI(
  config: AIProviderConfig,
  request: AIRequest,
  execution: AIExecution = {},
): AsyncGenerator<AIEvent> {
  execution.signal?.throwIfAborted();
  if (!Number.isSafeInteger(request.maxTokens) || request.maxTokens < 1)
    throw new AIError('invalid_config');
  if (config.provider === 'mock') {
    const { text = '', toolCalls = [], usage } = execution.mock ?? {};
    if (text) yield { type: 'text', text };
    yield* finalEvents(request, text, toolCalls, usage);
    return;
  }

  const endpoint = aiEndpoint(config);
  if (!endpoint || !config.model.trim()) throw new AIError('invalid_config');
  const ollama = config.provider === 'ollama';
  const onDevice =
    (ollama || config.provider === 'openai-compatible') && isLoopback(new URL(endpoint));
  if (!onDevice && execution.approvedEndpoint !== endpoint) {
    throw new AIError('remote_approval_required');
  }
  const apiKey = execution.credentials?.apiKey;
  if (!ollama && !onDevice && !apiKey) throw new AIError('credentials_required');
  const headers = new Headers({ 'content-type': 'application/json' });
  const anthropic = config.provider === 'anthropic';
  if (anthropic) headers.set('anthropic-version', '2023-06-01');
  if (apiKey) {
    try {
      headers.set(
        anthropic ? 'x-api-key' : 'authorization',
        anthropic ? apiKey : 'Bearer ' + apiKey,
      );
    } catch {
      throw new AIError('invalid_config');
    }
  }
  const body = JSON.stringify(providerBody(config, request));
  let response: Response;
  try {
    const send = execution.fetch ?? globalThis.fetch;
    response = await send(endpoint, {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      credentials: 'omit',
      ...(execution.signal ? { signal: execution.signal } : {}),
    });
  } catch {
    execution.signal?.throwIfAborted();
    throw new AIError('provider_unavailable');
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new AIError('provider_unavailable', response.status);
  }

  const state = new StreamState();
  let outputText = '';
  try {
    for await (const frame of frames(response.body, !ollama)) {
      execution.signal?.throwIfAborted();
      if (!anthropic && !ollama && frame.trim() === '[DONE]') {
        state.done = true;
        break;
      }
      const value = providerObject(frame);
      if (value.error || value.type === 'error') throw new AIError('provider_stream_error');
      const text = anthropic ? anthropicChunk(state, value) : chatChunk(state, value, ollama);
      if (text) {
        if (request.output) outputText += text;
        yield { type: 'text', text };
      }
      if (state.done) break;
    }
  } catch (error) {
    execution.signal?.throwIfAborted();
    if (error instanceof AIError) throw error;
    throw new AIError('provider_stream_error');
  }
  if (!state.done) throw new AIError('invalid_provider_response');

  const calls = [...state.tools]
    .sort(([left], [right]) => left - right)
    .map(([, tool]) => ({
      id: tool.id ?? '',
      name: tool.name ?? '',
      arguments: tool.partial ? providerObject(tool.partial) : (tool.args ?? {}),
    }));
  const { input, output, total, finish } = state;
  const usage =
    input !== undefined && output !== undefined
      ? { inputTokens: input, outputTokens: output, totalTokens: total ?? input + output }
      : undefined;
  yield* finalEvents(request, outputText, calls, usage, finish);
}

export interface GroundingScope {
  zoneId: string;
  limit?: number;
}

export interface GroundedCitation {
  recordId: string;
  type: string;
  excerpt: string;
}

export interface GroundedAnswer {
  answer: string;
  citations: readonly GroundedCitation[];
}

const groundingFields = ['title', 'name', 'subject', 'content'] as const;
const excerptLength = 280;
const terms = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function retrieveGroundedContext(
  question: string,
  authorizedRecords: readonly CloudRecord[],
  scope: GroundingScope,
): GroundedCitation[] {
  const query = new Set(terms(question.slice(0, 2048)));
  if (!scope.zoneId || !query.size) return [];
  const limit = Math.min(Math.max(scope.limit ?? 5, 0), 20);
  const matches = authorizedRecords.flatMap((record) => {
    if (record.deleted || record.zoneId !== scope.zoneId) return [];
    const excerpt = groundingFields
      .map((field) => record.payload[field])
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.slice(0, excerptLength).trim())
      .filter(Boolean)
      .join(' — ')
      .slice(0, excerptLength);
    const score = [...new Set(terms(excerpt))].filter((term) => query.has(term)).length;
    return score ? [{ citation: { recordId: record.id, type: record.type, excerpt }, score }] : [];
  });
  matches.sort(
    (left, right) =>
      right.score - left.score || left.citation.recordId.localeCompare(right.citation.recordId),
  );
  return matches.slice(0, limit).map(({ citation }) => citation);
}

export function mockGroundedAnswer(
  question: string,
  authorizedRecords: readonly CloudRecord[],
  scope: GroundingScope,
): GroundedAnswer {
  const citations = retrieveGroundedContext(question, authorizedRecords, scope);
  return { answer: citations.map(({ excerpt }) => excerpt).join('\n'), citations };
}
