import type { DB } from '../storage/contracts';
import { dailyNeurons } from './workers-ai-config';
import { DailyLimit, type SmallModel } from './small';

/** Part of the binding that Cloudflare gives a Worker. */
export interface WorkersAI {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

/** Neurons for a million tokens. See https://developers.cloudflare.com/workers-ai/platform/pricing/ */
const reader = { model: '@cf/google/gemma-4-26b-a4b-it', input: 9091, output: 27273 };

const day = 24 * 60 * 60 * 1000;
/** Thousandths of a neuron, because one line needs only a few. */
const cost = (input: number, output: number) =>
  Math.ceil((input * reader.input + output * reader.output) / 1000);

interface Usage {
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
  neurons?: unknown;
}
interface Answer {
  choices?: { message?: { content?: unknown } }[];
  response?: unknown;
  usage?: Usage;
}
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** Conversations leave this much of a day to the lines that fill a form, which need far less. */
const forLines = 1 / 8;
/** Room for a proposal with many plans. */
const longestAnswer = 6000;

/**
 * Passes an answer on and settles with the usage near its end. When the person stops, the rest is
 * still read without them, because only then is it known what the answer cost.
 */
function billed(
  source: ReadableStream<Uint8Array>,
  settle: (usage?: Usage) => Promise<void>,
  signal: AbortSignal,
) {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  let usage: Usage | undefined;
  let settled = false;
  const next = async () => {
    const { done, value } = await reader.read();
    const lines = (rest + decoder.decode(value, { stream: !done })).split('\n');
    rest = lines.pop()!;
    let ended = done;
    for (const line of lines) {
      if (line.startsWith('data: [DONE]')) ended = true;
      else if (line.startsWith('data:') && line.includes('"usage"'))
        try {
          usage = (JSON.parse(line.slice(5)) as Answer).usage ?? usage;
        } catch {
          // Whoever reads the answer finds out that it is broken.
        }
    }
    if (ended && !settled) {
      settled = true;
      await settle(usage);
    }
    return value;
  };
  const finish = async () => {
    while (await next());
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const leave = () => {
        controller.error(signal.reason);
        finish().catch(() => {});
      };
      if (signal.aborted) leave();
      else signal.addEventListener('abort', leave, { once: true });
    },
    async pull(controller) {
      const value = await next();
      if (signal.aborted) return;
      if (value) controller.enqueue(value);
      else controller.close();
    },
    cancel() {
      finish().catch(() => {});
    },
  });
}

/**
 * A small model at Cloudflare. The free allowance of an account starts again at midnight UTC. Beyond
 * it a paid account is charged, so every request first takes what it may need at most from the day.
 */
export function workersAI(ai: WorkersAI, db: DB, setting?: string): SmallModel {
  const daily = dailyNeurons(setting) * 1000;
  const today = () => Math.floor(Date.now() / day);

  /** Takes the most that a request can cost, and gives back a way to correct it with the bill. */
  async function take(content: unknown, maxTokens: number, limit: number) {
    const date = today();
    const key = `workers-ai:${date}`;
    // A token is at least one byte, and every message adds a few of its own.
    const bytes = new TextEncoder().encode(JSON.stringify(content)).length;
    const reserved = cost(bytes + 200, maxTokens);
    const [row] =
      reserved > limit
        ? []
        : await db.all(
            `INSERT INTO limits(key,count,expires) VALUES (?,?,?)
             ON CONFLICT(key) DO UPDATE SET count=count+excluded.count
             WHERE count+excluded.count<=? RETURNING count`,
            key,
            reserved,
            (date + 2) * day,
            limit,
          );
    if (!row) throw new DailyLimit();
    // Without a bill the whole reserve counts as used.
    return async ({ prompt_tokens: input, completion_tokens: output, neurons }: Usage = {}) => {
      const used = count(neurons)
        ? Math.ceil(neurons * 1000)
        : count(input) && count(output)
          ? cost(input, output)
          : reserved;
      if (used !== reserved)
        await db.run('UPDATE limits SET count=max(0,count+?) WHERE key=?', used - reserved, key);
    };
  }
  /** The binding knows no signal, so whoever left stops waiting. */
  const orLeft = <T>(work: Promise<T>, signal: AbortSignal) =>
    Promise.race([
      work,
      new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(Error('aborted')), { once: true });
      }),
    ]);

  return {
    model: reader.model.split('/').at(-1)!,
    host: 'cloudflare.com',
    company: 'Cloudflare',
    terms: 'https://developers.cloudflare.com/workers-ai/platform/data-usage/',
    renews: () => new Date((today() + 1) * day),
    async read({ messages, schema, maxTokens }, signal) {
      signal.throwIfAborted();
      const settle = await take([messages, schema], maxTokens, daily);
      const content = await orLeft(
        ai
          .run(reader.model, {
            messages,
            response_format: {
              type: 'json_schema',
              json_schema: { name: 'answer', strict: true, schema },
            },
            temperature: 0,
            max_tokens: maxTokens,
            chat_template_kwargs: { enable_thinking: false },
          })
          .then(async (value) => {
            const answer = value as Answer;
            await settle(answer.usage);
            return answer.choices?.[0]?.message?.content ?? answer.response;
          }),
        signal,
      );
      return typeof content === 'string' ? (JSON.parse(content) as unknown) : content;
    },
    async converse(request, signal) {
      signal.throwIfAborted();
      const settle = await take(request, longestAnswer, daily * (1 - forLines));
      const stream = await orLeft(
        ai.run(reader.model, {
          ...request,
          stream: true,
          stream_options: { include_usage: true },
          max_tokens: longestAnswer,
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal,
      );
      if (!(stream instanceof ReadableStream)) throw Error('invalid_answer');
      return billed(stream as ReadableStream<Uint8Array>, settle, signal);
    },
  };
}
