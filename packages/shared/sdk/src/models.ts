import { uuid } from '@tupa/schemas';
import { revokeAppGrantsInput } from '@tupa/schemas/evidence';
import {
  inferencePlan,
  modelProfile,
  identifier,
  chatOutput,
  type InferencePlan,
  type ChatOutput,
} from '@tupa/schemas/inference';
import type { TupaClient } from './index';

type Catalog = Awaited<ReturnType<TupaClient['models']>>;
type Destination = InferencePlan['destination'];
export type ModelCapability = Pick<
  InferencePlan,
  'model' | 'runtimeModel' | 'task' | 'protocol' | 'destination' | 'endpoint' | 'requiresApproval'
>;

function destination(endpoint?: string): Destination {
  if (endpoint === undefined) return 'in-process';
  const url = new URL(endpoint);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.href.includes('?') ||
    url.href.includes('#') ||
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
  )
    throw Error('invalid_model_endpoint');
  return local ? 'loopback' : 'remote';
}

function schema(value: unknown) {
  return (
    typeof value === 'boolean' ||
    (value !== null && typeof value === 'object' && !Array.isArray(value))
  );
}

// Only match explicitly advertised contracts. The host validates each input
// during planning and retains authority to deny execution.
export function compatibleModels(
  catalog: Catalog,
  task: string,
  filter: { protocol?: string; destination?: Destination } = {},
): ModelCapability[] {
  if (catalog.version !== 1 || !Array.isArray(catalog.items) || !identifier.safeParse(task).success)
    throw Error('invalid_model_catalog');
  const seen = new Set<string>();
  const found: ModelCapability[] = [];
  for (const { requiresApproval, contracts, ...raw } of catalog.items) {
    const profile = modelProfile.safeParse(raw);
    if (!profile.success || seen.has(profile.data.id)) throw Error('invalid_model_catalog');
    const { id, protocol, model, endpoint, tasks } = profile.data;
    seen.add(id);
    if (!tasks.includes(task)) continue;
    const kind = destination(endpoint);
    if (
      !contracts ||
      !Object.hasOwn(contracts, task) ||
      !contracts[task] ||
      !Object.hasOwn(contracts[task], 'input') ||
      !Object.hasOwn(contracts[task], 'output') ||
      !schema(contracts[task].input) ||
      !schema(contracts[task].output) ||
      requiresApproval !== (kind === 'remote')
    )
      throw Error('invalid_model_catalog');
    if (
      (filter.protocol !== undefined && filter.protocol !== protocol) ||
      (filter.destination !== undefined && filter.destination !== kind)
    )
      continue;
    found.push({
      model: id,
      runtimeModel: model,
      protocol,
      task,
      destination: kind,
      requiresApproval,
      ...(endpoint ? { endpoint } : {}),
    });
  }
  return found;
}

function checkedPlan(plan: InferencePlan) {
  const parsed = inferencePlan.safeParse(plan);
  if (
    !parsed.success ||
    destination(plan.endpoint) !== plan.destination ||
    plan.requiresApproval !== (plan.destination === 'remote')
  )
    throw Error('invalid_inference_plan');
  return parsed.data;
}

export function checkModelSelection(selected: ModelCapability, plan: InferencePlan) {
  const actual = checkedPlan(plan);
  if (
    (
      [
        'model',
        'runtimeModel',
        'task',
        'protocol',
        'destination',
        'endpoint',
        'requiresApproval',
      ] as const
    ).some((key) => selected[key] !== actual[key])
  )
    throw Error('model_selection_changed');
}

/** Prepare one synthetic chat request. A preview never runs the provider. */
export async function prepareModelCheck(client: TupaClient, selected: ModelCapability) {
  const session = client.sessionKey;
  const choice = { ...selected };
  const request = {
    version: 1 as const,
    model: choice.model,
    task: 'chat',
    input: { messages: [{ role: 'user', content: 'Reply with OK.' }], maxTokens: 8 },
  };
  const plan = Object.freeze(await client.planInference(request));
  checkModelSelection(choice, plan);
  if (plan.task !== request.task) throw Error('model_selection_changed');
  let used = false;
  return {
    plan,
    async run(
      approval: { confirmed: boolean; approvedEndpoint?: string },
      signal?: AbortSignal,
    ): Promise<{ state: 'ok' | 'failed' | 'cancelled' }> {
      if (used) throw Error('model_check_used');
      if (session !== client.sessionKey) throw Error('session_changed');
      if (approval.confirmed !== true) throw Error('confirmation_required');
      if (plan.requiresApproval && approval.approvedEndpoint !== plan.endpoint)
        throw Error('remote_approval_required');
      used = true;
      if (signal?.aborted) return { state: 'cancelled' };
      try {
        const result = await client.invoke(
          {
            ...request,
            expectedPlan: plan.fingerprint,
            ...(plan.requiresApproval ? { approvedEndpoint: plan.endpoint! } : {}),
          },
          { retry: false, ...(signal ? { signal } : {}) },
        );
        if (signal?.aborted || session !== client.sessionKey) return { state: 'cancelled' };
        const output = chatOutput.safeParse(result.output);
        const ok =
          result.version === 1 &&
          result.model === plan.model &&
          result.task === plan.task &&
          output.success &&
          output.data.text.trim().length > 0;
        return { state: ok ? 'ok' : 'failed' };
      } catch {
        // A gateway error may include the endpoint or the provider's response.
        return { state: signal?.aborted || session !== client.sessionKey ? 'cancelled' : 'failed' };
      }
    },
  };
}

export interface UsageScope {
  origin: string;
  accountId: string;
  zoneId: string;
  appId: string;
}
function partition({ origin, accountId, zoneId, appId }: UsageScope) {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw Error('invalid_usage_scope');
  }
  if (
    url.origin !== origin ||
    !uuid.safeParse(accountId).success ||
    !revokeAppGrantsInput.safeParse({ zoneId, appId }).success
  )
    throw Error('invalid_usage_scope');
  destination(origin);
  return JSON.stringify([origin, accountId, zoneId, appId]);
}

type Bucket = Pick<InferencePlan, 'model' | 'task' | 'protocol' | 'destination'>;
type Outcome = 'success' | 'failed' | 'cancelled';
export type UsageSummary = Bucket &
  Record<Outcome, number> & {
    elapsedMs: number;
    reports: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };

// Keep only aggregate counters. One explicit partition per instance, no disk,
// network, timestamps, fingerprints, endpoint paths or individual call history.
export class LocalModelUsage {
  readonly #partition: string;
  #totals = new Map<string, UsageSummary>();
  constructor(scope: UsageScope) {
    this.#partition = partition(scope);
  }
  #check(scope: UsageScope) {
    if (this.#partition !== partition(scope)) throw Error('usage_scope_changed');
  }
  summary(scope: UsageScope) {
    this.#check(scope);
    return Array.from(this.#totals.values(), (row) => ({ ...row }));
  }
  clear(scope: UsageScope) {
    this.#check(scope);
    this.#totals.clear();
    this.#totals = new Map();
  }
  begin(scope: UsageScope, plan: InferencePlan) {
    this.#check(scope);
    const { model, task, protocol, destination } = checkedPlan(plan);
    return this.#timer({ model, task, protocol, destination });
  }
  #timer(bucket: Bucket) {
    const key = JSON.stringify(bucket);
    const totals = this.#totals;
    const start = performance.now();
    let finished = false;
    return (outcome: Outcome, usage?: ChatOutput['usage']) => {
      if (finished || totals !== this.#totals) return false;
      if (outcome !== 'success' && outcome !== 'failed' && outcome !== 'cancelled')
        throw Error('invalid_usage_outcome');
      finished = true;
      const row = totals.get(key) ?? {
        ...bucket,
        success: 0,
        failed: 0,
        cancelled: 0,
        elapsedMs: 0,
        reports: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };
      const tokens = chatOutput.shape.usage.safeParse(usage);
      const usageReport = tokens.success ? tokens.data : undefined;
      if (
        usageReport &&
        (['inputTokens', 'outputTokens', 'totalTokens'] as const).every((field) =>
          Number.isSafeInteger(row[field] + usageReport[field]),
        )
      ) {
        row.reports++;
        row.inputTokens += usageReport.inputTokens;
        row.outputTokens += usageReport.outputTokens;
        row.totalTokens += usageReport.totalTokens;
      }
      row[outcome]++;
      row.elapsedMs += Math.max(0, Math.round(performance.now() - start));
      totals.set(key, row);
      return true;
    };
  }
}
