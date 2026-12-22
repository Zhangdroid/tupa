import { frames, type AIToolCall } from '../ai/providers';

/**
 * How a conversation with tools looks on the wire. A provider wants its own answer back unchanged
 * while the model works with tools, so every wire keeps what it received as opaque `items`.
 */
export type Item = Record<string, unknown>;
export type Protocol = 'messages' | 'responses' | 'chat-completions' | 'ollama-chat';
export const protocols: readonly Protocol[] = [
  'messages',
  'responses',
  'chat-completions',
  'ollama-chat',
];

export interface WireTool {
  name: string;
  description: string;
  schema: Item;
}
export interface WireRequest {
  model: string;
  system: string;
  tools: readonly WireTool[];
  items: readonly Item[];
  /** Fixed words come first, so a provider can reuse what it already read. */
  cache?: boolean;
  /** Turns thinking off where earlier answers came without the thoughts the provider wants back. */
  plain?: boolean;
}
export interface WireResult {
  call: AIToolCall;
  text: string;
  ok: boolean;
}
export interface WireAnswer {
  items: Item[];
  calls: AIToolCall[];
  stop: 'end' | 'tools' | 'length' | 'declined';
}

interface Wire {
  body(request: WireRequest): Item;
  said(role: 'user' | 'assistant', text: string): Item;
  results(results: readonly WireResult[]): Item[];
  read(body: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<WireAnswer>;
}

export class WireError extends Error {}

const object = (value: unknown): Item =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Item) : {};
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const string = (value: unknown) => (typeof value === 'string' ? value : '');

function parse(text: string): Item {
  try {
    return object(JSON.parse(text));
  } catch {
    // The text may hold personal content, so it is not part of the error.
    throw new WireError('invalid_answer');
  }
}
/** A model can write arguments that are not JSON. It then hears that its call failed. */
function argumentsOf(text: string): Item {
  try {
    return object(JSON.parse(text || '{}'));
  } catch {
    return { invalid: text.slice(0, 200) };
  }
}

const messages: Wire = {
  body: ({ model, system, tools, items, cache, plain }) => ({
    model,
    stream: true,
    max_tokens: 32_000,
    system,
    messages: items,
    tools: tools.map(({ name, description, schema }) => ({
      name,
      description,
      input_schema: schema,
    })),
    ...(cache ? { cache_control: { type: 'ephemeral' } } : {}),
    ...(plain ? { thinking: { type: 'disabled' } } : {}),
  }),
  said: (role, text) => ({ role, content: text }),
  results: (results) => [
    {
      role: 'user',
      content: results.map(({ call, text, ok }) => ({
        type: 'tool_result',
        tool_use_id: call.id,
        content: text,
        ...(ok ? {} : { is_error: true }),
      })),
    },
  ],
  async read(body, onText) {
    const blocks: Item[] = [];
    const inputs = new Map<number, string>();
    let reason = '';
    let finished = false;
    for await (const frame of frames(body, true)) {
      const event = parse(frame);
      const index = Number(event.index);
      if (event.type === 'error') throw new WireError('interrupted');
      if (event.type === 'content_block_start') {
        const block = { ...object(event.content_block) };
        blocks[index] = block;
        if (block.type === 'text' && block.text) onText(string(block.text));
      } else if (event.type === 'content_block_delta') {
        const block = blocks[index];
        const delta = object(event.delta);
        if (!block) throw new WireError('invalid_answer');
        if (delta.type === 'text_delta') {
          block.text = string(block.text) + string(delta.text);
          onText(string(delta.text));
        } else if (delta.type === 'thinking_delta')
          block.thinking = string(block.thinking) + string(delta.thinking);
        else if (delta.type === 'signature_delta')
          block.signature = string(block.signature) + string(delta.signature);
        else if (delta.type === 'input_json_delta')
          inputs.set(index, (inputs.get(index) ?? '') + string(delta.partial_json));
      } else if (event.type === 'message_delta')
        reason = string(object(event.delta).stop_reason) || reason;
      else if (event.type === 'message_stop') finished = true;
    }
    if (!finished) throw new WireError('interrupted');
    for (const [index, text] of inputs) blocks[index]!.input = argumentsOf(text);
    // Calls are complete only when the model stopped to wait for them.
    const calls =
      reason === 'tool_use'
        ? blocks
            .filter((block) => block.type === 'tool_use')
            .map((block) => ({
              id: string(block.id),
              name: string(block.name),
              arguments: object(block.input),
            }))
        : [];
    return {
      items: blocks.length
        ? [{ role: 'assistant', content: blocks.filter((b) => b.type !== 'text' || b.text) }]
        : [],
      calls,
      stop: calls.length
        ? 'tools'
        : reason === 'refusal'
          ? 'declined'
          : reason === 'max_tokens' || reason === 'model_context_window_exceeded'
            ? 'length'
            : 'end',
    };
  },
};

const responses: Wire = {
  body: ({ model, system, tools, items }) => ({
    model,
    stream: true,
    // Keep nothing at the provider. Its thoughts travel with the conversation, encrypted.
    store: false,
    include: ['reasoning.encrypted_content'],
    instructions: system,
    input: items,
    tools: tools.map(({ name, description, schema }) => ({
      type: 'function',
      name,
      description,
      parameters: schema,
      strict: false,
    })),
  }),
  said: (role, content) => ({ role, content }),
  results: (results) =>
    results.map(({ call, text }) => ({
      type: 'function_call_output',
      call_id: call.id,
      output: text,
    })),
  async read(body, onText) {
    const items: Item[] = [];
    let stop: WireAnswer['stop'] | undefined;
    let declined = false;
    for await (const frame of frames(body, true)) {
      if (frame.trim() === '[DONE]') break;
      const event = parse(frame);
      switch (event.type) {
        case 'response.output_text.delta':
          onText(string(event.delta));
          break;
        case 'response.refusal.delta':
          declined = true;
          break;
        case 'response.output_item.done':
          items.push(object(event.item));
          break;
        case 'response.completed':
          stop = 'end';
          break;
        case 'response.incomplete': {
          const { reason } = object(object(event.response).incomplete_details);
          stop = reason === 'content_filter' ? 'declined' : 'length';
          break;
        }
        case 'response.failed':
        case 'error':
          throw new WireError('interrupted');
      }
    }
    if (!stop) throw new WireError('interrupted');
    const calls =
      stop === 'end'
        ? items
            .filter((item) => item.type === 'function_call')
            .map((item) => ({
              id: string(item.call_id),
              name: string(item.name),
              arguments: argumentsOf(string(item.arguments)),
            }))
        : [];
    return { items, calls, stop: calls.length ? 'tools' : declined ? 'declined' : stop };
  },
};

/** Servers for local models. Ollama has a form of its own, which can also set the memory it uses. */
const chat = (ollama: boolean): Wire => ({
  body: ({ model, system, tools, items }) => ({
    model,
    stream: true,
    messages: [{ role: 'system', content: system }, ...items],
    tools: tools.map(({ name, description, schema }) => ({
      type: 'function',
      function: { name, description, parameters: schema },
    })),
    // Without this, Ollama may cut off the start of the conversation without a word.
    ...(ollama ? { options: { num_ctx: 16_384 } } : {}),
  }),
  said: (role, content) => ({ role, content }),
  results: (results) =>
    results.map(({ call, text }) => ({
      role: 'tool',
      content: text,
      ...(ollama ? { tool_name: call.name } : { tool_call_id: call.id }),
    })),
  async read(body, onText) {
    const thoughts: Record<string, string> = {};
    const pending = new Map<number, { id: string; name: string; text: string; args?: Item }>();
    let content = '';
    let reason = '';
    let finished = false;
    for await (const frame of frames(body, !ollama)) {
      if (frame.trim() === '[DONE]') {
        finished = true;
        break;
      }
      const value = parse(frame);
      if (value.error) throw new WireError('interrupted');
      const choice = object(array(value.choices)[0]);
      const delta = object(ollama ? value.message : choice.delta);
      const text = string(delta.content);
      if (text) {
        content += text;
        onText(text);
      }
      for (const name of ['reasoning_content', 'reasoning', 'thinking'])
        if (string(delta[name])) thoughts[name] = (thoughts[name] ?? '') + string(delta[name]);
      for (const raw of array(delta.tool_calls)) {
        const entry = object(raw);
        const fn = object(entry.function);
        // Ollama sends whole calls. The others send pieces that share an index.
        const index = ollama ? pending.size : Number(entry.index ?? 0);
        const call = pending.get(index) ?? { id: '', name: '', text: '' };
        pending.set(index, call);
        call.id ||= string(entry.id);
        call.name ||= string(fn.name);
        call.text += string(fn.arguments);
        if (typeof fn.arguments === 'object' && fn.arguments) call.args = object(fn.arguments);
      }
      reason = string(ollama ? value.done_reason : choice.finish_reason) || reason;
      if (value.done === true) finished = true;
    }
    // Some servers end the stream after the reason, without a last marker.
    if (!finished && !reason) throw new WireError('interrupted');
    const cut = reason === 'length';
    const calls = cut
      ? []
      : [...pending.values()].map((call, index) => ({
          id: call.id || `call_${index}`,
          name: call.name,
          arguments: call.args ?? argumentsOf(call.text),
        }));
    return {
      items: [
        {
          role: 'assistant',
          content,
          ...thoughts,
          ...(calls.length
            ? {
                tool_calls: calls.map((call) => ({
                  id: call.id,
                  type: 'function',
                  function: {
                    name: call.name,
                    arguments: ollama ? call.arguments : JSON.stringify(call.arguments),
                  },
                })),
              }
            : {}),
        },
      ],
      calls,
      stop: calls.length
        ? 'tools'
        : cut
          ? 'length'
          : reason === 'content_filter'
            ? 'declined'
            : 'end',
    };
  },
});

export const wires: Record<Protocol, Wire> = {
  messages,
  responses,
  'chat-completions': chat(false),
  'ollama-chat': chat(true),
};
