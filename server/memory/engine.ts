import { loadRegions, type RegionCatalog } from './regions';
import { z } from 'zod';
import type { Models } from '../ai/service';
import { backgroundScheduler, type BackgroundEnv } from '../ai/background';
import { validZone } from './events';

export interface MediaReader {
  pdfPage?(bytes: ArrayBuffer, page: number): Promise<string>;
  metadata(
    data: ArrayBuffer,
  ): Promise<{ latitude?: number; longitude?: number; captured?: string }>;
  frames(data: ArrayBuffer): Promise<Array<{ seconds: number; data: string }>>;
  audio(data: ArrayBuffer): Promise<string | undefined>;
}
export interface MemoryEnv extends BackgroundEnv {
  TUPA_TIME_ZONE?: string | undefined;
  TUPA_MEMORY_TERMS?: string | undefined;
  TUPA_MEMORY_REGIONS?: string | undefined;
}
export function memoryConfig(
  env: MemoryEnv,
  models: Models,
  media?: MediaReader,
  regions?: RegionCatalog,
) {
  try {
    const zone = env.TUPA_TIME_ZONE || 'UTC';
    if (!validZone(zone)) throw Error('invalid_time_zone');
    const aliases = z
      .array(z.array(z.string().min(1).max(80)).min(2).max(30))
      .max(500)
      .parse(JSON.parse(env.TUPA_MEMORY_TERMS || '[]'));
    const scheduler = backgroundScheduler(env, models);
    return {
      zone,
      aliases,
      regions: loadRegions(env.TUPA_MEMORY_REGIONS, regions),
      media,
      ...scheduler,
      forZone(...args: Parameters<typeof scheduler.forZone>) {
        const engine = scheduler.forZone(...args);
        const e = engine.primary('embed');
        const ocr = engine.primary('ocr');
        const render = media?.pdfPage?.bind(media);
        // Never route page bytes through the configured vision profile or network OCR.
        const scan =
          render && ocr?.protocol === 'tesseract' && !ocr.endpoint && !ocr.requiresApproval
            ? async (bytes: ArrayBuffer, page: number) =>
                (
                  await engine.run(
                    'ocr',
                    { mime: 'image/png', data: await render(bytes, page) },
                    true,
                  )
                ).ocr
            : undefined;
        return {
          ...engine,
          scan,
          inProcessEmbedding: !!e && !e.endpoint,
          space: e ? JSON.stringify([e.protocol, e.endpoint, e.model, e.id]) : null,
        };
      },
    };
  } catch {
    throw Error('invalid_memory_configuration');
  }
}
export type MemoryConfig = ReturnType<typeof memoryConfig>;
export type Engine = ReturnType<MemoryConfig['forZone']>;
