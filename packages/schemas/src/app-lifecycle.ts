import { z } from 'zod';
import { appManifest, type AppManifest } from './app-manifests';

// Release metadata is local. The v1 discovery wire format remains unchanged.
export const appReleaseMetadata = z.strictObject({
  version: z.literal(1),
  appId: appManifest.shape.appId,
  release: z.string().regex(/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/),
  api: z
    .strictObject({ min: z.int().positive(), max: z.int().positive() })
    .refine((v) => v.min <= v.max),
});
export const appRelease = z
  .strictObject({
    manifest: appManifest,
    metadata: appReleaseMetadata,
  })
  .refine(({ manifest, metadata }) => manifest.appId === metadata.appId);
export type AppRelease = z.output<typeof appRelease>;

type Capability =
  | { kind: 'projection'; purpose: string }
  | { kind: 'evidence'; field: string; recordType: string; via: 'direct' | 'mcp' };

function capabilities(manifest?: AppManifest) {
  const result = new Map<string, Capability>();
  function add(value: Capability) {
    result.set(JSON.stringify(value), value);
  }
  for (const request of manifest?.requests ?? []) {
    if (request.kind === 'projection') add({ kind: request.kind, purpose: request.purpose });
    else
      for (const recordType of request.policy.recordTypes) {
        const base = { kind: request.kind, field: request.policy.kind, recordType };
        add({ ...base, via: 'direct' });
        if (request.allowMcp) add({ ...base, via: 'mcp' });
      }
  }
  return result;
}

function difference<T>(a: Map<string, T>, b: Map<string, T>) {
  return [...a.keys()]
    .filter((key) => !b.has(key))
    .sort()
    .map((key) => a.get(key)!);
}

function releaseOrder(before: string, after: string) {
  const old = before.split('.').map(Number),
    next = after.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (old[i] !== next[i]) return next[i]! - old[i]!;
  return 0;
}

function read(value: unknown) {
  if (value === null) return null;
  const parsed = appRelease.safeParse(value);
  if (!parsed.success) throw Error('invalid_app_release');
  return parsed.data;
}

// Review only. Neither a manifest nor a version claim authenticates a publisher.
export function planAppLifecycle(previous: unknown, next: unknown) {
  const before = read(previous),
    after = read(next);
  if (!before && !after) throw Error('missing_release');
  if (before && after && before.manifest.appId !== after.manifest.appId)
    throw Error('app_id_mismatch');
  const identity = after ?? before!;
  const from = before?.metadata.release ?? null,
    to = after?.metadata.release ?? null;
  const order = from && to ? releaseOrder(from, to) : 0;
  const action: 'install' | 'remove' | 'upgrade' | 'downgrade' | 'same_version' = !before
    ? 'install'
    : !after
      ? 'remove'
      : order > 0
        ? 'upgrade'
        : order < 0
          ? 'downgrade'
          : 'same_version';
  const prior = capabilities(before?.manifest),
    current = capabilities(after?.manifest);
  const access = { added: difference(current, prior), removed: difference(prior, current) };
  const oldTypes = before?.manifest.recordTypes ?? [],
    newTypes = after?.manifest.recordTypes ?? [];
  const recordTypes = {
    added: newTypes.filter((type) => !oldTypes.includes(type)).sort(),
    removed: oldTypes.filter((type) => !newTypes.includes(type)).sort(),
  };
  const api = after?.metadata.api;
  const changes = !!(
    recordTypes.added.length ||
    recordTypes.removed.length ||
    access.added.length ||
    access.removed.length ||
    before?.metadata.api.min !== api?.min ||
    before?.metadata.api.max !== api?.max
  );
  const blocked: ('release_reused' | 'incompatible_api')[] = [];
  if (api && (api.min > 1 || api.max < 1)) blocked.push('incompatible_api');
  if (action === 'same_version' && changes) blocked.push('release_reused');
  const status: 'blocked' | 'unchanged' | 'review' = blocked.length
    ? 'blocked'
    : action === 'same_version'
      ? 'unchanged'
      : 'review';
  return {
    version: 1 as const,
    appId: identity.manifest.appId,
    action,
    from,
    to,
    apiVersion: 1 as const,
    blocked,
    status,
    recordTypes,
    access,
    review: {
      consent: access.added.length > 0,
      existingGrants: access.removed.length > 0 || action === 'remove',
      localData: recordTypes.removed.length > 0 || action === 'remove' || action === 'downgrade',
      schemas: !!after && action !== 'same_version',
    },
  };
}
export type AppLifecyclePlan = ReturnType<typeof planAppLifecycle>;
