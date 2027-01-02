import { uuid } from '@tupa/schemas';
import { backgroundPrivacy, identifier } from '@tupa/schemas/inference';
import { z } from 'zod';
import type { DB, Statement } from '../core/platform';
import { backgroundBudget, budgetInput, BudgetExhausted } from './background-budget';
import { checkpoint, type RecordJob } from './background-steps';
import { capabilities } from './capabilities';
import type { Models } from './service';

export interface BackgroundEnv {
  TUPA_MEMORY_MODELS?: string | undefined;
  TUPA_MEMORY_REMOTE?: string | undefined;
  TUPA_MEMORY_POLICY?: string | undefined;
}

const tier = z
  .strictObject({
    small: identifier,
    large: identifier,
    largeFromBytes: z.int().positive().optional(),
    onEmpty: z.boolean().default(false),
  })
  .refine((t) => t.small !== t.large && (t.largeFromBytes !== undefined || t.onEmpty));
const route = z.union([identifier, tier]).optional();
const routes = z.strictObject({
  ocr: route,
  vision: route,
  transcribe: route,
  // Query and document vectors must always use the same embedding space.
  embed: identifier.optional(),
  visionWhen: z.literal('ocr-empty').optional(),
});
const task = z.enum(['ocr', 'vision', 'transcribe', 'embed']);
type Task = z.infer<typeof task>;
type Profile = ReturnType<Models['list']>[number];
type Output<K extends Task> = z.output<(typeof capabilities)[K]['output']>;
const policyInput = z.strictObject({
  maxConcurrentJobs: z.int().positive().optional(),
  privacy: backgroundPrivacy.default('approved'),
  localOnlyZones: z.array(uuid).default([]),
  localOnlyTypes: z.array(z.string().min(1)).default([]),
  budget: budgetInput.optional(),
});
const approval = z.strictObject({
  zone: uuid,
  endpoint: z.url(),
  tasks: z.array(task).optional(),
  types: z.array(z.string().min(1)).optional(),
});

interface Source {
  db: DB;
  type?: string | undefined;
  live?: Statement;
  job?: RecordJob;
}

function inputBytes(input: unknown) {
  const data = (input as { data?: unknown })?.data;
  if (typeof data !== 'string') return 0;
  return (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
}
function empty(output: Output<Task>) {
  if ('vector' in output) return false;
  if ('text' in output) return !output.text.trim() && !output.segments?.some((s) => s.text.trim());
  if (output.ocr?.trim()) return false;
  if ('caption' in output && output.caption?.trim()) return false;
  return !('tags' in output && output.tags?.some((tag) => tag.trim()));
}

/** One installation policy for all apps. Nothing in a record can select a model or enlarge a grant. */
export function backgroundScheduler(env: BackgroundEnv, models: Models) {
  const policy = policyInput.parse(JSON.parse(env.TUPA_MEMORY_POLICY || '{}'));
  const budget = backgroundBudget(policy.budget ?? budgetInput.parse({}));
  const approvals = z.array(approval).parse(JSON.parse(env.TUPA_MEMORY_REMOTE || '[]'));
  const auto = env.TUPA_MEMORY_MODELS === 'auto';
  const selected = routes.parse(auto ? {} : JSON.parse(env.TUPA_MEMORY_MODELS || '{}'));
  const profiles = models.list();
  function pick(name: Task, alias?: string) {
    const profile = profiles.find(
      (p) =>
        (auto
          ? !p.requiresApproval && (policy.privacy !== 'no-http' || !p.endpoint)
          : p.id === alias) && p.tasks.includes(name),
    );
    if (alias !== undefined && !profile) throw Error('unknown_task');
    if (profile) budget.price(name, profile.id, profile.requiresApproval);
    return profile;
  }
  const plans = new Map(
    task.options.map((name) => {
      const choice = selected[name];
      const pair = typeof choice === 'object' ? choice : undefined;
      const small = pick(name, typeof choice === 'string' ? choice : pair?.small);
      const large = pair && pick(name, pair.large);
      return [name, { small, large, pair }] as const;
    }),
  );
  const ocrFirst = selected.visionWhen === 'ocr-empty';
  const ocrPlan = plans.get('ocr')!;
  if (
    ocrFirst &&
    (!ocrPlan.small ||
      ocrPlan.small.requiresApproval ||
      ocrPlan.large?.requiresApproval ||
      !plans.get('vision')!.small)
  )
    throw Error('invalid_vision_policy');

  function localAllowed(profile: Profile) {
    return !profile.requiresApproval && (!profile.endpoint || policy.privacy !== 'no-http');
  }
  return {
    maxConcurrentJobs: policy.maxConcurrentJobs,
    checkpointedInference:
      !!policy.budget && Array.from(plans.values()).some(({ small }) => !!small),
    status: (db: DB) => budget.status(db, policy.privacy),
    // Personal memory has an explicit, locally pinned model. Never substitute another profile.
    async capture(source: Source, id: string, input: unknown) {
      const p = profiles.find((item) => item.id === id && item.tasks.includes('chat'));
      if (!p || !localAllowed(p)) throw Error('local_chat_required');
      return models.invoke(
        { version: 1, model: id, task: 'chat', input },
        AbortSignal.timeout(20000),
        async () => {
          await budget.reserve(source.db, 'chat', id, false, false, source.live);
        },
      );
    },
    forZone(zone: string, admin: boolean, source?: Source) {
      let resumeAt: number | undefined;
      function allowed(name: Task, p?: Profile) {
        if (!admin || !p) return;
        if (localAllowed(p)) return p;
        if (
          !p.requiresApproval ||
          policy.privacy !== 'approved' ||
          policy.localOnlyZones.includes(zone)
        )
          return;
        const type = source?.type;
        if (type ? policy.localOnlyTypes.includes(type) : policy.localOnlyTypes.length) return;
        if (
          approvals.some(
            (a) =>
              a.zone === zone &&
              a.endpoint === p.endpoint &&
              (!a.tasks || a.tasks.includes(name)) &&
              (!a.types || (type && a.types.includes(type))),
          )
        )
          return p;
      }
      function primary(name: Task) {
        return allowed(name, plans.get(name)?.small);
      }
      async function run<K extends Task>(
        name: K,
        input: unknown,
        primaryOnly = false,
      ): Promise<Output<K>> {
        const small = primary(name);
        if (!small || !source) throw Error('task_not_enabled');
        const { pair, large } = plans.get(name)!;
        const deep = primaryOnly ? undefined : allowed(name, large);
        const invoke = async (p: Profile) => {
          const step =
            policy.budget && source.job && source.live
              ? await checkpoint(source.db, source.job, source.live, p, name, input)
              : undefined;
          const { output } = await models.invoke(
            {
              version: 1,
              model: p.id,
              task: name,
              input,
              ...(p.requiresApproval ? { approvedEndpoint: p.endpoint } : {}),
            },
            AbortSignal.timeout(20000),
            async () => {
              const saved = await step?.read();
              if (saved) return saved;
              await budget.reserve(
                source.db,
                name,
                p.id,
                p.requiresApproval,
                p === large,
                source.live,
              );
            },
          );
          const result = capabilities[name].output.parse(output) as Output<K>;
          await step?.save(result);
          return result;
        };
        try {
          if (deep && pair?.largeFromBytes && inputBytes(input) >= pair.largeFromBytes) {
            try {
              return await invoke(deep);
            } catch (error) {
              // Only a pre-dispatch budget refusal can fall back to the small route.
              if (
                !(error instanceof BudgetExhausted) ||
                (!deep.requiresApproval && small.requiresApproval)
              )
                throw error;
            }
          }
          const first = await invoke(small);
          if (deep && pair?.onEmpty && empty(first)) return await invoke(deep);
          return first;
        } catch (error) {
          if (error instanceof BudgetExhausted) resumeAt = error.resetsAt;
          throw error;
        }
      }
      return {
        run,
        primary,
        ocrFirst,
        has: (name: Task) => !!primary(name),
        deferred: () => resumeAt,
      };
    },
  };
}
