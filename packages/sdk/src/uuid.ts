let last = 0;
let counter = 0;

/** A UUIDv7. Ids made in one page sort in the order they were made, also within a millisecond. */
export function uuid7() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const clock = Date.now();
  if (clock > last) {
    last = clock;
    // Starting in the lower half leaves room to count up.
    counter = ((b[6]! & 7) << 8) | b[7]!;
  } else if (++counter > 0xfff) {
    last++;
    counter = 0;
  }
  let now = last;
  for (let i = 5; i >= 0; i--) {
    b[i] = now % 256;
    now = Math.floor(now / 256);
  }
  b[6] = 0x70 | (counter >> 8);
  b[7] = counter & 255;
  b[8] = 0x80 | (b[8]! & 63);
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
