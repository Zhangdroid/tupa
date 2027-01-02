import { taskAdapters } from './capabilities';
import { modelConfig, type ModelEnv } from './config';
import { z } from 'zod';
import {
  modelProfile,
  identifier,
  invocation,
  planInput,
  inferencePlan,
  type PlanInput,
  type ModelProfile,
  type ChatOutput,
} from '@tupa/schemas/inference';
import { Failure, requireThat, digest } from '../core/platform';
import { checkedEndpoint, isLoopback } from './endpoint';
import { formats } from './presets';
import { streamAI, type AICredentials } from './providers';
import { chatTask, type ModelAdapter, type Task } from './contracts';

const credentials = z.strictObject({
  apiKey: z.string().min(1).optional(),
  headers: z.record(z.string(), z.string()).optional(),
});
// Trusted host policy. No prompts, files, credentials or user-controlled destinations cross this boundary.
export type AuthorizeTask = (task: {
  profile: string;
  task: string;
  remote: boolean;
}) => Promise<boolean>;
export interface ModelOptions {
  authorizeTask?: AuthorizeTask | undefined;
  profiles?: readonly ModelProfile[];
  adapters?: readonly ModelAdapter[];
  secrets?: Readonly<Record<string, AICredentials>>;
  fetch?: typeof fetch;
}
function httpChat(id: string): ModelAdapter {
  return {
    id,
    version: 1,
    transport: 'http',
    tasks: [
      chatTask(async ({ schema, ...request }, ctx) => {
        const output: ChatOutput = { text: '', reason: 'stop' };
        const endpoint = ctx.endpoint!;
        const events = streamAI(
          { provider: id, endpoint, model: ctx.model },
          {
            ...request,
            ...(request.system === undefined ? { system: '' } : { system: request.system }),
            ...(schema
              ? { output: { name: 'answer', schema, parse: (value: unknown) => value } }
              : {}),
          },
          {
            signal: ctx.signal,
            credentials: ctx.credentials,
            approvedEndpoint: endpoint,
            fetch: ctx.fetch,
          },
        );
        for await (const event of events) {
          if (event.type === 'text') output.text += event.text;
          if (event.type === 'usage') output.usage = event.usage;
          if (event.type === 'finish') output.reason = event.reason;
          if (output.text.length > 1000000) throw Error('output_limit');
        }
        return output;
      }),
    ],
  };
}

export function createModels(options: ModelOptions = {}) {
  const models = new Map<
    string,
    { profile: ModelProfile; tasks: Map<string, Task>; remote: boolean; secret: AICredentials }
  >();
  const adapters = new Map<string, ModelAdapter>();
  const schemas = new Map<string, string>();
  for (const driver of [
    ...Object.keys(formats).map(httpChat),
    ...taskAdapters,
    ...(options.adapters ?? []),
  ]) {
    identifier.parse(driver.id);
    if (
      driver.version !== 1 ||
      adapters.has(driver.id) ||
      !['http', 'in-process'].includes(driver.transport)
    )
      throw Error('invalid_model_adapter');
    const seen = new Set<string>();
    for (const task of driver.tasks) {
      const key = identifier.parse(task.id);
      const shape = JSON.stringify(task.schema);
      if (seen.has(key) || (schemas.has(key) && schemas.get(key) !== shape))
        throw Error('conflicting_task_schema');
      seen.add(key);
      schemas.set(key, shape);
    }
    adapters.set(driver.id, driver);
  }
  for (const item of options.profiles ?? []) {
    const profile = modelProfile.parse(item);
    const driver = adapters.get(profile.protocol);
    if (!driver || models.has(profile.id)) throw Error('unknown_protocol_or_duplicate_model');
    const url = profile.endpoint ? checkedEndpoint(profile.endpoint) : undefined;
    if ((driver.transport === 'http') !== !!url) throw Error('invalid_model_endpoint');
    if (url) profile.endpoint = url.href;
    const tasks = new Map<string, Task>();
    for (const name of profile.tasks) {
      const task = driver.tasks.find((t) => t.id === name);
      if (!task || tasks.has(name)) throw Error('unsupported_model_task');
      tasks.set(name, task);
    }
    const secret =
      options.secrets && Object.hasOwn(options.secrets, profile.id)
        ? credentials.parse(options.secrets[profile.id])
        : {};
    models.set(profile.id, { profile, tasks, remote: !!url && !isLoopback(url), secret });
  }
  async function preview(value: PlanInput) {
    const request = planInput.parse(value);
    const entry = models.get(request.model);
    requireThat(entry, 404, 'model_not_found');
    const { profile, remote, tasks } = entry;
    const task = tasks.get(request.task);
    requireThat(task, 422, 'task_not_supported');
    // Only validate the submitted JSON. Do not contact providers or call execution hooks.
    task.parse(request.input);
    const fingerprint = await digest(
      JSON.stringify(['tupa.ai.plan.v1', request, profile, task.schema]),
    );
    return inferencePlan.parse({
      version: 1,
      model: request.model,
      task: request.task,
      runtimeModel: profile.model,
      protocol: profile.protocol,
      destination: remote ? 'remote' : profile.endpoint ? 'loopback' : 'in-process',
      ...(profile.endpoint ? { endpoint: profile.endpoint } : {}),
      requiresApproval: remote,
      inputBytes: new TextEncoder().encode(JSON.stringify(request.input)).byteLength,
      fingerprint,
    });
  }
  return {
    preview,
    list() {
      return Array.from(models.values(), ({ profile, tasks, remote }) => ({
        ...profile,
        requiresApproval: remote,
        contracts: Object.fromEntries(Array.from(tasks, ([name, task]) => [name, task.schema])),
      }));
    },
    async invoke(
      value: unknown,
      signal: AbortSignal = AbortSignal.timeout(60000),
      beforeExecute?: () => Promise<void | { output: unknown }>,
    ) {
      const request = invocation.parse(value);
      const entry = models.get(request.model);
      requireThat(entry, 404, 'model_not_found');
      const { profile, remote, secret, tasks } = entry;
      const task = tasks.get(request.task);
      requireThat(task, 422, 'task_not_supported');
      const endpoint = profile.endpoint;
      requireThat(
        !remote || request.approvedEndpoint === endpoint,
        403,
        'remote_approval_required',
      );
      if (request.expectedPlan) {
        const plan = await preview({
          version: 1,
          model: request.model,
          task: request.task,
          input: request.input,
        });
        requireThat(plan.fingerprint === request.expectedPlan, 409, 'inference_plan_changed');
      }
      const input = task.parse(request.input);
      signal.throwIfAborted();
      if (options.authorizeTask) {
        requireThat(
          await options.authorizeTask({ profile: profile.id, task: task.id, remote }),
          403,
          'task_disabled',
        );
        signal.throwIfAborted();
      }
      // A rejected request never uses a background reservation. A dispatched request
      // keeps it even if the response is lost or the provider returns an error.
      // Only trusted server callers can supply a checkpoint. Recheck the
      // protocol, destination and extension policy even when resuming a job.
      const prior = beforeExecute && (await beforeExecute());
      signal.throwIfAborted();
      // A trusted protocol gets one destination. No redirects, ambient credentials or implicit fallback.
      const transport: typeof fetch = async (url, init) => {
        const address = url instanceof Request ? url.url : new URL(url).href;
        if (!endpoint || address !== endpoint) throw Error('unapproved_destination');
        const response = await (options.fetch ?? globalThis.fetch)(url, {
          ...init,
          signal,
          credentials: 'omit',
          redirect: 'manual',
        });
        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel();
          throw Error('unapproved_redirect');
        }
        return response;
      };
      try {
        const result = prior
          ? prior.output
          : await task.execute(input, {
              model: profile.model,
              ...(endpoint ? { endpoint } : {}),
              credentials: secret,
              signal,
              fetch: transport,
            });
        signal.throwIfAborted();
        return {
          version: 1 as const,
          model: profile.id,
          task: task.id,
          output: z.json().parse(result),
        };
      } catch {
        throw new Failure(
          signal.aborted ? 408 : 502,
          signal.aborted ? 'model_cancelled' : 'model_failed',
        );
      }
    },
  };
}
export type Models = ReturnType<typeof createModels>;

export function modelsFromEnvironment(
  env: ModelEnv,
  adapters: readonly ModelAdapter[] = [],
  additional: readonly ModelProfile[] = [],
  authorizeTask?: AuthorizeTask,
) {
  try {
    const config = modelConfig(env);
    const profiles = z.array(modelProfile).parse(config.profiles);
    const secrets = z.record(identifier, credentials).parse(config.secrets);
    return createModels({
      profiles: [...profiles, ...additional],
      adapters,
      secrets,
      authorizeTask,
    });
  } catch {
    // Do not include parser diagnostics from private configuration.
    throw Error('invalid_model_configuration');
  }
}
