import { expect, it } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';
import { capabilityTask } from '../ai/capabilities';
import { digest } from '../core/platform';

async function sample(models = 'auto') {
  const vision: string[] = [];
  const embedded: string[] = [];
  let frames = 0;
  const { client } = await fixture(
    {
      version: 1,
      media: {
        async metadata() {
          if (models === 'auto') throw Error('missing_metadata');
          return {};
        },
        async frames() {
          return Array.from({ length: 9 }, (_, seconds) => ({ seconds, data: 'Yg==' }));
        },
        async audio() {
          return 'YQ==';
        },
      },
      models: [
        {
          id: 'fixture',
          version: 1,
          transport: 'in-process',
          tasks: [
            capabilityTask('vision', async ({ data }) => {
              vision.push(data);
              if (data === 'Yg==') frames++;
              return { caption: 'orchidpetal' };
            }),
            capabilityTask('ocr', async ({ data }) => {
              if (data === 'Yg==') throw Error('ocr_failed');
              if (data === 'Yw==') return { ocr: '   ' };
              return { ocr: 'word '.repeat(800) + 'tailorchid' };
            }),
            capabilityTask('transcribe', async () => ({
              text: 'Full text',
              segments: Array.from({ length: 30 }, (_, seconds) => ({
                seconds,
                text: 'utterance' + seconds,
              })),
            })),
            capabilityTask('embed', async ({ text }) => {
              embedded.push(text);
              return { vector: [0, 0] };
            }),
          ],
        },
      ],
      profiles: [
        {
          version: 1,
          id: 'model',
          protocol: 'fixture',
          model: 'one',
          tasks: ['vision', 'ocr', 'transcribe', 'embed'],
        },
      ],
    },
    { TUPA_MEMORY_MODELS: models },
  );
  const upload = async (type: string, text: string, mime: string) => {
    const bytes = new TextEncoder().encode(text).buffer;
    const hash = await digest(bytes);
    await client.upload(hash, bytes);
    await client.create(type, { assetId: hash, title: 'File', mime });
    return client.processMemory();
  };
  const hits = async (q: string) => (await client.searchMemory({ q })).items;
  return { upload, hits, vision, embedded, frames: () => frames };
}

it('keeps late OCR evidence and captions when EXIF fails', async () => {
  const { upload, hits } = await sample();
  expect(await upload('tupa.photo', 'a', 'image/jpeg')).toEqual({ processed: 0, failed: 1 });
  const [hit] = await hits('tailorchid');
  expect(hit).toMatchObject({ partial: true, anchor: 'image:ocr:window:3' });
  expect(hit!.evidence![0]).toMatchObject({ ref: { method: 'ocr' } });
  expect(hit!.evidence![0]!.value).toContain('tailorchid');
  expect((await hits('orchidpetal'))[0]?.anchor).toBe('image:caption');
});

it('continues video transcription on OCR failure and caps frames and audio windows', async () => {
  const { upload, hits, frames, embedded } = await sample();
  expect(await upload('tupa.video', 'b', 'video/mp4')).toEqual({ processed: 0, failed: 1 });
  expect(frames()).toBe(6);
  expect(embedded.length).toBeLessThanOrEqual(6);
  expect((await hits('orchidpetal'))[0]!.anchor).toMatch(/^frame:[0-5]:caption$/);
  const [hit] = await hits('utterance20');
  expect(hit).toMatchObject({
    partial: true,
    anchor: 'audio:20:20',
    metadata: { mediaPartial: true },
  });
  expect(hit!.evidence![0]!.ref.method).toBe('transcribe');
  expect(await hits('utterance26')).toEqual([]);
});

it('excludes uploaded subtitle content from embeddings', async () => {
  const { upload, embedded, hits } = await sample();
  await upload('tupa.file', 'WEBVTT\n\n00:00.000 --> 00:02.333\nsecretcaption', 'text/vtt');
  expect(embedded.join(' ')).not.toContain('secretcaption');
  expect((await hits('secretcaption'))[0]!.anchor).toBe('text:cue:0:2333:0:0');
});

it('reports a deterministic transcript cutoff without spending retries', async () => {
  const { upload, hits } = await sample();
  expect(await upload('tupa.audio', 'c', 'audio/wav')).toEqual({ processed: 1, failed: 0 });
  expect((await hits('utterance25'))[0]).toMatchObject({
    partial: true,
    metadata: { skipped: 'media_limit' },
  });
  expect(await hits('utterance26')).toEqual([]);
});

it('calls vision only after a successful empty local OCR result when requested', async () => {
  const { upload, hits, vision } = await sample(
    JSON.stringify({ ocr: 'model', transcribe: 'model', vision: 'model', visionWhen: 'ocr-empty' }),
  );
  expect(await upload('tupa.photo', 'a', 'image/jpeg')).toEqual({ processed: 1, failed: 0 });
  expect((await hits('tailorchid'))[0]?.anchor).toBe('image:ocr:window:3');
  expect(vision).toEqual([]);
  expect(await upload('tupa.photo', 'c', 'image/jpeg')).toEqual({ processed: 1, failed: 0 });
  expect(vision).toEqual(['Yw==']);
  expect((await hits('orchidpetal'))[0]?.anchor).toBe('image:caption');
  expect(await upload('tupa.video', 'b', 'video/mp4')).toEqual({ processed: 0, failed: 1 });
  expect(vision).toEqual(['Yw==']);
  expect((await hits('utterance20'))[0]?.partial).toBe(true);
}, 30000);
