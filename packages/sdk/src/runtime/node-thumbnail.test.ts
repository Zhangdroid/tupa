import { spawnSync } from 'node:child_process';
import { expect, it } from 'vite-plus/test';
import { nodeThumbnail } from './node-thumbnail';

it('rejects filenames, URLs, playlists and invalid budgets before decoding', async () => {
  await expect(
    nodeThumbnail(new TextEncoder().encode('https://example.invalid/file.png').buffer),
  ).rejects.toThrow('thumbnail_unsupported');
  await expect(nodeThumbnail(new ArrayBuffer(0), 1025)).rejects.toThrow('invalid_thumbnail_size');
  await expect(nodeThumbnail(new ArrayBuffer(32 * 1024 * 1024 + 1))).rejects.toThrow(
    'thumbnail_too_large',
  );
});
const hasDecoder = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
it.runIf(hasDecoder)(
  'decodes verified image formats locally into proportional PNG previews',
  async () => {
    for (const codec of ['png', 'mjpeg']) {
      const image = spawnSync('ffmpeg', [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=blue:size=120x60',
        '-frames:v',
        '1',
        '-threads',
        '1',
        '-c:v',
        codec,
        '-f',
        'image2pipe',
        'pipe:1',
      ]);
      expect(image.status).toBe(0);
      const src = new Uint8Array(image.stdout).buffer;
      const out = Buffer.from(await nodeThumbnail(src, 48));
      expect([out.readUInt32BE(16), out.readUInt32BE(20)]).toEqual([48, 24]);
      const small = Buffer.from(await nodeThumbnail(src));
      expect([small.readUInt32BE(16), small.readUInt32BE(20)]).toEqual([120, 60]);
      await expect(nodeThumbnail(src.slice(0, 12))).rejects.toThrow('thumbnail_decode_failed');
    }
  },
);
