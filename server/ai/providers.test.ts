import type { CloudRecord } from '@tupa/schemas';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  aiEndpoint,
  mockGroundedAnswer,
  streamAI,
  type AIEvent,
  type AIProviderConfig,
  type AIRequest,
} from './providers';

const request: AIRequest = {
  messages: [{ role: 'user', content: 'Find Osaka.' }],
  maxTokens: 50,
  tools: [{ name: 'lookup', description: 'Look up a city.', schema: { type: 'object' } }],
};
const structured: AIRequest = {
  ...request,
  output: {
    name: 'answer',
    schema: {
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city'],
      additionalProperties: false,
    },
    parse(value) {
      if (
        !value ||
        typeof value !== 'object' ||
        !('city' in value) ||
        typeof value.city !== 'string'
      ) {
        throw new Error('Unexpected city.');
      }
      return value;
    },
  },
};

function response(text: string): Response {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += 7)
          controller.enqueue(bytes.slice(offset, offset + 7));
        controller.close();
      },
    }),
  );
}

const sse = (...events: unknown[]) =>
  events.map((event) => 'data: ' + JSON.stringify(event) + '\r\n\r\n').join('');
const done = 'data: [DONE]\r\n\r\n';

async function collect(events: AsyncIterable<AIEvent>): Promise<AIEvent[]> {
  const result: AIEvent[] = [];
  for await (const event of events) result.push(event);
  return result;
}

function fake(text: string) {
  return vi.fn<typeof globalThis.fetch>(async () => response(text));
}

const openAI = { provider: 'openai', model: 'model' } satisfies AIProviderConfig;
const auth = (config: AIProviderConfig) => ({
  approvedEndpoint: aiEndpoint(config)!,
  credentials: { apiKey: 'user-key' },
});

describe('streamAI', () => {
  it('assembles OpenAI SSE text, tool argument fragments, and final usage', async () => {
    const fetch = fake(
      ': heartbeat\r\n\r\n' +
        'data: {"choices":\r\ndata: [{"delta":{"content":"大阪"}}]}\r\n\r\n' +
        sse(
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: 'call1', function: { name: 'lookup', arguments: '{"city":' } },
                  ],
                },
              },
            ],
          },
          {
            choices: [
              {
                delta: { tool_calls: [{ index: 0, function: { arguments: '"Osaka"}' } }] },
                finish_reason: 'tool_calls',
              },
            ],
          },
          { choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } },
        ) +
        done,
    );
    await expect(collect(streamAI(openAI, request, { ...auth(openAI), fetch }))).resolves.toEqual([
      { type: 'text', text: '大阪' },
      { type: 'tool_call', call: { id: 'call1', name: 'lookup', arguments: { city: 'Osaka' } } },
      { type: 'usage', usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15 } },
      { type: 'finish', reason: 'tool_calls' },
    ]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer user-key');
    expect(JSON.parse(init?.body as string)).toMatchObject({
      max_completion_tokens: 50,
      stream_options: { include_usage: true },
      tools: [{ type: 'function', function: { name: 'lookup' } }],
    });
  });

  it('reads Anthropic tool input deltas and includes cached input tokens', async () => {
    const config = { provider: 'anthropic', model: 'model' } satisfies AIProviderConfig;
    const fetch = fake(
      sse(
        {
          type: 'message_start',
          message: { usage: { input_tokens: 3, cache_read_input_tokens: 5 } },
        },
        {
          type: 'content_block_start',
          index: 1,
          content_block: { type: 'tool_use', id: 'toolu1', name: 'lookup', input: {} },
        },
        {
          type: 'content_block_delta',
          index: 1,
          delta: { type: 'input_json_delta', partial_json: '{"city":"Osaka"}' },
        },
        { type: 'content_block_stop', index: 1 },
        { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 2 } },
        { type: 'message_stop' },
      ),
    );
    await expect(
      collect(streamAI(config, structured, { ...auth(config), fetch })),
    ).resolves.toEqual([
      { type: 'tool_call', call: { id: 'toolu1', name: 'lookup', arguments: { city: 'Osaka' } } },
      { type: 'usage', usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10 } },
      { type: 'finish', reason: 'tool_use' },
    ]);
    const [, init] = fetch.mock.calls[0]!;
    expect(new Headers(init?.headers).get('x-api-key')).toBe('user-key');
    expect(JSON.parse(init?.body as string)).toMatchObject({
      output_config: { format: { type: 'json_schema', schema: structured.output?.schema } },
      tools: [{ name: 'lookup', input_schema: { type: 'object' } }],
    });
  });

  it('validates JSON mode output for a DeepSeek-compatible endpoint', async () => {
    const config = {
      provider: 'deepseek',
      model: 'model',
      baseUrl: 'https://ai.example/v1/',
    } satisfies AIProviderConfig;
    const fetch = fake(
      sse({ choices: [{ delta: { content: '{"city":"Osaka"}' }, finish_reason: 'stop' }] }) + done,
    );
    await expect(
      collect(streamAI(config, structured, { ...auth(config), fetch })),
    ).resolves.toEqual([
      { type: 'text', text: '{"city":"Osaka"}' },
      { type: 'structured', value: { city: 'Osaka' } },
      { type: 'finish', reason: 'stop' },
    ]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://ai.example/v1/chat/completions');
    expect(JSON.parse(init?.body as string)).toMatchObject({
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: expect.stringContaining('JSON object') },
        ...request.messages,
      ],
    });
  });

  it('uses an explicit loopback OpenAI-compatible base URL without cloud credentials', async () => {
    const config = {
      provider: 'openai-compatible',
      model: 'local',
      baseUrl: 'http://127.0.0.1:8000/v1',
    } satisfies AIProviderConfig;
    const fetch = fake(
      sse({ choices: [{ delta: { content: 'test' }, finish_reason: 'stop' }] }) + done,
    );
    const events = await collect(streamAI(config, request, { fetch }));
    expect(events[0]).toEqual({ type: 'text', text: 'test' });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:8000/v1/chat/completions');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(() => aiEndpoint({ ...config, baseUrl: 'http://ai.example/v1' })).toThrow();
  });

  it('reads Ollama NDJSON on loopback without credentials or remote approval', async () => {
    const fetch = fake(
      [
        { message: { content: '{"city":' }, done: false },
        { message: { content: '"Osaka"}' }, done: false },
        { done: true, done_reason: 'stop', prompt_eval_count: 2, eval_count: 7 },
      ]
        .map((event) => JSON.stringify(event))
        .join('\n'),
    );
    await expect(
      collect(streamAI({ provider: 'ollama', model: 'local' }, structured, { fetch })),
    ).resolves.toEqual([
      { type: 'text', text: '{"city":' },
      { type: 'text', text: '"Osaka"}' },
      { type: 'structured', value: { city: 'Osaka' } },
      { type: 'usage', usage: { inputTokens: 2, outputTokens: 7, totalTokens: 9 } },
      { type: 'finish', reason: 'stop' },
    ]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:11434/api/chat');
    expect(new Headers(init?.headers).get('authorization')).toBeNull();
    expect(JSON.parse(init?.body as string)).toMatchObject({ format: structured.output?.schema });
  });

  it('blocks missing or mismatched approval before sending prompts or keys', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const configs: AIProviderConfig[] = [
      openAI,
      { provider: 'ollama', model: 'model', baseUrl: 'https://ai.example' },
    ];
    for (const config of configs) {
      await expect(
        collect(
          streamAI(config, request, {
            ...auth(config),
            approvedEndpoint: 'https://other.example/api',
            fetch,
          }),
        ),
      ).rejects.toMatchObject({ code: 'remote_approval_required' });
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(() =>
      aiEndpoint({ provider: 'deepseek', model: 'model', baseUrl: 'https://secret@ai.example' }),
    ).toThrow('invalid_config');
    expect(() =>
      aiEndpoint({ provider: 'ollama', model: 'model', baseUrl: 'http://ai.example' }),
    ).toThrow('invalid_config');
  });

  it('surfaces remote failures without retrying or substituting a provider', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response('sensitive provider details', { status: 429 }),
    );
    await expect(
      collect(streamAI(openAI, request, { ...auth(openAI), fetch })),
    ).rejects.toMatchObject({ message: 'provider_unavailable', status: 429 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects truncated streams, malformed structured output, and undeclared tool calls', async () => {
    const fetch = fake(sse({ choices: [{ delta: { content: 'partial' } }] }));
    await expect(
      collect(streamAI(openAI, request, { ...auth(openAI), fetch })),
    ).rejects.toMatchObject({ code: 'invalid_provider_response' });
    await expect(
      collect(streamAI({ provider: 'mock' }, structured, { mock: { text: '{"city":7}' }, fetch })),
    ).rejects.toMatchObject({ code: 'invalid_structured_output' });
    await expect(
      collect(
        streamAI({ provider: 'mock' }, request, {
          mock: { toolCalls: [{ id: 'x', name: 'delete', arguments: {} }] },
          fetch,
        }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_provider_response' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

function note(id: string, zoneId: string, title: string, deleted = false): CloudRecord {
  return {
    id,
    zoneId,
    type: 'tupa.note',
    schemaVersion: 1,
    createdAt: '',
    updatedAt: '',
    updatedBy: '',
    clocks: {},
    deleted,
    payload: { title },
  };
}

it('cites matching live records in the requested zone', () => {
  const records = [
    note('other', 'outside', 'Osaka outside'),
    note('deleted', 'zone', 'Osaka deleted', true),
    note('unrelated', 'zone', 'Tokyo'),
    note('matching', 'zone', 'Osaka booking'),
    note('second', 'zone', 'Osaka photos'),
  ];
  expect(mockGroundedAnswer('Find Osaka.', records, { zoneId: 'zone', limit: 1 })).toEqual({
    answer: 'Osaka booking',
    citations: [{ recordId: 'matching', type: 'tupa.note', excerpt: 'Osaka booking' }],
  });
  expect(mockGroundedAnswer('Find Osaka.', records, { zoneId: 'missing' })).toEqual({
    answer: '',
    citations: [],
  });
});
