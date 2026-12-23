import {
  assistantQuestion,
  type AssistantContext,
  type AssistantEvent,
  type AssistantFailure,
  type AssistantMessage,
  type AssistantPart,
} from '@tupa/schemas/assistant';
import type { UnderstandInput } from '@tupa/schemas/understanding';
import type { Context } from 'hono';
import { json, session } from '../api/request';
import type { CloudApp } from '../api/types';
import { rateLimit } from '../auth/credentials';
import { id, requireThat, type Platform, type Principal } from '../core/platform';
import { candidates } from './models';
import { run, type Answerer, type Past } from './run';
import {
  currentChoice,
  forgetChoice,
  mayUseOwnAddress,
  models,
  readChoice,
  saveChoice,
  shown,
} from './settings';
import { assistantTools, changeSetLines } from './tools';
import { tierOf, understand, understandingOf, usable } from './understand';
import type { Item } from './wire';

/** An answer may take this long. After that a `running` one was left behind by a lost connection. */
const longest = 5 * 60 * 1000;
/** Two messages for each question. A new conversation answers better long before this. */
const most = 400;

interface Row {
  id: string;
  seq: number;
  role: 'user' | 'assistant';
  state: AssistantMessage['state'];
  body: string;
  replay: string | null;
  created: number;
}
interface Body {
  parts: AssistantPart[];
  failure?: AssistantFailure;
}
const iso = (time: number) => new Date(time).toISOString();
const abandoned = (row: Row) => row.state === 'running' && row.created < Date.now() - longest;

export function assistantRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;
  const own = app.basePath('/v1/assistant');
  const person = (p: Principal) => {
    session(p);
    requireThat(!p.guest, 403, 'session_required');
    return p.user;
  };
  const conversation = async (user: string, key: string) => {
    const [row] = await db.all<{ id: string; title: string; updated: number }>(
      'SELECT id,title,updated FROM assistant_conversations WHERE id=? AND user=?',
      key,
      user,
    );
    requireThat(row, 404, 'conversation_not_found');
    return row;
  };
  const messages = async (key: string) =>
    (
      await db.all<Row>(
        `SELECT id,seq,role,state,body,replay,created FROM assistant_messages
         WHERE conversation=? ORDER BY seq DESC LIMIT ?`,
        key,
        most,
      )
    ).reverse();

  own.get('/', async (c) => {
    const p = c.get('principal');
    const choice = await readChoice(platform, person(p));
    const small = platform.smallModel;
    return c.json({
      settings: choice ? shown(choice) : null,
      ownAddress: mayUseOwnAddress(p),
      server: small
        ? { model: small.model, host: small.host, renewsAt: small.renews().toISOString() }
        : null,
    });
  });
  own.put('/settings', async (c) => {
    const p = c.get('principal');
    await rateLimit(platform, 'assistant-settings', person(p), 40);
    return c.json(await saveChoice(platform, p, await json(c)));
  });
  own.delete('/settings', async (c) => {
    await forgetChoice(platform, person(c.get('principal')));
    return c.body(null, 204);
  });
  own.get('/models', async (c) => {
    const user = person(c.get('principal'));
    await rateLimit(platform, 'assistant-settings', user, 40);
    const choice = await readChoice(platform, user);
    requireThat(choice, 409, 'assistant_off');
    return c.json(await models(platform, choice));
  });

  own.get('/understanding', async (c) =>
    c.json(await understandingOf(platform, person(c.get('principal')))),
  );
  own.post('/understanding', async (c) => {
    const user = person(c.get('principal'));
    await rateLimit(platform, 'assistant-understanding', user, 200);
    return c.json(
      await understand(
        platform,
        c.get('principal'),
        (await json(c)) as UnderstandInput,
        c.req.raw.signal,
      ),
    );
  });

  own.get('/conversations', async (c) => {
    const rows = await db.all<{ id: string; title: string; updated: number }>(
      `SELECT id,title,updated FROM assistant_conversations WHERE user=?
       ORDER BY updated DESC,id DESC LIMIT 100`,
      person(c.get('principal')),
    );
    return c.json({
      items: rows.map((row) => ({ id: row.id, title: row.title, updatedAt: iso(row.updated) })),
    });
  });
  own.get('/conversations/:id', async (c) => {
    const row = await conversation(person(c.get('principal')), c.req.param('id'));
    const rows = await messages(row.id);
    return c.json({
      id: row.id,
      title: row.title,
      updatedAt: iso(row.updated),
      messages: rows.map((message) => {
        const { parts, failure } = JSON.parse(message.body) as Body;
        return {
          id: message.id,
          role: message.role,
          state: abandoned(message) ? 'stopped' : message.state,
          parts,
          ...(failure ? { failure } : {}),
          createdAt: iso(message.created),
        };
      }),
    });
  });
  own.delete('/conversations/:id', async (c) => {
    const row = await conversation(person(c.get('principal')), c.req.param('id'));
    await db.run('DELETE FROM assistant_conversations WHERE id=?', row.id);
    return c.body(null, 204);
  });

  own.post('/questions', async (c) => {
    const p = c.get('principal');
    const user = person(p);
    const input = assistantQuestion.parse(await json(c));
    await rateLimit(platform, 'assistant-question', user, 120);
    const choice = await readChoice(platform, user);
    // Someone who chose a model never gets another one without knowing, even when its key is lost.
    const small = choice ? undefined : platform.smallModel;
    requireThat(small || usable(choice), 409, 'assistant_off');

    const now = Date.now();
    const rows = input.conversationId
      ? await messages((await conversation(user, input.conversationId)).id)
      : [];
    const last = rows.at(-1);
    requireThat((last?.seq ?? 0) < most, 409, 'conversation_full');
    const changes = await changeSetLines(
      platform,
      p,
      rows.flatMap((row) =>
        (JSON.parse(row.body) as Body).parts.flatMap((part) =>
          part.type === 'change-set' ? [part.id] : [],
        ),
      ),
    );
    const latest = last
      ? (JSON.parse(last.body) as Body).parts.flatMap((part) =>
          part.type === 'change-set' ? (changes.get(part.id) ?? []) : [],
        )
      : [];
    const text = `${situation(input.context, latest, now)}\n\n${input.text}`;
    const [conversationId, questionId, answerId] = [input.conversationId ?? id(), id(), id()];
    const seq = (last?.seq ?? 0) + 1;
    const title = input.text.replace(/\s+/g, ' ').slice(0, 80);
    const insert =
      'INSERT INTO assistant_messages(id,conversation,seq,role,state,body,replay,created) VALUES (?,?,?,?,?,?,?,?)';
    try {
      await db.batch([
        // Whoever asks again no longer waits for the answer before, which may also have been cut off.
        [
          "UPDATE assistant_messages SET state='stopped' WHERE conversation=? AND state='running'",
          conversationId,
        ],
        input.conversationId
          ? ['UPDATE assistant_conversations SET updated=? WHERE id=?', now, conversationId]
          : [
              'INSERT INTO assistant_conversations(id,user,title,created,updated) VALUES (?,?,?,?,?)',
              conversationId,
              user,
              title,
              now,
              now,
            ],
        [
          insert,
          questionId,
          conversationId,
          seq,
          'user',
          'done',
          JSON.stringify({ parts: [{ type: 'text', text: input.text }] } satisfies Body),
          JSON.stringify({ items: [{ role: 'user', content: text }] }),
          now,
        ],
        [
          insert,
          answerId,
          conversationId,
          seq + 1,
          'assistant',
          'running',
          JSON.stringify({ parts: [] } satisfies Body),
          null,
          now,
        ],
      ]);
    } catch (error) {
      // Another window asked at the same moment and took this place.
      const [taken] = await db.all(
        'SELECT 1 FROM assistant_messages WHERE conversation=? AND seq=?',
        conversationId,
        seq,
      );
      requireThat(!taken, 409, 'conversation_busy');
      throw error;
    }
    const past = rows.map(({ role, body, replay }): Past => ({
      role,
      parts: (JSON.parse(body) as Body).parts,
      replay: replay ? (JSON.parse(replay) as { fingerprint?: string; items: Item[] }) : undefined,
    }));

    const stop = new AbortController();
    const signal = AbortSignal.any([c.req.raw.signal, stop.signal, AbortSignal.timeout(longest)]);
    return new Response(
      events(
        c,
        async (emit) => {
          emit({ type: 'start', conversationId, questionId, answerId });
          const asked = rows.findLast(({ role }) => role === 'user');
          const before = (asked && (JSON.parse(asked.body) as Body))?.parts[0];
          const current = () => currentChoice(platform, p, choice, answerId);
          const answerWith = (answerer: Answerer) =>
            run(
              platform,
              answerer,
              assistantTools(platform, p, [...changes.keys()]),
              { text, past, changeSets: changes },
              emit,
              signal,
              current,
              (parts) =>
                db
                  .run(
                    "UPDATE assistant_messages SET body=? WHERE id=? AND state='running'",
                    JSON.stringify({ parts }),
                    answerId,
                  )
                  .then(() => {}),
            );
          const fromChoice = async (chosen: NonNullable<typeof choice>) => {
            const tier = await tierOf(
              platform,
              chosen,
              { text: input.text, before: before?.type === 'text' ? before.text : undefined },
              signal,
              current,
            );
            const [first, ...others] = candidates(chosen, tier);
            let outcome = await answerWith({ ...chosen, model: first! });
            // Not every key can use every model, and providers retire them.
            for (const model of others) {
              if (outcome.failure !== 'model_missing' || outcome.parts.length) break;
              outcome = await answerWith({ ...chosen, model });
            }
            return outcome;
          };
          const outcome = await (choice ? fromChoice(choice) : answerWith(small!));
          const { state, failure, parts, replay } = outcome;
          await db.run(
            "UPDATE assistant_messages SET state=?,body=?,replay=? WHERE id=? AND state='running'",
            state,
            JSON.stringify({ parts, ...(failure ? { failure } : {}) } satisfies Body),
            replay ? JSON.stringify(replay) : null,
            answerId,
          );
          emit({ type: 'end', state, ...(failure ? { failure } : {}) });
        },
        stop,
      ),
      {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          // Proxies would otherwise collect the answer before they pass it on.
          'Cache-Control': 'no-store, no-transform',
          'X-Accel-Buffering': 'no',
        },
      },
    );
  });
}

/** What the model should know about this moment. The titles come from the person's own records. */
function situation({ app, open, timeZone }: AssistantContext, changes: string[], now: number) {
  let zone = timeZone ?? 'UTC';
  let time;
  const format = () =>
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'full', timeStyle: 'short' });
  try {
    time = format().format(now);
  } catch {
    zone = 'UTC';
    time = format().format(now);
  }
  const line = (text: string) => text.replace(/[<>\s]+/g, ' ').trim();
  return [
    '<context>',
    `Now: ${time} (${zone})`,
    ...(app ? [`App: ${line(app)}`] : []),
    ...(open
      ? [`Open on the screen: ${line(open.title)} (${line(open.type)}, id ${open.id})`]
      : []),
    ...changes.map((change) => `Your last proposal: ${line(change)}`),
    '</context>',
  ].join('\n');
}

/** Sends events until the work ends. Leaving the page stops the work. */
function events(
  c: Context,
  work: (emit: (event: AssistantEvent) => void) => Promise<void>,
  stop: AbortController,
) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const write = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          open = false;
        }
      };
      // Thinking can be silent for longer than some proxies wait.
      const beat = setInterval(() => write(': \n\n'), 15_000);
      const working = work((event) => write(`data: ${JSON.stringify(event)}\n\n`))
        .catch(() => {
          console.error(JSON.stringify({ event: 'assistant_not_saved' }));
          write('data: {"type":"end","state":"failed","failure":"failed"}\n\n');
        })
        .finally(() => {
          clearInterval(beat);
          if (open)
            try {
              controller.close();
            } catch {
              // The page is gone.
            }
        });
      try {
        // Workers otherwise ends with the connection, before the last words are saved.
        c.executionCtx.waitUntil(working);
      } catch {
        // Only Workers has this. Elsewhere the work goes on by itself.
      }
    },
    cancel() {
      stop.abort();
    },
  });
}
