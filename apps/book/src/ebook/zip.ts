/** What a file inside may grow to. A small file that unpacks to more than this is a trick. */
const largest = 64 * 1024 * 1024;

export interface Archive {
  names: string[];
  read: (name: string) => Promise<Uint8Array<ArrayBuffer> | undefined>;
}

/** Reads the list at the end of a zip file. Each file is only unpacked when it is asked for. */
export function openZip(bytes: Uint8Array<ArrayBuffer>): Archive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  // A comment of up to 64 KB may stand behind the list.
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw Error('not_a_zip');
  const found = new Map<string, { method: number; packed: number; size: number; start: number }>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) break;
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    found.set(name, {
      method: view.getUint16(at + 10, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      start: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return {
    names: [...found.keys()],
    async read(name) {
      const entry = found.get(name);
      if (!entry) return undefined;
      const { method, packed, size, start } = entry;
      if (size > largest) throw Error('too_large');
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const body = bytes.subarray(from, from + packed);
      if (method === 0) return body.slice();
      if (method !== 8) throw Error('unknown_compression');
      const reader = new Blob([body])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'))
        .getReader();
      // The size that the file claims is no promise.
      const parts: Uint8Array<ArrayBuffer>[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > largest) {
          await reader.cancel();
          throw Error('too_large');
        }
        parts.push(value);
      }
      const whole = new Uint8Array(total);
      let offset = 0;
      for (const part of parts) {
        whole.set(part, offset);
        offset += part.length;
      }
      return whole;
    },
  };
}
