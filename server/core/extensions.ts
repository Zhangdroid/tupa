import type { RegionCatalog } from '../memory/regions';
import type { VectorLookup } from '../memory/search';
import { externalObjects, type StorageEnv } from '../storage/config';
import { s3 } from '../storage/s3';
import { memoryConfig, type MemoryEnv, type MediaReader } from '../memory/engine';
import type { ModelProfile } from '@tupa/schemas/inference';
import { capabilityTask } from '../ai/capabilities';
import type { ModelEnv } from '../ai/config';
import { worldFromEnvironment } from '../world/config';
import type { WorldEnv } from '../world/keys';
import type { World } from '../world/contracts';
import { z } from 'zod';
import { createCatalog } from '@tupa/schemas/catalog';
import { chatTask, defineTask, type ModelAdapter } from '../ai/contracts';
import { modelsFromEnvironment, type AuthorizeTask } from '../ai/service';
import { connectStorage, type MetadataAdapter, type ObjectAdapter } from '../storage/contracts';

// A trusted installation supplies these once at startup. Never resolve modules from a request.
export interface Extensions {
  version: 1;
  policy?: { initialQuotaBytes?: number; authorizeTask?: AuthorizeTask };
  records?: Readonly<Record<string, z.ZodType>>;
  models?: readonly ModelAdapter[];
  profiles?: readonly ModelProfile[];
  media?: MediaReader;
  vectorLookup?: VectorLookup;
  regionCatalog?: RegionCatalog;
  /** Replaces the source of photos, places or weather. */
  world?: World;
  metadata?: () => MetadataAdapter;
  objects?: () => ObjectAdapter;
}
export const extensionAPI = { z, defineTask, chatTask, capabilityTask } as const;
export type ExtensionFactory = (api: typeof extensionAPI) => Extensions;
export function services(
  env: ModelEnv & MemoryEnv & StorageEnv & WorldEnv,
  defaults: {
    metadata: () => MetadataAdapter;
    objects: () => ObjectAdapter;
    media?: MediaReader;
    /** Reaches the public web, and never a private network around the host. */
    outside?: typeof fetch;
  },
  extensions: Extensions = { version: 1 },
) {
  if (extensions.version !== 1) throw Error('unsupported_extension_version');
  const catalog = createCatalog(extensions.records);
  const policy = extensions.policy;
  const initialQuotaBytes = z
    .int()
    .nonnegative()
    .default(1024 ** 3)
    .parse(policy?.initialQuotaBytes);
  const models = modelsFromEnvironment(
    env,
    extensions.models,
    extensions.profiles,
    policy?.authorizeTask,
  );
  const memory = memoryConfig(
    env,
    models,
    extensions.media ?? defaults.media,
    extensions.regionCatalog,
  );
  const world = worldFromEnvironment(env, extensions.world, defaults.outside);
  const metadata = (extensions.metadata ?? defaults.metadata)();
  try {
    const external = externalObjects(env);
    if (env.TUPA_OBJECTS && env.TUPA_OBJECTS !== 'default' && !external)
      throw Error('invalid_objects');
    if (extensions.objects && external) throw Error('conflicting_object_drivers');
    const objects = external ? s3(env) : (extensions.objects ?? defaults.objects)();
    try {
      const connected = connectStorage(metadata, objects);
      return {
        ...connected,
        // A quota that the operator chose holds for everyone.
        fileLimit: policy?.initialQuotaBytes === undefined ? connected.fileLimit : undefined,
        initialQuotaBytes,
        models,
        catalog,
        memory,
        world,
        ...(extensions.vectorLookup ? { vectorLookup: extensions.vectorLookup } : {}),
      };
    } catch (e) {
      objects.close?.();
      throw e;
    }
  } catch (e) {
    metadata.close?.();
    throw e;
  }
}
