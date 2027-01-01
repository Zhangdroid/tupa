export interface ZipEntry {
  /** With `/` between folders. A name that ends with one is an empty folder. */
  name: string;
  data?: string | ArrayBuffer;
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
const [maxSize, maxCount] = [0xffffffff, 0xffff];

/** A ZIP file without compression. Everything that opens ZIP files reads it. */
export function zip(entries: readonly ZipEntry[], now = new Date()): Blob {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let [offset, directorySize] = [0, 0];
  for (const { name: text, data = '' } of entries) {
    const name = encoder.encode(text);
    const bytes = typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data);
    // The version to read it, UTF-8 names, no compression, time, date, checksum and sizes.
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true);
    common.setUint16(2, 0x800, true);
    common.setUint16(6, time, true);
    common.setUint16(8, date, true);
    common.setUint32(10, crc32(bytes), true);
    common.setUint32(14, bytes.length, true);
    common.setUint32(18, bytes.length, true);
    common.setUint16(22, name.length, true);
    const position = new DataView(new ArrayBuffer(14));
    position.setUint32(6, text.endsWith('/') ? 0x10 : 0, true);
    position.setUint32(10, offset, true);

    parts.push(signature(0x04034b50), common, name, new Blob([bytes]));
    directory.push(signature(0x02014b50), new Uint8Array([20, 0]), common, position, name);
    offset += 30 + name.length + bytes.length;
    directorySize += 46 + name.length;
  }
  if (entries.length > maxCount || offset + directorySize > maxSize) throw Error('zip_too_large');
  const end = new DataView(new ArrayBuffer(18));
  end.setUint16(4, entries.length, true);
  end.setUint16(6, entries.length, true);
  end.setUint32(8, directorySize, true);
  end.setUint32(12, offset, true);
  return new Blob([...parts, ...directory, signature(0x06054b50), end], {
    type: 'application/zip',
  });
}

function signature(value: number) {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, value, true);
  return view;
}
