import type { Context } from 'hono';

/** The formats every browser and phone can show. The bytes decide, not what a client says. */
export function photoType(data: Uint8Array) {
  const starts = (offset: number, ...expected: number[]) =>
    expected.every((byte, index) => data[offset + index] === byte);
  if (starts(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return undefined;
}

export function encode(data: Uint8Array) {
  let text = '';
  // One call cannot take an argument for every byte of a photo.
  for (let at = 0; at < data.length; at += 8192)
    text += String.fromCharCode(...data.subarray(at, at + 8192));
  return btoa(text);
}

export function photoResponse(c: Context, photo: { id: string; type: string; data: string }) {
  const data = Uint8Array.from(atob(photo.data), (letter) => letter.charCodeAt(0));
  return c.body(data, 200, {
    'Content-Type': photo.type,
    'X-Content-Type-Options': 'nosniff',
    ETag: `"${photo.id}"`,
  });
}
