/// <reference types="node" />
import { spawn } from 'node:child_process';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = Buffer.from([255, 216, 255]);

/** Generate a local preview from already authorized, verified bytes, without source metadata. */
export async function nodeThumbnail(data: ArrayBuffer, edge = 320): Promise<ArrayBuffer> {
  if (!Number.isInteger(edge) || edge < 16 || edge > 1024) throw Error('invalid_thumbnail_size');
  if (data.byteLength > 32 * 1024 * 1024) throw Error('thumbnail_too_large');
  const input = Buffer.from(new Uint8Array(data));
  const format = input.subarray(0, png.length).equals(png)
    ? 'png'
    : input.subarray(0, jpeg.length).equals(jpeg)
      ? 'mjpeg'
      : undefined;
  if (!format) throw Error('thumbnail_unsupported');
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-protocol_whitelist',
        'pipe',
        '-f',
        'image2pipe',
        '-max_alloc',
        '134217728',
        '-max_pixels',
        '32000000',
        '-threads',
        '1',
        '-c:v',
        format,
        '-i',
        'pipe:0',
        '-map',
        '0:v:0',
        '-map_metadata',
        '-1',
        '-frames:v',
        '1',
        '-vf',
        `scale=w='min(iw,${edge})':h='min(ih,${edge})':force_original_aspect_ratio=decrease,setsar=1`,
        '-threads',
        '1',
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        '-pix_fmt',
        'rgba',
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'], timeout: 15000, killSignal: 'SIGKILL' },
    );
    const chunks: Buffer[] = [];
    let size = 0;
    child.on('error', () => reject(Error('thumbnail_decoder_unavailable')));
    child.stdin.on('error', () => {});
    child.stdout.on('data', (part: Buffer) => {
      size += part.byteLength;
      if (size > 5 * 1024 * 1024) child.kill('SIGKILL');
      else chunks.push(part);
    });
    child.on('close', (code) => {
      const bytes = Buffer.concat(chunks);
      if (
        code !== 0 ||
        bytes.length < 33 ||
        bytes.length !== size ||
        !bytes.subarray(0, 8).equals(png) ||
        bytes.readUInt32BE(16) > edge ||
        bytes.readUInt32BE(20) > edge
      ) {
        reject(Error('thumbnail_decode_failed'));
        return;
      }
      resolve(new Uint8Array(bytes).buffer);
    });
    child.stdin.end(input);
  });
}
