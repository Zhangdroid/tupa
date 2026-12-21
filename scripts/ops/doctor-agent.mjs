import { DatabaseSync } from 'node:sqlite';
import { modelConfig } from '../../server/ai/config.ts';
import { checkedEndpoint } from '../../server/ai/endpoint.ts';

// The advice vocabulary is local, fixed and data-only. Do not interpolate a
// path, error message, server response or environment value into these hints.
const preserve =
  'Keep writers stopped. Preserve the original and verify an independent backup before testing a restore in a new directory.';
const release =
  'Confirm the matching release. Back up the stopped installation and rehearse migrations on a separate copy.';
const scratch =
  'Use trusted local directories without links. Set private temporary storage outside the installation and archives.';
const stopped =
  'Stop writers cleanly and retry on a stable local copy. Keep the database and its journal files together.';
const archive =
  'Keep the source and archive unchanged. Verify a separate completed backup before attempting a restore.';
const advice = new Map([
  [
    'runtime_unavailable',
    'Use Node.js 24.11 or newer with built-in SQLite, JSON functions and FTS5.',
  ],
  [
    'configuration_unavailable',
    'Check that the selected environment file is readable, regular and contains only intended settings.',
  ],
  [
    'invalid_objects',
    'Review the built-in object driver and required storage settings locally. Do not send their values to an agent.',
  ],
  [
    'extension_unverified',
    'Review the configured extension separately with its trusted maintainer. This tool never loads it.',
  ],
  [
    'invalid_origin',
    'Use an HTTPS origin or loopback HTTP origin without credentials, paths, query parameters or fragments.',
  ],
  [
    'invalid_listener',
    'Check port ranges, separate listener ports and a distinct HTTPS guest origin.',
  ],
  ['invalid_time_zone', 'Choose an IANA time zone supported by this Node.js installation.'],
  [
    'invalid_model_settings',
    'Review the selected model mode, profile JSON, endpoint scheme and required credentials locally.',
  ],
  [
    'health_unavailable',
    'Check the service process, configured listener and TLS routing. The health probe cannot follow redirects.',
  ],
  [
    'unexpected_health',
    'Check that the public health route serves an API v1 response from the intended Tupa release.',
  ],
  ['unsafe_directory', scratch],
  ['unsafe_entry', scratch],
  ['nested_destination', scratch],
  ['source_changed', stopped],
  ['unclean_database', stopped],
  ['database_corrupt', preserve],
  ['broken_foreign_key', preserve],
  ['missing_or_corrupt_object', preserve],
  [
    'missing_database',
    'Verify the selected installation directory before starting a service or initializing a new database.',
  ],
  ['unknown_database', release],
  ['missing_table', release],
  ['incompatible_migrations', release],
  ['pending_migrations', release],
  [
    'installation_unavailable',
    'Verify the stopped installation path, read access and private scratch space.',
  ],
  ['unexpected_sidecar', archive],
  ['unexpected_archive_entry', archive],
  ['archive_mismatch', archive],
  ['archive_unavailable', archive],
  [
    'untracked_objects',
    'Investigate interrupted uploads or a mismatched restore using the local storage report. Preserve all files.',
  ],
  [
    'failed_background_jobs',
    'Review failed dispatch history and scheduler health. Resume only a selected, confirmed failed checkpoint.',
  ],
  [
    'failed_memory_jobs',
    'Check local indexing dependencies and individual record failures before scheduling a new scan.',
  ],
]);

export function runtimeCheck() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 24 || (major === 24 && minor < 11)) throw Error('runtime_unavailable');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE VIRTUAL TABLE probe USING fts5(term); INSERT INTO probe VALUES('ready')");
    if (
      !db
        .prepare(
          "SELECT 1 FROM probe WHERE probe MATCH 'ready' AND json_valid('{}') AND unixepoch('subsec') IS NOT NULL",
        )
        .get()
    )
      throw Error('runtime_unavailable');
  } finally {
    db.close();
  }
  return {};
}

export function originUrl(value) {
  try {
    const url = checkedEndpoint(value);
    if (url.origin === value) return url;
  } catch {
    /* The caller sees only the fixed code. */
  }
  throw Error('invalid_origin');
}

// This is an offline check of the built-in Node settings. It never executes
// plugins, connects to models or follows paths named in the configuration.
export function checkSettings(env) {
  const issues = [];
  try {
    if (env.TUPA_ORIGIN) originUrl(env.TUPA_ORIGIN);
  } catch {
    issues.push('invalid_origin');
  }
  const port = env.PORT || '8787';
  const guest = env.TUPA_GUEST_PORT;
  const validPort = (value) =>
    /^[0-9]+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;
  try {
    if (
      !validPort(port) ||
      (guest && (!validPort(guest) || Number(guest) === Number(port) || !env.TUPA_SHARE_ORIGIN))
    )
      throw Error();
    if (env.TUPA_SHARE_ORIGIN) {
      const other = originUrl(env.TUPA_SHARE_ORIGIN);
      if (other.protocol !== 'https:' || other.origin === env.TUPA_ORIGIN) throw Error();
    }
  } catch {
    issues.push('invalid_listener');
  }
  try {
    if (env.TUPA_TIME_ZONE) new Intl.DateTimeFormat('en', { timeZone: env.TUPA_TIME_ZONE });
  } catch {
    issues.push('invalid_time_zone');
  }
  try {
    const { profiles, secrets } = modelConfig(env);
    if (
      !Array.isArray(profiles) ||
      !secrets ||
      typeof secrets !== 'object' ||
      Array.isArray(secrets)
    )
      throw Error();
    const ids = new Set();
    for (const profile of profiles) {
      if (
        !profile ||
        profile.version !== 1 ||
        typeof profile.model !== 'string' ||
        !profile.model.trim() ||
        typeof profile.id !== 'string' ||
        !profile.id ||
        ids.has(profile.id) ||
        typeof profile.protocol !== 'string' ||
        !Array.isArray(profile.tasks) ||
        !profile.tasks.length
      )
        throw Error();
      ids.add(profile.id);
      if (profile.endpoint !== undefined) checkedEndpoint(profile.endpoint);
    }
  } catch {
    issues.push('invalid_model_settings');
  }
  return issues;
}

export function agentReport(checks) {
  const items = checks.map(({ name, status, issues }) => ({ name, status, issues }));
  const codes = new Set(items.flatMap((item) => item.issues));
  return {
    version: 1,
    mode: 'agent',
    ok: items.every((check) => check.status === 'ok'),
    checks: items,
    guidance: [...codes].map((issue) => ({
      issue,
      advice: advice.get(issue) ?? 'Review this check locally with the operator guide.',
    })),
  };
}
