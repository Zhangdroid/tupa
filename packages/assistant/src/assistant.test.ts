import type { AssistantEvent } from '@tupa/schemas/assistant';
import { CloudError } from '@tupa/sdk';
import { expect, test, vi } from 'vite-plus/test';
import { shownParts } from './chat';
import { Conversation } from './conversation';
import { blocks } from './rich-text';

const ids = { conversationId: 'c', questionId: 'q', answerId: 'a' };
const start: AssistantEvent = { type: 'start', ...ids };

const setup = (answers: (AssistantEvent | Error | 'wait')[][], remember = vi.fn()) => {
  const asked: unknown[] = [];
  const assistant = {
    async *ask(question: unknown, signal?: AbortSignal) {
      asked.push(question);
      for (const next of answers.shift()!) {
        if (next instanceof Error) throw next;
        if (next === 'wait')
          await new Promise((_, reject) =>
            signal!.addEventListener('abort', () => reject(signal!.reason as Error)),
          );
        else yield next;
      }
    },
    conversation: vi.fn(),
  };
  return { asked, assistant, remember, talk: new Conversation({ assistant } as never, remember) };
};
const last = (talk: Conversation) => talk.state.messages.at(-1)!;

test('keeps the conversation going with its id', async () => {
  const { asked, talk, remember } = setup([
    [
      start,
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
      { type: 'end', state: 'done' },
    ],
    [
      { ...start, questionId: 'q2', answerId: 'a2' },
      { type: 'end', state: 'done' },
    ],
  ]);
  expect(await talk.ask('Hi', {})).toBe(true);
  expect(last(talk)).toMatchObject({ id: 'a', state: 'done', parts: [{ text: 'Hello' }] });
  await talk.ask('More', { app: 'trip' });
  expect(asked[1]).toEqual({ text: 'More', context: { app: 'trip' }, conversationId: 'c' });
  expect(talk.state.messages.map(({ id }) => id)).toEqual(['q', 'a', 'q2', 'a2']);
  expect(remember).toHaveBeenLastCalledWith('c');
});

test('a question that was not accepted leaves nothing behind', async () => {
  const { talk } = setup([
    [new CloudError(409, 'assistant_off')],
    [new TypeError('fetch failed')],
    [start, new TypeError('gone')],
    [start],
  ]);
  expect(await talk.ask('Hi', {})).toBe(false);
  expect(talk.state).toMatchObject({ messages: [], refusal: 'off' });
  await talk.ask('Hi', {});
  expect(talk.state).toMatchObject({ messages: [], refusal: 'offline' });
  // Once accepted, a broken connection never shows as a finished answer.
  expect(await talk.ask('Hi', {})).toBe(true);
  expect(last(talk).state).toBe('failed');
  await talk.ask('Hi', {});
  expect(last(talk).state).toBe('failed');
});

test('stops, and a new conversation ignores what still arrives', async () => {
  const { talk } = setup([
    [start, { type: 'text', text: 'Half' }, 'wait'],
    [start, 'wait'],
  ]);
  const asking = talk.ask('Hi', {});
  await vi.waitFor(() => expect(last(talk).parts).toHaveLength(1));
  expect(await talk.ask('Too early', {})).toBe(false);
  talk.stop();
  await asking;
  expect(last(talk)).toMatchObject({ state: 'stopped', parts: [{ text: 'Half' }] });
  const second = talk.ask('Again', {});
  await vi.waitFor(() => expect(last(talk).id).toBe('a'));
  talk.reset();
  await second;
  expect(talk.state).toMatchObject({ messages: [], id: undefined });
});

test('shows one line for several look-ups and none for a proposal that has its card', () => {
  expect(
    shownParts([
      { type: 'tool', name: 'list_trips', ok: true },
      { type: 'tool', name: 'get_trip', ok: true },
      { type: 'tool', name: 'propose_trip', ok: false },
      { type: 'tool', name: 'propose_trip', ok: true },
      { type: 'change-set', id: 'x' },
      { type: 'tool', name: 'get_trip' },
    ]),
  ).toEqual([
    { type: 'tools', proposes: false, busy: false, ok: true },
    { type: 'change-set', id: 'x' },
    { type: 'tools', proposes: false, busy: true, ok: false },
  ]);
});

test('reads lists and paragraphs', () => {
  expect(blocks('# Plan\n\nOne\ntwo\n\n- a\n\n- b\n2. c\n3. d\n-')).toEqual([
    { lines: ['**Plan**'] },
    { lines: ['One', 'two'] },
    { list: 'ul', start: 1, lines: ['a', 'b'] },
    { list: 'ol', start: 2, lines: ['c', 'd'] },
  ]);
});
