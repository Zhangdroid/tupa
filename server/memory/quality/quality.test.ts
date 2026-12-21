import { afterEach, expect, it, vi } from 'vite-plus/test';
import type { Mutation, Payload } from '@tupa/schemas';
import { chatTask } from '../../ai/contracts';
import type { ModelEnv } from '../../ai/config';
import type { Extensions } from '../../core/extensions';
import { digest } from '../../core/platform';
import { fixture } from '../../runtime/test-installation';
import type { MemoryEnv } from '../engine';
import { processJobs } from '../jobs';
import { captureOne } from '../personal';
import baseline from './baseline.json';
import contextQuestions from './context.json';
import facts from './facts.json';
import library from './library.json';

afterEach(() => vi.useRealTimers());

type Record = [type: string, payload: Payload];
interface Question {
  id: string;
  kind: string;
  q: string;
  relevant?: string[];
  outdated?: string[];
  answer?: [state: string, key?: string];
}
interface Fact {
  id: string;
  text: string;
  quote?: string[];
  claim?: string[];
  none?: string;
}
const records = Object.entries(library.records as unknown as { [key: string]: Record });
const questions = library.questions as unknown as Question[];
const samples: Fact[] = facts;
const measure = process.env.TUPA_QUALITY === '1';
const uuid = (n: number) => '01900000-0000-7000-8000-' + n.toString(16).padStart(12, '0');
const mean = (values: number[]) =>
  Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3));
const freeze = () => vi.useFakeTimers({ toFake: ['Date'], now: new Date(library.now) });

/** Scores one question from 0 to 1 against labels that never look at the ranking. */
async function searchQuality(env: MemoryEnv & ModelEnv = {}) {
  freeze();
  const { client, platform } = await fixture({ version: 1 }, env);
  const image = new Uint8Array([1, 2, 3]).buffer;
  const assetId = await digest(image);
  await client.upload(assetId, image);
  const keys = new Map(records.map(([key], i) => [uuid(i + 1), key]));
  const mutations = records.map(([, [type, patch]], i): Mutation => ({
    id: uuid(i + 1),
    op: uuid(i + 1 + records.length),
    type: 'tupa.' + type,
    patch: type === 'photo' ? { ...patch, assetId } : patch,
  }));
  for (let i = 0; i < mutations.length; i += 10) await client.push(mutations.slice(i, i + 10));
  while ((await processJobs(platform, 10)).processed);
  expect(await client.memoryStatus()).toMatchObject({
    pending: 0,
    failed: 0,
    indexed: records.length,
  });

  // The same library, asked as an assistant would: is there anything worth reading?
  const context = [];
  for (const { id, q, relevant = [] } of [
    ...questions.filter((question) => !question.answer),
    ...(contextQuestions as Question[]),
  ]) {
    const { state, sources } = await client.memoryContext({ q });
    const found = sources.map((source) => keys.get(source.recordId)!);
    const right = relevant.length
      ? found.some((key) => relevant.includes(key))
      : state === 'none' || state === 'uncertain';
    context.push({ id, q, relevant, state, found, right });
  }
  const answerable = context.filter((c) => c.relevant.length);
  const absent = context.filter((c) => !c.relevant.length);
  const share = (all: unknown[], some: unknown[]) => mean([some.length / all.length]);

  const results: (Question & {
    score: number;
    confidentlyWrong: boolean;
    state: string | undefined;
    found: string[];
  })[] = [];
  for (const question of questions) {
    const { items, answer, coverage } = await client.searchMemory({ q: question.q });
    if (env.TUPA_MEMORY_MODELS) expect(coverage.vectors).toBe('ready');
    const found = items.map((item) => keys.get(item.recordId)!);
    const { relevant = [], outdated = [], answer: expected } = question;
    let score: number;
    let confidentlyWrong = false;
    if (expected) {
      const [state, key] = expected;
      const actual = answer?.state === 'match' ? keys.get(answer.recordId!) : undefined;
      score = Number(answer?.state === state && actual === key);
      confidentlyWrong = answer?.state === 'match' && !score;
    } else if (!relevant.length) {
      score = Number(!found.length);
    } else if (outdated.length) {
      const rank = (key: string) => (found.includes(key) ? found.indexOf(key) : Infinity);
      score = Number(
        Math.min(...relevant.map(rank)) < Math.min(...outdated.map(rank), found.length),
      );
    } else {
      score = found.slice(0, 5).filter((key) => relevant.includes(key)).length / relevant.length;
    }
    results.push({ ...question, score, confidentlyWrong, state: answer?.state, found });
  }
  const kinds = [...new Set(questions.map((q) => q.kind))].map((kind) => [
    kind,
    mean(results.filter((r) => r.kind === kind).map((r) => r.score)),
  ]);
  return {
    scores: Object.fromEntries(kinds),
    misses: results.filter((r) => r.score < 1).map((r) => r.id),
    confidentlyWrong: results.filter((r) => r.confidentlyWrong).map((r) => r.id),
    context: {
      // Questions with an answer: the right record was handed over.
      supplied: share(
        answerable,
        answerable.filter((c) => c.right),
      ),
      // Questions without an answer: nothing was presented as relevant.
      declined: share(
        absent,
        absent.filter((c) => c.right),
      ),
      empty: share(
        absent,
        absent.filter((c) => c.state === 'none'),
      ),
      unrelatedPerQuestion: mean(
        answerable.map((c) => c.found.filter((key) => !c.relevant.includes(key)).length),
      ),
      misses: context.filter((c) => !c.right).map((c) => c.id),
    },
    results,
    contextResults: context,
  };
}

/** Runs the production extraction once per note and compares it with the labels. */
async function factQuality(env: ModelEnv = {}, extension?: Extensions) {
  freeze();
  const { client, platform } = await fixture(extension, env);
  const { id, protocol, model, endpoint } = platform.models
    .list()
    .find((p) => p.tasks.includes('chat'))!;
  const { id: ruleId } = await client.enablePersonalMemory({
    zoneId: client.credentials.zoneId!,
    type: 'tupa.note',
    model: { id, protocol, model, ...(endpoint ? { endpoint } : {}) },
    includeExisting: true,
    confirm: true,
  });
  const keys = new Map<string, string>();
  for (const sample of samples)
    keys.set(
      (await client.create('tupa.note', { title: 'Note', content: sample.text })).id,
      sample.id,
    );
  for (let i = 0; i < samples.length; i++) await captureOne(platform);
  const { items } = await client.personalMemories({ ruleId, limit: 50 });
  const { items: rules } = await client.memoryRules();
  const saved = new Map(items.map((item) => [keys.get(item.recordId)!, item]));
  const includes = (text: string, options: string[]) =>
    options.some((option) => text.toLowerCase().includes(option.toLowerCase()));
  const results = samples.map(({ id, text, quote = [], claim = [], none }) => {
    const item = saved.get(id);
    const outcome = none
      ? item
        ? 'invented'
        : 'abstained'
      : !item
        ? 'missed'
        : includes(item.quote, quote) && includes(item.claim, claim)
          ? 'correct'
          : 'wrong';
    return { id, outcome, none, text, ...(item && { claim: item.claim, quote: item.quote }) };
  });
  const count = (outcome: string) => results.filter((r) => r.outcome === outcome).length;
  const positives = samples.filter((s) => !s.none).length;
  return {
    recall: mean([count('correct') / positives]),
    precision: items.length ? mean([count('correct') / items.length]) : null,
    abstained: mean([count('abstained') / (samples.length - positives)]),
    // Invalid JSON, a quote that is not in the note, or a timeout. Never saved.
    rejected: rules[0]!.pending + rules[0]!.failed,
    results,
  };
}

it('labels only records that exist', () => {
  const known = new Set(records.map(([key]) => key));
  const labels = questions.flatMap(({ relevant = [], outdated = [], answer }) => [
    ...relevant,
    ...outdated,
    ...(answer?.[1] ? [answer[1]] : []),
  ]);
  expect(labels.filter((key) => !known.has(key))).toEqual([]);
  expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
  for (const { text, quote = [], none } of samples) {
    expect(!!none).toBe(!quote.length);
    expect(quote.filter((part) => !text.includes(part))).toEqual([]);
  }
});

// Exact lists. A new miss is a regression. A fixed miss must be removed from baseline.json,
// so that it cannot come back unnoticed.
it('keeps search quality at the recorded baseline without a model', async () => {
  const { results, contextResults, ...summary } = await searchQuality();
  if (measure)
    console.log(JSON.stringify({ search: 'text only', ...summary, results, contextResults }));
  expect(summary).toEqual(baseline);
}, 30000);

it('scores correct, wrong, invented and missing facts', async () => {
  const replies = new Map<string, unknown>([
    ['allergy', { claim: 'Allergic to penicillin', quote: 'allergic to penicillin' }],
    ['language', { claim: 'The class was slow', quote: 'The class was slow' }],
    ['pet', { claim: 'Has a dog', quote: 'not in the note' }],
    ['none-weather', { claim: 'The bus is late', quote: 'the bus was late' }],
  ]);
  const { results, ...summary } = await factQuality(
    {},
    {
      version: 1,
      profiles: [{ version: 1, id: 'fake', protocol: 'fake', model: 'fake', tasks: ['chat'] }],
      models: [
        {
          version: 1,
          id: 'fake',
          transport: 'in-process',
          tasks: [
            chatTask(async ({ messages }) => {
              const { id } = samples.find((s) => s.text === messages[0]!.content)!;
              return { text: JSON.stringify(replies.get(id) ?? null), reason: 'stop' };
            }),
          ],
        },
      ],
    },
  );
  expect(summary).toEqual({ recall: 0.056, precision: 0.333, abstained: 0.95, rejected: 1 });
  expect(Object.fromEntries(results.map((r) => [r.id, r.outcome]))).toMatchObject({
    allergy: 'correct',
    language: 'wrong',
    pet: 'missed',
    'none-weather': 'invented',
    'none-quiz': 'abstained',
  });
}, 30000);

// Models differ between hosts, so real runs report scores and have no pass mark.
const { TUPA_AI, TUPA_AI_MODEL, TUPA_MODELS, TUPA_MEMORY_MODELS } = process.env;
it.runIf(measure && TUPA_MEMORY_MODELS)(
  'measures search with the configured embedding model',
  async () => {
    const report = await searchQuality({ TUPA_AI, TUPA_AI_MODEL, TUPA_MODELS, TUPA_MEMORY_MODELS });
    console.log(JSON.stringify({ search: 'text and embeddings', ...report }));
  },
  600000,
);
it.runIf(measure && TUPA_AI)(
  'measures fact extraction with the configured chat model',
  async () => {
    console.log(
      JSON.stringify({ facts: await factQuality({ TUPA_AI, TUPA_AI_MODEL, TUPA_MODELS }) }),
    );
  },
  600000,
);
