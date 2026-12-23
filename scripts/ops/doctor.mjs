import { agentReport, checkSettings, runtimeCheck, originUrl } from './doctor-agent.mjs';
import { parseArgs } from 'node:util';
import { verify } from './recovery-core.mjs';
import { inspectInstallationStorage } from './storage-report.mjs';
import { objectPlan } from '../../server/storage/config.ts';
import { environment } from '../../server/runtime/environment.ts';

const reasons = new Set([
  'unclean_database',
  'unsafe_directory',
  'nested_destination',
  'missing_database',
  'unsafe_entry',
  'source_changed',
  'database_corrupt',
  'broken_foreign_key',
  'unknown_database',
  'incompatible_migrations',
  'missing_table',
  'missing_or_corrupt_object',
  'archive_mismatch',
  'unexpected_sidecar',
  'unexpected_archive_entry',
]);
const agentReasons = new Set([
  'invalid_origin',
  'unexpected_health',
  'invalid_objects',
  'extension_unverified',
]);
async function live(origin) {
  const url = originUrl(origin);
  const response = await fetch(new URL('/health', url), {
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error('health');
  const reader = response.body?.getReader();
  if (!reader) throw Error('unexpected_health');
  let text = '';
  let size = 0;
  try {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) throw Error('unexpected_health');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  try {
    const data = JSON.parse(text);
    if (data?.service !== 'tupa-cloud' || data?.version !== 1) throw Error();
  } catch {
    throw Error('unexpected_health');
  }
  return { protocol: 1 };
}

async function inspect(args) {
  const { values, tokens } = parseArgs({
    tokens: true,
    args,
    options: {
      data: { type: 'string' },
      archive: { type: 'string' },
      origin: { type: 'string' },
      config: { type: 'string' },
      json: { type: 'boolean' },
      agent: { type: 'boolean' },
    },
  });
  if (
    new Set(tokens.map((t) => t.name)).size !== tokens.length ||
    Object.values(values).includes('')
  )
    throw Error('invalid_arguments');
  if (!values.agent && ![values.data, values.archive, values.origin, values.config].some(Boolean))
    throw Error('missing_target');
  const checks = [];
  async function check(name, verifyStatus) {
    try {
      const { findings = [], ...info } = await verifyStatus();
      if (info.storage?.missing || info.storage?.corrupt) {
        checks.push({ name, status: 'error', ...info, issues: ['missing_or_corrupt_object'] });
        return;
      }
      const issues = [...findings];
      if (info.storage?.untracked) issues.push('untracked_objects');
      if (info.pendingMigrations) issues.push('pending_migrations');
      if (info.jobs?.failed) issues.push('failed_background_jobs');
      if (info.queue?.failed) issues.push('failed_memory_jobs');
      checks.push({ name, status: issues.length ? 'attention' : 'ok', ...info, issues });
    } catch (e) {
      checks.push({
        name,
        status: 'error',
        issues: [
          reasons.has(e.message) || (values.agent && agentReasons.has(e.message))
            ? e.message
            : name + '_unavailable',
        ],
      });
    }
  }
  if (values.agent) await check('runtime', runtimeCheck);
  if (values.config)
    await check('configuration', async () => {
      const { lstat } = await import('node:fs/promises');
      if (!(await lstat(values.config)).isFile()) throw Error('invalid_config');
      const env = environment(values.config, {});
      if (env.TUPA_EXTENSION) throw Error('extension_unverified');
      try {
        const plan = objectPlan(env);
        if (plan.missing.length) throw Error();
        return {
          objects: plan.driver === 'default' ? 'local' : 's3',
          findings: values.agent ? checkSettings(env) : [],
        };
      } catch {
        throw Error('invalid_objects');
      }
    });
  if (values.data) await check('installation', () => inspectInstallationStorage(values.data));
  if (values.archive) await check('archive', () => verify(values.archive));
  if (values.origin) await check('health', () => live(values.origin));
  const ok = checks.every((check) => check.status === 'ok');
  return values.agent ? agentReport(checks) : { version: 1, ok, checks };
}

// A reusable operator interface. Invalid options can contain private values,
// so never let the parser's exception or an unexpected stack trace escape.
export async function diagnose(args) {
  try {
    return await inspect(args);
  } catch {
    return { version: 1, ok: false, error: 'invalid_arguments_or_runtime' };
  }
}

export async function doctor(args) {
  const result = await diagnose(args);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = result.error ? 2 : 1;
}
