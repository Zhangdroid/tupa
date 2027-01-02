import { loadRegions, type RegionCatalog } from './regions';
import { z } from 'zod';
import type { Models } from '../ai/service';
import { capabilities } from '../ai/capabilities';
import { uuid } from '@tupa/schemas';
import { validZone } from './events';

export interface MediaReader {
  pdfPage?(bytes: ArrayBuffer, page: number): Promise<string>;
  metadata(
    data: ArrayBuffer,
  ): Promise<{ latitude?: number; longitude?: number; captured?: string }>;
  frames(data: ArrayBuffer): Promise<Array<{ seconds: number; data: string }>>;
  audio(data: ArrayBuffer): Promise<string | undefined>;
}
export interface MemoryEnv {
  TUPA_MEMORY_MODELS?: string | undefined;
  TUPA_MEMORY_REMOTE?: string | undefined;
  TUPA_TIME_ZONE?: string | undefined;
  TUPA_MEMORY_TERMS?: string | undefined;
  TUPA_MEMORY_REGIONS?: string | undefined;
}
const routes = z.strictObject({
  ocr: z.string().optional(),
  embed: z.string().optional(),
  vision: z.string().optional(),
  transcribe: z.string().optional(),
});
type Name = keyof z.infer<typeof routes>;
const selection = routes.extend({ visionWhen: z.literal('ocr-empty').optional() });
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
    const allowed = z
      .array(z.strictObject({ zone: uuid, endpoint: z.url() }))
      .parse(JSON.parse(env.TUPA_MEMORY_REMOTE || '[]'));
    const auto = env.TUPA_MEMORY_MODELS === 'auto';
    const selected = auto ? {} : selection.parse(JSON.parse(env.TUPA_MEMORY_MODELS || '{}'));
    const profiles = models.list();
    function pick(name: Name) {
      const alias = selected[name];
      const profile = profiles.find(
        (p) => (auto ? !p.requiresApproval : p.id === alias) && p.tasks.includes(name),
      );
      if (alias && !profile) throw Error('unknown_task');
      return profile;
    }
    const configured = {
      ocr: pick('ocr'),
      embed: pick('embed'),
      vision: pick('vision'),
      transcribe: pick('transcribe'),
    };
    const ocrFirst = selected.visionWhen === 'ocr-empty';
    if (ocrFirst && (!configured.ocr || configured.ocr.requiresApproval || !configured.vision))
      throw Error('invalid_vision_policy');
    return {
      zone,
      aliases,
      regions: loadRegions(env.TUPA_MEMORY_REGIONS, regions),
      media,
      forZone(zoneId: string, admin: boolean) {
        function route(name: Name) {
          const p = configured[name];
          if (
            !admin ||
            !p ||
            (p.requiresApproval &&
              !allowed.some((a) => a.zone === zoneId && a.endpoint === p.endpoint))
          )
            return;
          return p;
        }
        async function run<K extends Name>(name: K, input: unknown) {
          const p = route(name);
          if (!p) throw Error('task_not_enabled');
          const { output } = await models.invoke(
            {
              version: 1,
              model: p.id,
              task: name,
              input,
              ...(p.requiresApproval ? { approvedEndpoint: p.endpoint } : {}),
            },
            AbortSignal.timeout(20000),
          );
          return capabilities[name].output.parse(output) as z.output<
            (typeof capabilities)[K]['output']
          >;
        }
        const e = route('embed');
        const ocr = route('ocr');
        const render = media?.pdfPage?.bind(media);
        // Never route page bytes through the configured vision profile or network OCR.
        const scan =
          render && ocr?.protocol === 'tesseract' && !ocr.endpoint && !ocr.requiresApproval
            ? async (bytes: ArrayBuffer, page: number) =>
                (await run('ocr', { mime: 'image/png', data: await render(bytes, page) })).ocr
            : undefined;
        return {
          run,
          scan,
          ocrFirst,
          inProcessEmbedding: !!e && !e.endpoint,
          has: (name: Name) => !!route(name),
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
