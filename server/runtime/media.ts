import { spawn } from 'node:child_process';
import { parse } from 'exifr';
import type { MediaReader } from '../memory/engine';

// Decoder input comes only from a verified asset. No URL, shell, playlist or auxiliary file access.
function decode(data: ArrayBuffer, args: string[]) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-max_alloc',
        '67108864',
        '-protocol_whitelist',
        'pipe',
        '-format_whitelist',
        'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,wav,mp3,flac,ogg,aac',
        '-threads',
        '1',
        '-i',
        'pipe:0',
        ...args,
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'], timeout: 25000, killSignal: 'SIGKILL' },
    );
    let length = 0;
    const chunks: Buffer[] = [];
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.stdout.on('data', (b: Buffer) => {
      length += b.byteLength;
      if (length > 12000000) child.kill('SIGKILL');
      else chunks.push(b);
    });
    child.on('close', (code) => {
      if (code !== 0 || length > 12000000) reject(Error('media_decode_failed'));
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.end(new Uint8Array(data));
  });
}
export const localMedia: MediaReader = {
  async metadata(data) {
    const meta = await parse(data, {
      gps: true,
      exif: true,
      reviveValues: false,
      pick: [
        'GPSLatitude',
        'GPSLatitudeRef',
        'GPSLongitude',
        'GPSLongitudeRef',
        'DateTimeOriginal',
        'OffsetTimeOriginal',
      ],
    }).catch(() => null);
    if (!meta) return {};
    const lat = meta.latitude,
      lng = meta.longitude;
    return {
      ...(Number.isFinite(lat) && Number.isFinite(lng) ? { latitude: lat, longitude: lng } : {}),
      ...(typeof meta.DateTimeOriginal === 'string'
        ? { captured: meta.DateTimeOriginal + String(meta.OffsetTimeOriginal ?? '') }
        : {}),
    };
  },
  async frames(data) {
    const out = await decode(data, [
      '-an',
      '-vf',
      'fps=1/10:start_time=0:round=up,scale=640:-2',
      '-frames:v',
      '6',
      '-threads',
      '1',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
    ]);
    const frames = [];
    let start = 0;
    for (let i = 0; i < 6; i++) {
      const end = out.indexOf(Buffer.from([255, 217]), start);
      if (end < 0) break;
      frames.push({ seconds: i * 10, data: out.subarray(start, end + 2).toString('base64') });
      start = end + 2;
    }
    if (!frames.length) throw Error('no_frames');
    return frames;
  },
  async audio(data) {
    const out = await decode(data, ['-vn', '-t', '180', '-ac', '1', '-ar', '16000', '-f', 'wav']);
    return out.toString('base64');
  },
};
