import type { SmallModel } from '../ai/small';
import { workersAI } from '../ai/workers-ai';
import { expect, it, vi } from 'vite-plus/test';
import type { AssistantEvent, AssistantQuestion } from '@tupa/schemas/assistant';
import { TupaClient } from '@tupa/sdk';
import type { Platform } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const key = 'sk-disposable-test-key';
const status = (code: number, message?: string) =>
  expect.objectContaining({ status: code, ...(message ? { message } : {}) });
const sse = (...events: unknown[]) =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

type Json = Record<string, unknown>;
interface Sent {
  url: string;
  headers: Headers;
  body: Json;
}
/** Answers like Anthropic. Each entry is one answer: blocks, and why it stopped. */
const claude = (blocks: Json[], reason = 'end_turn') =>
  sse(
    { type: 'message_start', message: {} },
    ...blocks.flatMap((block, index) => {
      const { type } = block;
      const [empty, delta] =
        type === 'text'
          ? [
              { type, text: '' },
              { type: 'text_delta', text: block.text },
            ]
          : type === 'thinking'
            ? [
                { type, thinking: '', signature: '' },
                { type: 'signature_delta', signature: block.signature },
              ]
            : [
                { ...block, input: {} },
                { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
              ];
      return [
        { type: 'content_block_start', index, content_block: empty },
        { type: 'content_block_delta', index, delta },
        { type: 'content_block_stop', index },
      ];
    }),
    { type: 'message_delta', delta: { stop_reason: reason } },
    { type: 'message_stop' },
  );

/** An object in the form that each provider sends it. */
const structured = ({ url }: Sent, value: unknown) =>
  url.includes('/chat/completions')
    ? sse({ choices: [{ delta: { content: JSON.stringify(value) }, finish_reason: 'stop' }] }) +
      'data: [DONE]\n\n'
    : claude([{ type: 'text', text: JSON.stringify(value) }]);

async function assistant(
  answers: (string | Response | ((sent: Sent) => string | Response))[] = [],
  env = {},
) {
  const base = await fixture(undefined, env);
  const sent: Sent[] = [];
  /** Before each answer the quick model says whether the question is a large one. */
  const judged: Sent[] = [];
  const platform: Platform = base.platform;
  platform.assistantFetch = async (url, init) => {
    const address = url instanceof Request ? url.url : String(url);
    const headers = new Headers(init?.headers);
    if (!init?.method) {
      if (address.startsWith('http://127.0.0.1:11434'))
        return address.endsWith('/api/tags')
          ? Response.json({ models: [{ name: 'deepseek-r1:8b' }] })
          : new Response(null, { status: 404 });
      if (address.startsWith('http://127.0.0.1:8000'))
        return address.endsWith('/v1/models')
          ? Response.json({ data: [{ id: 'local' }] })
          : new Response(null, { status: 404 });
      if (!`${headers.get('x-api-key')}${headers.get('authorization')}`.includes(key))
        return new Response('{}', { status: 401 });
      return Response.json({
        data: address.includes('openai')
          ? [
              { id: 'gpt-6-luna', created: 1 },
              { id: 'gpt-6.2-sol', created: 3 },
              { id: 'text-embedding-9', created: 4 },
            ]
          : address.includes('deepseek')
            ? [{ id: 'deepseek-flash' }]
            : [{ id: 'claude-sonnet-5-6' }, { id: 'claude-opus-5-6' }],
      });
    }
    const request = { url: address, headers, body: JSON.parse(init.body as string) as Json };
    if (JSON.stringify(request.body).includes('Decide how much thinking')) {
      judged.push(request);
      const { messages } = request.body as { messages: { content: string }[] };
      return new Response(
        structured(request, { deep: messages.at(-1)!.content.includes('whole trip') }),
      );
    }
    sent.push(request);
    const next = answers.shift();
    if (next === undefined) throw Error('unexpected_request');
    const answer = typeof next === 'function' ? next(request) : next;
    return answer instanceof Response ? answer : new Response(answer);
  };
  const { client } = base;
  const ask = async (question: AssistantQuestion, signal?: AbortSignal) => {
    const events: AssistantEvent[] = [];
    for await (const event of client.assistant.ask(question, signal)) events.push(event);
    return events;
  };
  return { ...base, platform, ask, sent, judged };
}
const started = (events: AssistantEvent[]) => {
  const [first] = events;
  if (first?.type !== 'start') throw Error('no_start');
  return first.conversationId;
};

it('keeps a key encrypted and never shows it again', async () => {
  const { client, platform } = await assistant();
  expect(await client.assistant.state()).toEqual({
    settings: null,
    ownAddress: true,
    offer: null,
    server: null,
  });
  await expect(client.assistant.save({ provider: 'anthropic', key: 'sk-another' })).rejects.toEqual(
    status(422, 'key_rejected'),
  );
  const settings = await client.assistant.save({ provider: 'anthropic', key });
  expect(settings).toEqual({
    provider: 'anthropic',
    model: 'claude-sonnet-5-6',
    models: {},
    host: 'api.anthropic.com',
    hasKey: true,
  });
  const [row] = await platform.db.all('SELECT * FROM assistant_settings');
  expect(JSON.stringify(row)).not.toContain(key);
  // Another model keeps the key. Another provider does not get it.
  await client.assistant.save({ provider: 'anthropic', model: 'claude-sonnet-5-6' });
  expect(await client.assistant.models()).toEqual({
    items: ['claude-sonnet-5-6', 'claude-opus-5-6'],
    // This key has no quick model, so another does its work.
    recommended: {
      quick: 'claude-sonnet-5-6',
      daily: 'claude-sonnet-5-6',
      deep: 'claude-opus-5-6',
    },
  });
  await expect(client.assistant.save({ provider: 'openai' })).rejects.toEqual(status(422));
  await expect(client.assistant.save({ provider: 'anthropic', model: 'claude-9' })).rejects.toEqual(
    status(422, 'model_missing'),
  );
  // A new server secret makes the saved key useless, not the server.
  platform.pepper = 'changed';
  expect((await client.assistant.state()).settings).toMatchObject({ hasKey: false });
  await client.assistant.turnOff();
  expect((await client.assistant.state()).settings).toBeNull();
});

it('reads records to answer, and gives the provider its own thoughts back', async () => {
  const thought = { type: 'thinking', signature: 'signed' };
  const { client, ask, sent } = await assistant([
    claude(
      [
        thought,
        { type: 'text', text: 'Let me look. ' },
        { type: 'tool_use', id: 'one', name: 'find_records', input: { words: 'passport' } },
      ],
      'tool_use',
    ),
    claude([{ type: 'text', text: 'It is in the desk.' }]),
    claude([{ type: 'text', text: 'You are welcome.' }]),
  ]);
  await client.create('tupa.note', { title: 'Passport', content: 'In the top drawer of the desk' });
  await client.assistant.save({ provider: 'anthropic', key });
  const events = await ask({
    text: 'Where is my passport?',
    context: { app: 'trip', timeZone: 'America/Los_Angeles' },
  });
  expect(events.map(({ type }) => type)).toEqual([
    'start',
    'text',
    'tool',
    'tool-done',
    'text',
    'end',
  ]);
  const [first, second] = sent;
  expect(first!.headers.get('x-api-key')).toBe(key);
  expect(JSON.stringify(first!.body.messages)).toContain('America/Los_Angeles');
  const follow = second!.body.messages as { role: string; content: Json[] }[];
  expect(follow[1]!.content[0]).toMatchObject(thought);
  expect(JSON.stringify(follow[2])).toContain('top drawer');

  const conversationId = started(events);
  await ask({ conversationId, text: 'Thanks' });
  // The third request repeats the second word for word and adds to it.
  const third = sent[2]!.body;
  expect((third.messages as Json[]).slice(0, 3)).toEqual(follow);
  expect(third.system).toEqual(second!.body.system);
  const saved = await client.assistant.conversation(conversationId);
  expect(saved.messages.map(({ state }) => state)).toEqual(['done', 'done', 'done', 'done']);
  expect(saved.messages[1]!.parts).toEqual([
    { type: 'text', text: 'Let me look. ' },
    { type: 'tool', name: 'find_records', ok: true },
    { type: 'text', text: 'It is in the desk.' },
  ]);
  expect(saved.messages[0]!.parts).toEqual([{ type: 'text', text: 'Where is my passport?' }]);
});

it('continues a conversation with another provider, in words only', async () => {
  const { client, ask, sent } = await assistant([
    claude([
      { type: 'thinking', signature: 'private' },
      { type: 'text', text: 'Kyoto, then.' },
    ]),
    sse(
      { type: 'response.output_item.done', item: { type: 'reasoning', encrypted_content: 'x' } },
      {
        type: 'response.output_item.done',
        item: {
          type: 'function_call',
          call_id: 'c1',
          name: 'describe_library',
          arguments: '{}',
        },
      },
      { type: 'response.completed', response: {} },
    ),
    sse(
      { type: 'response.output_text.delta', delta: 'You have ' },
      { type: 'response.output_text.delta', delta: 'no trips.' },
      {
        type: 'response.output_item.done',
        item: { type: 'message', role: 'assistant', content: [] },
      },
      { type: 'response.completed', response: {} },
    ),
  ]);
  await client.assistant.save({ provider: 'anthropic', key });
  const conversationId = started(await ask({ text: 'Where should I go?' }));
  expect(await client.assistant.save({ provider: 'openai', key })).toMatchObject({
    model: 'gpt-6.2-sol',
  });
  expect(await client.assistant.models()).toEqual({
    items: ['gpt-6.2-sol', 'gpt-6-luna'],
    recommended: { quick: 'gpt-6-luna', daily: 'gpt-6.2-sol', deep: 'gpt-6.2-sol' },
  });
  const events = await ask({ conversationId, text: 'Which trips do I have?' });
  expect(events.at(-1)).toEqual({ type: 'end', state: 'done' });
  const [, first, second] = sent;
  expect(first!.url).toBe('https://api.openai.com/v1/responses');
  expect(first!.body).toMatchObject({ store: false });
  expect(JSON.stringify(first!.body)).toContain('Kyoto, then.');
  expect(JSON.stringify(first!.body)).not.toContain('private"');
  const input = second!.body.input as Json[];
  expect(input.slice(-3)).toMatchObject([
    { type: 'reasoning', encrypted_content: 'x' },
    { type: 'function_call' },
    { type: 'function_call_output', call_id: 'c1' },
  ]);
});

it('works with a model at home, and hears about calls that are not valid', async () => {
  const lines = (...values: unknown[]) => values.map((v) => JSON.stringify(v) + '\n').join('');
  const { client, ask, sent } = await assistant([
    lines({
      message: {
        thinking: 'hm',
        tool_calls: [
          { function: { name: 'get_record', arguments: { id: 'nonsense' } } },
          { function: { name: 'erase_everything', arguments: {} } },
        ],
      },
      done: true,
      done_reason: 'stop',
    }),
    lines({ message: { content: 'Sorry.' } }, { done: true, done_reason: 'stop', message: {} }),
    sse({ choices: [{ delta: { content: 'Hello' }, finish_reason: 'stop' }] }),
  ]);
  const settings = await client.assistant.save({
    provider: 'own',
    endpoint: 'http://127.0.0.1:11434',
  });
  expect(settings).toMatchObject({ model: 'deepseek-r1:8b', endpoint: 'http://127.0.0.1:11434' });
  const events = await ask({ text: 'Hi' });
  expect(events.at(-1)).toEqual({ type: 'end', state: 'done' });
  expect(sent[1]!.url).toBe('http://127.0.0.1:11434/api/chat');
  const messages = sent[1]!.body.messages as Json[];
  expect(messages.at(-3)).toMatchObject({ role: 'assistant', thinking: 'hm' });
  expect(messages.at(-2)).toMatchObject({ role: 'tool', tool_name: 'get_record' });
  expect(messages.at(-1)!.content).toBe('There is no such tool.');

  await client.assistant.save({ provider: 'own', endpoint: 'http://127.0.0.1:8000/v1/' });
  await ask({ text: 'Hi' });
  expect(sent[2]!.url).toBe('http://127.0.0.1:8000/v1/chat/completions');
  await expect(
    client.assistant.save({ provider: 'own', endpoint: 'http://192.168.1.4:11434' }),
  ).rejects.toEqual(status(422, 'invalid_endpoint'));
});

it('says why a provider refused, and keeps the question', async () => {
  const { client, ask } = await assistant([
    new Response('{"error":{"message":"Your credit balance is too low for: my secret"}}', {
      status: 400,
    }),
    sse({ type: 'message_start' }),
    claude([], 'refusal'),
  ]);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await client.assistant.save({ provider: 'anthropic', key });
  const events = await ask({ text: 'my secret' });
  expect(events.at(-1)).toEqual({ type: 'end', state: 'failed', failure: 'no_credit' });
  const conversationId = started(events);
  // The connection to the provider broke before the end.
  expect((await ask({ conversationId, text: 'again' })).at(-1)).toMatchObject({
    failure: 'failed',
  });
  expect((await ask({ conversationId, text: 'again' })).at(-1)).toMatchObject({
    failure: 'declined',
  });
  const { messages } = await client.assistant.conversation(conversationId);
  expect(messages.map(({ state }) => state)).toEqual([
    'done',
    'failed',
    'done',
    'failed',
    'done',
    'failed',
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  log.mockRestore();
});

it('stops when the person stops it', async () => {
  let release = () => {};
  const { client, platform, ask } = await assistant([
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              sse(
                { type: 'content_block_start', index: 0, content_block: { type: 'text' } },
                {
                  type: 'content_block_delta',
                  index: 0,
                  delta: { type: 'text_delta', text: 'Half' },
                },
              ),
            ),
          );
          release = () => controller.error(new Error('gone'));
        },
      }),
    ),
    claude([{ type: 'text', text: 'Whole.' }]),
  ]);
  await client.assistant.save({ provider: 'anthropic', key });
  const stop = new AbortController();
  let conversationId = '';
  for await (const event of client.assistant.ask({ text: 'Tell me' }, stop.signal)) {
    if (event.type === 'start') conversationId = event.conversationId;
    if (event.type === 'text') break;
  }
  stop.abort();
  release();
  await vi.waitFor(async () => {
    const [row] = await platform.db.all<{ state: string; body: string }>(
      "SELECT state,body FROM assistant_messages WHERE role='assistant'",
    );
    expect(row).toMatchObject({ state: 'stopped' });
    expect(row!.body).toContain('Half');
  });
  expect((await ask({ conversationId, text: 'Go on' })).at(-1)).toMatchObject({ state: 'done' });
});

it('belongs to one person', async () => {
  const { client, platform, transport, ask, post } = await assistant([
    claude([{ type: 'text', text: 'Hello.' }]),
  ]);
  await client.assistant.save({ provider: 'anthropic', key });
  const conversationId = started(await ask({ text: 'Hi' }));
  const other = new TupaClient('https://example.test', undefined, transport);
  await other.register('other@example.test', 'only a disposable fixture');
  expect(await other.assistant.conversations()).toEqual([]);
  await expect(other.assistant.conversation(conversationId)).rejects.toEqual(status(404));
  await expect(other.assistant.remove(conversationId)).rejects.toEqual(status(404));
  await expect(
    other.assistant.save({ provider: 'own', endpoint: 'http://127.0.0.1:11434' }),
  ).rejects.toEqual(status(403, 'owner_required'));
  await expect(other.assistant.ask({ text: 'Hi' }).next()).rejects.toEqual(
    status(409, 'assistant_off'),
  );
  // Tokens for programs reach neither the key nor the conversations.
  const { token } = await post('me/tokens', { scope: 'write' });
  const program = new TupaClient('https://example.test', { accessToken: token }, transport);
  await expect(program.assistant.state()).rejects.toEqual(status(403, 'session_required'));
  await client.assistant.remove(conversationId);
  expect(await platform.db.all('SELECT 1 FROM assistant_messages')).toEqual([]);
});

it('finds records in every zone of the person, and in no other', async () => {
  const { client, platform, transport } = await assistant();
  const { memoryTools } = await import('../tools/memory');
  const other = new TupaClient('https://example.test', undefined, transport);
  await other.register('other@example.test', 'only a disposable fixture');
  const theirs = await other.create('tupa.note', { title: 'Ramen', content: 'Not yours' });
  await client.create('tupa.note', { title: 'Ramen in Kyoto', content: 'Closed on Monday' });
  const [me] = await platform.db.all<{ id: string; space: string }>(
    "SELECT u.id,s.id AS space FROM users u JOIN spaces s ON s.owner=u.id WHERE u.email='owner@example.test'",
  );
  const principal = { user: me!.id, space: me!.space, scope: 'session', zone: null } as never;
  const tools = new Map(memoryTools(platform, principal).map((tool) => [tool.name, tool]));
  const call = (name: string, input: unknown) => {
    const tool = tools.get(name)!;
    return tool.run(tool.input.parse(input) as never);
  };
  expect(await call('find_records', { words: 'ramen' })).toMatchObject({
    items: [{ payload: { title: 'Ramen in Kyoto' } }],
    next: null,
  });
  await expect(call('get_record', { id: theirs.id })).rejects.toEqual(status(404));
  expect(await call('describe_library', {})).toMatchObject({
    types: [{ type: 'tupa.note', count: 1 }],
  });
});

it('proposes a trip, and hears later that the person accepted it', async () => {
  const { client, ask, sent } = await assistant([
    claude(
      [
        {
          type: 'tool_use',
          id: 'one',
          name: 'propose_trip',
          input: {
            title: 'San Diego',
            destinations: [{ name: 'San Diego' }],
            timeZone: 'America/Los_Angeles',
            startDay: '2027-02-12',
            endDay: '2027-02-14',
            plans: [{ title: 'Zoo', kind: 'activity', day: '2027-02-13' }],
          },
        },
      ],
      'tool_use',
    ),
    claude([{ type: 'text', text: 'Two nights, with the zoo on Saturday.' }]),
    claude([{ type: 'text', text: 'Good.' }]),
  ]);
  await client.assistant.save({ provider: 'anthropic', key });
  const events = await ask({ text: 'Plan San Diego' });
  const proposed = events.find((event) => event.type === 'change-set');
  expect(proposed).toBeDefined();
  const { id } = proposed as { id: string };
  expect(await client.changeSet(id)).toMatchObject({ status: 'proposed', app: 'trip' });
  await client.applyChangeSet(id);
  await ask({ conversationId: started(events), text: 'Thanks' });
  expect(JSON.stringify((sent[2]!.body.messages as Json[]).at(-1))).toContain('accepted and saved');
});

it('lets a new question take over from one that never ended', async () => {
  const silent = new Response(new ReadableStream());
  const { client, platform, ask, sent } = await assistant([
    silent,
    claude([{ type: 'text', text: 'Here.' }]),
  ]);
  await client.assistant.save({ provider: 'anthropic', key });
  const lost = client.assistant.ask({ text: 'Tell me' });
  const { value } = await lost.next();
  const conversationId = started([value!]);
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect((await ask({ conversationId, text: 'Are you there?' })).at(-1)).toMatchObject({
    state: 'done',
  });
  await lost.return(undefined);
  const states = await platform.db.all('SELECT state FROM assistant_messages ORDER BY seq');
  expect(states.map(({ state }) => state)).toEqual(['done', 'stopped', 'done', 'done']);
});

it('discovers empty app templates and creates only a reviewed personal record', async () => {
  const appId = 'example.garden',
    type = appId + '.entry';
  const values = { plant: 'Mint', pots: 2 };
  const call = (name: string, input: Json) =>
    claude([{ type: 'tool_use', id: 'one', name, input }], 'tool_use');
  const proposal = call('propose_app_record', { appId, type, values });
  const done = claude([{ type: 'text', text: 'Review the entry.' }]);
  const { client, ask, sent } = await assistant([
    call('list_record_templates', {}),
    proposal,
    done,
    call('propose_app_record', { appId, type, values: { ...values, privateNote: 'not allowed' } }),
    done,
    call('propose_app_record', { appId, type, values: { ...values, pots: 'many' } }),
    done,
    proposal,
    done,
  ]);
  const fields = {
    plant: { type: 'text' as const, required: true },
    pots: { type: 'integer' as const },
    privateNote: { type: 'text' as const },
  };
  const template = {
    fields,
    title: 'plant',
    creates: { label: 'Garden entry', fields: ['plant', 'pots'] },
  };
  await client.installApp({ version: 2, appId, types: { [type]: template } });
  await client.assistant.save({ provider: 'anthropic', key });
  const question = { text: 'Record my mint.' };
  const events = await ask(question);
  expect(JSON.stringify(sent[1]!.body.messages)).toContain('Garden entry');
  expect(JSON.stringify(sent[1]!.body.messages)).not.toContain('privateNote');
  const card = events.find((e) => e.type === 'change-set')!;
  expect(await client.changeSet(card.id)).toMatchObject({
    app: appId,
    status: 'proposed',
    title: 'Garden entry',
    zoneId: (await client.account()).zoneId,
    items: [{ action: 'create', type, title: 'Mint', detail: 'pots = 2' }],
  });
  expect((await client.pull()).items).toEqual([]);
  await client.applyChangeSet(card.id);
  await client.applyChangeSet(card.id);
  expect((await client.pull()).items).toMatchObject([{ record: { type, payload: values } }]);
  for (let i = 0; i < 2; i++)
    expect((await ask(question)).some((e) => e.type === 'change-set')).toBe(false);
  const stale = (await ask(question)).find((e) => e.type === 'change-set')!;
  await client.installApp({ version: 2, appId, types: { [type]: { fields } } });
  await expect(client.applyChangeSet(stale.id)).rejects.toEqual(status(409, 'changed_since'));
  await client.dismissChangeSet(stale.id);
  await client.uninstallApp(appId);
  await client.undoChangeSet(card.id);
  expect((await client.pull()).items.map((i) => i.record.deleted)).toEqual([false, true]);
});

it('creates a discoverable app list once and refuses a newly shared destination', async () => {
  const appId = 'app.herbs',
    type = appId + '.item',
    directory = appId + '.list';
  const proposal = claude(
    [
      {
        type: 'tool_use',
        id: 'mint',
        name: 'propose_app_record',
        input: {
          appId,
          type,
          values: { title: 'Mint' },
        },
      },
    ],
    'tool_use',
  );
  const done = claude([{ type: 'text', text: 'Review the entry.' }]);
  const { client, ask } = await assistant([
    proposal,
    done,
    proposal,
    done,
    proposal,
    done,
    proposal,
    done,
  ]);
  await client.installApp({
    version: 2,
    appId,
    types: {
      [directory]: {},
      [type]: {
        title: 'title',
        fields: { title: { type: 'text', required: true } },
        creates: { label: 'Herbs', directory, fields: ['title'] },
      },
    },
  });
  await client.assistant.save({ provider: 'anthropic', key });
  const plan = async () =>
    (await ask({ text: 'Record mint.' })).find((e) => e.type === 'change-set')!.id;
  const first = await plan(),
    racing = await plan();
  expect((await client.ownedRecords(directory)).items).toHaveLength(0);
  const { zoneId } = await client.applyChangeSet(first);
  expect((await client.ownedRecords(directory)).items).toMatchObject([{ zoneId }]);
  await expect(client.applyChangeSet(racing)).rejects.toEqual(status(409, 'changed_since'));
  const second = await plan();
  expect((await client.applyChangeSet(second)).zoneId).toBe(zoneId);
  const next = await plan();
  const share = await client.share(zoneId, 'Guest');
  await expect(client.applyChangeSet(next)).rejects.toEqual(status(409, 'changed_since'));
  expect((await client.ownedRecords(type)).items).toHaveLength(2);
  await client.revoke(share.id);
  await expect(client.undoChangeSet(first)).rejects.toEqual(status(409, 'changed_since'));
  await client.undoChangeSet(second);
  await client.undoChangeSet(first);
  expect((await client.ownedRecords(directory)).items).toHaveLength(0);
});

it('gives large plans to the stronger model, and small ones to the everyday model', async () => {
  const said = (text: string) => claude([{ type: 'text', text }]);
  const { client, ask, sent, judged } = await assistant([
    said('At nine.'),
    said('Day one.'),
    said('Day one again.'),
  ]);
  await client.assistant.save({ provider: 'anthropic', key });
  await ask({ text: 'When is dinner?' });
  await ask({ text: 'Plan the whole trip to Kyoto' });
  expect(judged.map(({ body }) => body.model)).toEqual(['claude-haiku-5-5', 'claude-haiku-5-5']);
  expect(sent.map(({ body }) => body.model)).toEqual(['claude-sonnet-5-6', 'claude-opus-5-6']);
  // Whoever chose one model gets it, without a question to another one.
  await client.assistant.save({ provider: 'anthropic', model: 'claude-sonnet-5-6' });
  await ask({ text: 'Plan the whole trip to Kyoto' });
  expect(judged).toHaveLength(2);
  expect(sent.at(-1)!.body.model).toBe('claude-sonnet-5-6');
});

it('takes the next model when the key cannot use the recommended one', async () => {
  const gone = () => Response.json({ error: { type: 'not_found_error' } }, { status: 404 });
  const { client, ask, sent } = await assistant([
    gone,
    gone,
    claude([{ type: 'text', text: 'Here.' }]),
  ]);
  await client.assistant.save({ provider: 'anthropic', key, models: { deep: 'claude-opus-5-6' } });
  const events = await ask({ text: 'Hello' });
  expect(sent.map(({ body }) => body.model)).toEqual(['claude-sonnet-5-6', 'claude-sonnet-5-5']);
  expect(events.at(-1)).toEqual({ type: 'end', state: 'failed', failure: 'model_missing' });
});

it('keeps a model that someone chose before there were kinds of work', async () => {
  const { client, platform } = await assistant();
  await client.assistant.save({ provider: 'anthropic', key });
  const before = (model: string) =>
    platform.db.run('UPDATE assistant_settings SET model=?,models=NULL', model);
  await before('claude-sonnet-5-6');
  expect((await client.assistant.state()).settings).toMatchObject({
    models: { quick: 'claude-sonnet-5-6', deep: 'claude-sonnet-5-6' },
  });
  // This one was our own first choice, so ours may change.
  await before('claude-opus-5-6');
  expect((await client.assistant.state()).settings).toMatchObject({ models: {} });
});

const line = {
  text: 'Dinner on day two',
  instructions: 'Say which day.',
  schema: {
    type: 'object',
    properties: { day: { type: 'integer' } },
    required: ['day'],
    additionalProperties: false,
  },
  examples: [{ text: 'Lunch on day one', value: { day: 1 } }],
};

it('reads a line with the quick model of the person, and sends nothing without one', async () => {
  const { client, sent } = await assistant([
    () => new Response('{}', { status: 404 }),
    (request) => structured(request, { day: 2 }),
    (request) => structured(request, { day: 2 }),
    () => new Response('Dinner on day two is not allowed', { status: 500 }),
  ]);
  expect(await client.assistant.understanding()).toEqual({ reader: null });
  await expect(client.assistant.understand(line)).rejects.toEqual(status(409, 'understanding_off'));
  await client.assistant.save({ provider: 'anthropic', key });
  expect(await client.assistant.understanding()).toEqual({
    reader: { by: 'person', model: 'claude-haiku-5-5', host: 'api.anthropic.com' },
  });
  expect(await client.assistant.understand(line)).toEqual({ value: { day: 2 }, by: 'person' });
  expect(sent.map(({ body }) => body.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6']);
  expect(sent[0]!.body).toMatchObject({
    output_config: { effort: 'low', format: { type: 'json_schema', schema: line.schema } },
    messages: [{ role: 'user' }, { role: 'assistant', content: '{"day":1}' }, { role: 'user' }],
  });
  await client.assistant.save({ provider: 'openai', key });
  await client.assistant.understand(line);
  expect(sent.at(-1)).toMatchObject({
    url: 'https://api.openai.com/v1/chat/completions',
    body: { model: 'gpt-6-luna', reasoning_effort: 'low' },
  });
  // What a provider says can repeat the line, so it is not passed on.
  await expect(client.assistant.understand(line)).rejects.toEqual(
    status(502, 'understanding_failed'),
  );
});

it('observes server model outcomes only after consent and without spending another request', async () => {
  const { client, platform } = await assistant([]);
  let calls = 0;
  platform.smallModel = {
    model: 'small',
    host: 'example.com',
    company: 'Example',
    terms: 'https://example.com/',
    read: async () => {
      if (++calls === 1) throw Error('private provider error');
      return { day: 2 };
    },
    converse: () => Promise.reject(Error('not_asked')),
    renews: () => new Date(),
  };
  const state = async () => {
    const report = await client.checkServer();
    expect(JSON.stringify(report)).not.toMatch(/private provider error|Dinner|example\.com/);
    return report.services.find((s) => s.id === 'model')?.state;
  };
  await expect(client.assistant.understand(line)).rejects.toEqual(status(409, 'understanding_off'));
  expect(await state()).toBe('unknown');
  expect(calls).toBe(0);
  await client.assistant.agree({ host: 'example.com', agreed: true });
  await expect(client.assistant.understand(line)).rejects.toEqual(
    status(502, 'understanding_failed'),
  );
  expect(await state()).toBe('failed');
  await client.assistant.understand(line);
  expect(await state()).toBe('ok');
  await client.assistant.save({ provider: 'openai', key });
  await expect(client.assistant.understand(line)).rejects.toEqual(
    status(502, 'understanding_failed'),
  );
  expect(await state()).toBe('ok');
  expect(calls).toBe(2);
});

it('asks for the fields in the order that the app gives them', async () => {
  const { client, platform } = await assistant([]);
  let asked = '';
  const small: SmallModel = {
    model: 'small',
    host: 'example.com',
    company: 'Example',
    terms: 'https://example.com/',
    read: async (question) => {
      asked = JSON.stringify([question.schema.properties, question.messages[2]]);
      return { day: 1, name: 'x' };
    },
    converse: () => Promise.reject(Error('not_asked')),
    renews: () => new Date(),
  };
  Object.assign(platform, { smallModel: small });
  await client.assistant.agree({ host: 'example.com', agreed: true });
  const type = { type: 'string' };
  await client.assistant.understand({
    text: 'Lunch',
    instructions: 'Read it.',
    schema: { type: 'object', properties: { name: type, day: type }, required: ['day', 'name'] },
    examples: [{ text: 'Dinner', value: { name: 'Dinner', day: 'none' } }],
  });
  expect(asked.match(/name|day/g)).toEqual(['day', 'name', 'day', 'name']);
});

it('never sends a line to a model that the operator pays for elsewhere', async () => {
  const { client } = await assistant([], { TUPA_AI: 'openai', OPENAI_API_KEY: 'sk-operator' });
  expect(await client.assistant.understanding()).toEqual({ reader: null });
  const local = await assistant([], { TUPA_AI: 'local', TUPA_AI_MODEL: 'gemma4:e2b' });
  expect(await local.client.assistant.understanding()).toEqual({
    reader: { by: 'server', model: 'gemma4:e2b' },
  });
});

const cloudflare = { host: 'cloudflare.com', agreed: true };

it('sends nothing to the company behind the model of the server before the person agrees', async () => {
  const { client, ask, platform } = await assistant();
  let asked = 0;
  let takenBack = () => {};
  const waits = new Promise<void>((resolve) => (takenBack = resolve));
  const ai = {
    run: async () => {
      if (asked++) await waits;
      const call = [{ index: 0, id: 'a', function: { name: 'list_trips', arguments: '{}' } }];
      return new Response(streamed({ tool_calls: call }, 'tool_calls', { neurons: 1 })).body!;
    },
  };
  await expect(client.assistant.agree(cloudflare)).rejects.toEqual(status(409, 'assistant_off'));
  platform.smallModel = workersAI(ai, platform.db);
  const offer = { host: 'cloudflare.com', company: 'Cloudflare', refused: false };
  // Apps from before this question see a server without a model, and stay silent too.
  expect(await client.assistant.state()).toMatchObject({ server: null, offer });
  await expect(ask({ text: 'Hello' })).rejects.toEqual(status(409, 'assistant_off'));

  // They agree to the company that they were shown, and to no other.
  await expect(client.assistant.agree({ ...cloudflare, host: 'example.com' })).rejects.toEqual(
    status(409, 'settings_changed'),
  );
  const agreed = await client.assistant.agree(cloudflare);
  expect(agreed).toMatchObject({ server: { company: 'Cloudflare' }, offer: null });
  expect(agreed.server!.agreedAt).toBeDefined();
  expect(asked).toBe(0);

  // Taking it back stops an answer before its next step.
  const events: AssistantEvent[] = [];
  for await (const event of client.assistant.ask({ text: 'Hello' })) {
    events.push(event);
    if (event.type !== 'tool') continue;
    await client.assistant.agree({ ...cloudflare, agreed: false });
    takenBack();
  }
  expect(events.at(-1)!.type).toBe('end');
  const before = asked;
  expect(before).toBeLessThanOrEqual(2);
  expect(await client.assistant.state()).toMatchObject({
    server: null,
    offer: { ...offer, refused: true },
  });
  await expect(ask({ text: 'Hello' })).rejects.toEqual(status(409, 'assistant_off'));
  expect(asked).toBe(before);

  // Another company needs its own yes.
  await client.assistant.agree(cloudflare);
  platform.smallModel = { ...platform.smallModel, host: 'example.com', company: 'Example' };
  expect(await client.assistant.state()).toMatchObject({ server: null, offer: { refused: false } });
});

it('uses the small model at Cloudflare last, and never beyond what a day allows', async () => {
  const { client, ...rest } = await assistant([]);
  const platform: Platform = rest.platform;
  const asked: Json[] = [];
  let answer: Json = {
    choices: [{ message: { content: '{"day":2}' } }],
    usage: { prompt_tokens: 100, completion_tokens: 10 },
  };
  const ai = {
    run: async (_model: string, input: Json) => {
      asked.push(input);
      return answer;
    },
  };
  platform.smallModel = workersAI(ai, platform.db, '30');
  // Nobody asked this person yet, so the line stays here.
  expect(await client.assistant.understanding()).toEqual({ reader: null });
  await expect(client.assistant.understand(line)).rejects.toEqual(status(409, 'understanding_off'));
  await client.assistant.agree(cloudflare);
  expect(await client.assistant.understanding()).toEqual({
    reader: { by: 'server', model: 'gemma-4-26b-a4b-it', host: 'cloudflare.com' },
  });
  expect(await client.assistant.understand(line)).toEqual({ value: { day: 2 }, by: 'server' });
  expect(asked[0]).toMatchObject({
    messages: [
      { role: 'system', content: line.instructions },
      { role: 'user' },
      { role: 'assistant' },
      { role: 'user', content: line.text },
    ],
    response_format: { json_schema: { schema: line.schema } },
  });
  const used = () =>
    platform.db.all<{ count: number }>("SELECT count FROM limits WHERE key LIKE 'workers-ai:%'");
  // 100 tokens in and 10 out, in thousandths of a neuron.
  expect(await used()).toEqual([{ count: 1182 }]);

  answer = { response: { day: 1 }, usage: { neurons: 2.5 } };
  await client.assistant.understand(line);
  expect(await used()).toEqual([{ count: 3682 }]);

  // Without a bill the most it could have cost stays taken, so the day ends early, not late.
  answer = { response: { day: 1 } };
  expect((await client.assistant.understand(line)).value).toEqual({ day: 1 });
  await expect(client.assistant.understand(line)).rejects.toEqual(
    status(502, 'understanding_failed'),
  );
  expect(asked).toHaveLength(3);
  expect((await used())[0]!.count).toBeLessThanOrEqual(30_000);

  await client.assistant.save({ provider: 'anthropic', key });
  expect((await client.assistant.understanding()).reader).toMatchObject({ by: 'person' });
});

/** Streams like Workers AI, with the bill in the last event before the end. */
const streamed = (delta: Json, reason: string, usage?: Json) =>
  sse(
    { choices: [{ delta }] },
    { choices: [{ delta: {}, finish_reason: reason }] },
    ...(usage ? [{ choices: [], usage }] : []),
  ) + 'data: [DONE]\n\n';

it('answers with the small model at Cloudflare while nobody chose another', async () => {
  const { client, ask, platform, sent } = await assistant();
  const asked: Json[] = [];
  const answers = [
    streamed(
      {
        tool_calls: [{ index: 0, id: 'a', function: { name: 'describe_library', arguments: '' } }],
      },
      'tool_calls',
      { prompt_tokens: 1000, completion_tokens: 20 },
    ),
    streamed({ content: 'Nothing yet.' }, 'stop', { neurons: 12.5 }),
    // Without a bill the reserve stays taken.
    streamed({ content: 'Still nothing.' }, 'stop'),
  ];
  const ai = {
    run: async (_model: string, input: Json) => {
      asked.push(input);
      return new Response(answers.shift()).body!;
    },
  };
  platform.smallModel = workersAI(ai, platform.db, '700');
  const { settings, server } = await client.assistant.agree(cloudflare);
  expect(settings).toBeNull();
  expect(server).toMatchObject({ model: 'gemma-4-26b-a4b-it', host: 'cloudflare.com' });
  const renews = Date.parse(server!.renewsAt);
  expect(renews % 86_400_000).toBe(0);
  expect(renews).toBeGreaterThan(Date.now());

  const events = await ask({ text: 'What do I keep?' });
  expect(events.slice(1)).toEqual([
    { type: 'tool', name: 'describe_library' },
    { type: 'tool-done', ok: true },
    { type: 'text', text: 'Nothing yet.' },
    { type: 'end', state: 'done' },
  ]);
  expect(asked[1]).toMatchObject({
    stream: true,
    messages: [{ role: 'system' }, { role: 'user' }, { role: 'assistant' }, { role: 'tool' }],
  });
  const used = async () =>
    (
      await platform.db.all<{ count: number }>(
        "SELECT count FROM limits WHERE key LIKE 'workers-ai:%'",
      )
    )[0]!.count;
  // 1000 tokens in and 20 out, then what the second bill says.
  expect(await used()).toBe(9637 + 12_500);

  const conversationId = started(events);
  await ask({ text: 'And now?', conversationId });
  expect(await used()).toBeGreaterThan(200_000);
  // One more could cost money, so it is not sent. The lines of forms still have their part.
  for (let count = 0; count < 3; count++) answers.push(streamed({ content: 'Hm.' }, 'stop'));
  let last;
  for (let count = 0; count < 3; count++)
    last = (await ask({ text: 'And now?', conversationId })).at(-1);
  expect(last).toEqual({ type: 'end', state: 'failed', failure: 'used_up' });
  expect(await used()).toBeLessThanOrEqual(700_000 * (7 / 8));
  expect((await client.assistant.conversation(conversationId)).messages.at(-1)).toMatchObject({
    failure: 'used_up',
  });

  // A model that the person chose takes over, and never the other way round.
  const before = asked.length;
  await client.assistant.save({ provider: 'anthropic', key });
  await ask({ text: 'And now?', conversationId });
  expect(sent).toHaveLength(1);
  expect(asked).toHaveLength(before);
});

it('tells the small model that a proposal is not there yet, and what to do to change it', async () => {
  const { client, ask, platform } = await assistant();
  const asked: { messages: { role: string; content: string }[] }[] = [];
  const uses = (name: string, input: object) =>
    streamed(
      {
        tool_calls: [{ index: 0, id: name, function: { name, arguments: JSON.stringify(input) } }],
      },
      'tool_calls',
      { neurons: 1 },
    );
  const trip = {
    ...{ title: 'Lisbon', timeZone: 'Europe/Lisbon' },
    destinations: [{ name: 'Lisbon', country: 'PT' }],
    ideas: Array.from({ length: 30 }, (_, i) => ({ title: `An idea with a long name ${i}` })),
  };
  let answer = (): string => uses('propose_trip', trip);
  platform.smallModel = workersAI(
    {
      run: async (_model: string, input: Json) => {
        asked.push(input as (typeof asked)[number]);
        const next = answer();
        answer = () => streamed({ content: 'Look.' }, 'stop', { neurons: 1 });
        return new Response(next).body!;
      },
    },
    platform.db,
  );
  await client.assistant.agree(cloudflare);
  const events = await ask({ text: 'Plan Lisbon' });
  const conversationId = started(events);
  const proposed = (list: AssistantEvent[]) =>
    list.flatMap((event) => (event.type === 'change-set' ? [event.id] : []))[0]!;
  const first = proposed(events);
  expect(asked[1]!.messages.at(-1)!.content).toContain(`replaces ${first}`);
  await client.applyChangeSet(first);
  answer = () => uses('list_trips', {});
  await ask({ text: 'Which trips?', conversationId });
  const { trips } = JSON.parse(asked.at(-1)!.messages.at(-1)!.content) as {
    trips: { id: string }[];
  };
  answer = () => uses('get_trip', { trip: trips[0]!.id });
  await ask({ text: 'What is in it?', conversationId });
  expect(asked.at(-1)!.messages.at(-1)!.content).toContain('An idea with a long name 29');

  const dinner = { title: 'Dinner', kind: 'meal', day: '2027-03-01' };
  const add = (time: string, more = {}) =>
    uses('propose_trip_changes', {
      trip: trips[0]!.id,
      addPlans: [{ ...dinner, time }],
      ...more,
    });
  answer = () => add('19:00');
  const second = proposed(await ask({ text: 'Add dinner at 7', conversationId }));
  // What was read before may have changed by now, so it is gone, and its own proposals stay.
  const { messages } = asked.at(-1)!;
  const read = messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
  expect(read.some((content) => content.includes('An idea with'))).toBe(false);
  expect(read.some((content) => content.includes('read it again'))).toBe(true);
  expect(JSON.stringify(messages)).toContain('accepted and saved');

  // The same trip twice would be two trips, so the new version stands alone.
  const versions = { ...trip, title: 'Porto' };
  answer = () => uses('propose_trip', versions);
  const porto = proposed(await ask({ text: 'Plan Porto', conversationId }));
  answer = () => uses('propose_trip', { ...versions, ideas: [] });
  await ask({ text: 'Without the ideas', conversationId });
  expect((await client.changeSet(porto)).status).toBe('dismissed');
  expect((await client.changeSet(second)).status).toBe('proposed');

  answer = () => add('20:00', { replaces: second });
  const third = proposed(await ask({ text: 'Make it 8 pm', conversationId }));
  expect((await client.changeSet(second)).status).toBe('dismissed');
  expect((await client.changeSet(third)).items[0]!.detail).toContain('20:00');
});

it('stops the small model for the person, and still counts what it cost', async () => {
  const { client, platform } = await assistant();
  let go = () => {};
  const waits = new Promise<void>((resolve) => (go = resolve));
  const encoder = new TextEncoder();
  const ai = {
    run: async () =>
      new ReadableStream<Uint8Array>({
        async start(controller) {
          const rest = streamed({ content: ' two' }, 'stop', { neurons: 3 });
          controller.enqueue(encoder.encode(sse({ choices: [{ delta: { content: 'One' } }] })));
          await waits;
          controller.enqueue(encoder.encode(rest));
          controller.close();
        },
      }),
  };
  platform.smallModel = workersAI(ai, platform.db);
  await client.assistant.agree(cloudflare);
  const stop = new AbortController();
  const events: AssistantEvent[] = [];
  for await (const event of client.assistant.ask({ text: 'Count' }, stop.signal)) {
    events.push(event);
    if (event.type === 'text') stop.abort();
  }
  const conversationId = started(events);
  await vi.waitFor(async () => {
    const { messages } = await client.assistant.conversation(conversationId);
    expect(messages.at(-1)).toMatchObject({
      state: 'stopped',
      parts: [{ type: 'text', text: 'One' }],
    });
  });
  go();
  await vi.waitFor(async () =>
    expect(await platform.db.all("SELECT count FROM limits WHERE key LIKE 'workers-ai:%'")).toEqual(
      [{ count: 3000 }],
    ),
  );
});

it('keeps a custom key at its configured base even across paths on the same host', async () => {
  const { client, platform } = await assistant();
  const auth: (string | null)[] = [];
  platform.assistantFetch = async (_url, init) => {
    auth.push(new Headers(init?.headers).get('authorization'));
    return Response.json({ models: [{ name: 'local' }] });
  };
  const base = 'https://example.test/api/team-a';
  const profile = await client.assistant.save({ provider: 'own', endpoint: base, key });
  await client.assistant.save({ provider: 'own', endpoint: base + '/' });
  const changed = await client.assistant.save({
    provider: 'own',
    endpoint: 'https://example.test/api/team-b',
  });
  expect(auth).toEqual(['Bearer ' + key, 'Bearer ' + key, null]);
  expect(profile.endpoint).toBe(base);
  expect(changed.hasKey).toBe(false);
});

it('leaves the assistant off when a settings change finishes after turn-off', async () => {
  const { client, platform } = await assistant();
  await client.assistant.save({ provider: 'anthropic', key });
  const transport = platform.assistantFetch!;
  platform.assistantFetch = async (url, init) => {
    await client.assistant.turnOff();
    return transport(url, init);
  };
  await expect(
    client.assistant.save({ provider: 'anthropic', model: 'claude-sonnet-5-6' }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await client.assistant.state()).settings).toBeNull();
});

it('stops tool use and follow-up sends after the provider is disconnected', async () => {
  const { client, platform, ask, sent } = await assistant([
    claude(
      [{ type: 'tool_use', id: 'read', name: 'find_records', input: { words: 'passport' } }],
      'tool_use',
    ),
    claude([{ type: 'text', text: 'Done.' }]),
  ]);
  await client.assistant.save({ provider: 'anthropic', key });
  const transport = platform.assistantFetch!;
  platform.assistantFetch = async (url, init) => {
    const answer = await transport(url, init);
    if (sent.length === 1) await client.assistant.turnOff();
    return answer;
  };
  const events = await ask({ text: 'Where is my passport?' });
  expect(sent).toHaveLength(1);
  expect(events.some((e) => e.type === 'tool')).toBe(false);
  expect(events.at(-1)).toMatchObject({ type: 'end', state: 'stopped' });
});
