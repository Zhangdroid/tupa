import {
  appManifest,
  appManifestCatalog,
  builtinAppManifests,
  type AppManifest,
  type AppManifestCatalog,
} from '@tupa/schemas/app-manifests';

export type { AppManifest, AppManifestCatalog };

export function validateAppManifest(input: unknown): AppManifest {
  const result = appManifest.safeParse(input);
  if (!result.success) throw Error('invalid_app_manifest');
  return result.data;
}

// The strict parser fixes object keys. Treat requests and record types as sets.
function declaration(manifest: AppManifest) {
  const requests = manifest.requests.map((request) => {
    if (request.kind === 'projection') return JSON.stringify(request);
    const { kind, recordTypes } = request.policy;
    return JSON.stringify([kind, [...recordTypes].sort(), request.allowMcp]);
  });
  return JSON.stringify([
    manifest.version,
    manifest.appId,
    [...manifest.recordTypes].sort(),
    requests.sort(),
  ]);
}

const trusted = new Set(builtinAppManifests().items.map(declaration));

export function validateBuiltinAppManifest(input: unknown): AppManifest {
  const manifest = validateAppManifest(input);
  if (!trusted.has(declaration(manifest))) throw Error('untrusted_app_manifest');
  return manifest;
}

export function validateAppCatalog(input: unknown): AppManifestCatalog {
  const result = appManifestCatalog.safeParse(input);
  if (!result.success || result.data.items.some((item) => !trusted.has(declaration(item)))) {
    throw Error('invalid_app_catalog');
  }
  return result.data;
}
