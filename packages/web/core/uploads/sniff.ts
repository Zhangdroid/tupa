import { isHeic } from '../photos/readable';

/** What the bytes are, because a record may not say it, or say it wrong. */
export function sniff(bytes: Uint8Array): string | undefined {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith('%PDF-')) return 'application/pdf';
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  if (/^(II\*\0|MM\0\*)/.test(head)) return 'image/tiff';
  if (head.startsWith('RIFF') && head.slice(8) === 'WAVE') return 'audio/wav';
  if (head.startsWith('RIFF') && head.slice(8) === 'AVI ') return 'video/x-msvideo';
  if (/^FORM....AIF[FC]/s.test(head)) return 'audio/aiff';
  if (head.startsWith('ID3')) return 'audio/mpeg';
  if (head.startsWith('fLaC')) return 'audio/flac';
  if (head.startsWith('MThd')) return 'audio/midi';
  const start = String.fromCharCode(...bytes.subarray(0, 64));
  if (head.startsWith('OggS')) return start.includes('theora') ? 'video/ogg' : 'audio/ogg';
  if (head.startsWith('\x1aE\xdf\xa3'))
    return start.includes('matroska') ? 'video/x-matroska' : 'video/webm';
  if (head.startsWith('{\\rtf')) return 'application/rtf';
  // Sound without a label begins with its first frame.
  const [sync, version = 0, rate = 0xff] = bytes;
  if (sync === 0xff && rate >> 4 !== 15 && ((rate >> 2) & 3) !== 3) {
    if ((version & 0xe6) === 0xe2) return 'audio/mpeg';
    if ((version & 0xf6) === 0xf0) return 'audio/aac';
  }
  // One family of containers, told apart by the four letters of its brand.
  const [, brand] = /^....ftyp(....)/s.exec(head) ?? [];
  if (!brand) return undefined;
  if (/^avi[fs]/.test(brand)) return 'image/avif';
  if (isHeic(bytes)) return 'image/heic';
  if (brand === 'qt  ') return 'video/quicktime';
  if (brand.startsWith('3g')) return 'video/3gpp';
  if (/^M4[AB]/.test(brand)) return 'audio/mp4';
  if (/^(isom|iso\d|mp4\d|avc1|M4V|MSNV|dash)/.test(brand)) return 'video/mp4';
  return undefined;
}
