import type { ModelEnv } from '../ai/config';
import { z } from 'zod';
import { createCatalog } from '@tupa/schemas/catalog';
import { chatTask, defineTask, type ModelAdapter } from '../ai/contracts';
import { modelsFromEnvironment } from '../ai/service';
import { connectStorage, type MetadataAdapter, type ObjectAdapter } from '../storage/contracts';

// A trusted installation supplies these once at startup. Never resolve modules from a request.
export interface Extensions {
  version: 1;
  records?: Readonly<Record<string, z.ZodType>>;
  models?: readonly ModelAdapter[];
  metadata?: () => MetadataAdapter;
  objects?: () => ObjectAdapter;
}
export const extensionAPI = { z, defineTask, chatTask } as const;
export type ExtensionFactory = (api: typeof extensionAPI) => Extensions;
export function services(
  env: ModelEnv,
  defaults: { metadata: () => MetadataAdapter; objects: () => ObjectAdapter },
  extensions: Extensions = { version: 1 },
) {
  if (extensions.version !== 1) throw Error('unsupported_extension_version');
  const catalog = createCatalog(extensions.records);
  const models = modelsFromEnvironment(env, extensions.models);
  const metadata = (extensions.metadata ?? defaults.metadata)();
  try {
    const objects = (extensions.objects ?? defaults.objects)();
    try {
      return { ...connectStorage(metadata, objects), models, catalog };
    } catch (e) {
      objects.close?.();
      throw e;
    }
  } catch (e) {
    metadata.close?.();
    throw e;
  }
}
