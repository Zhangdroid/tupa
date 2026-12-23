import type { DB } from '../storage/contracts';
import { dailyNeurons } from './workers-ai-config';
import type { SmallModel } from './small';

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

interface Answer {
  choices?: { message?: { content?: unknown } }[];
  response?: unknown;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; neurons?: unknown };
}
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * A small model at Cloudflare. The free allowance of an account starts again at midnight UTC. Beyond
 * it a paid account is charged, so every request first takes what it may need at most from the day.
 */
export function workersAI(ai: WorkersAI, db: DB, setting?: string): SmallModel {
  const limit = dailyNeurons(setting) * 1000;
  async function take(key: string, amount: number, expires: number) {
    if (amount > limit) return false;
    const [row] = await db.all(
      `INSERT INTO limits(key,count,expires) VALUES (?,?,?)
       ON CONFLICT(key) DO UPDATE SET count=count+excluded.count
       WHERE count+excluded.count<=? RETURNING count`,
      key,
      amount,
      expires,
      limit,
    );
    return Boolean(row);
  }
  return {
    model: reader.model.split('/').at(-1)!,
    host: 'cloudflare.com',
    async read({ messages, schema, maxTokens }, signal) {
      signal.throwIfAborted();
      const today = Math.floor(Date.now() / day);
      const key = `workers-ai:${today}`;
      // A token is at least one byte, and every message adds a few of its own.
      const bytes = new TextEncoder().encode(JSON.stringify([messages, schema])).length;
      const reserved = cost(bytes + 200, maxTokens);
      if (!(await take(key, reserved, (today + 2) * day))) throw Error('daily_limit');
      const left = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(Error('aborted')), { once: true });
      });
      const running = ai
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
          const { prompt_tokens: input, completion_tokens: output, neurons } = answer.usage ?? {};
          const used = count(neurons)
            ? Math.ceil(neurons * 1000)
            : count(input) && count(output)
              ? cost(input, output)
              : reserved; // Without a bill the whole reserve counts as used.
          await db.run('UPDATE limits SET count=max(0,count+?) WHERE key=?', used - reserved, key);
          return answer.choices?.[0]?.message?.content ?? answer.response;
        });
      const content = await Promise.race([running, left]);
      return typeof content === 'string' ? (JSON.parse(content) as unknown) : content;
    },
  };
}
