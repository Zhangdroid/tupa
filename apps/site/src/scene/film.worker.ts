interface Order {
  id: number;
  sheet: Blob;
  at: readonly number[];
  columns: number;
  count: number;
}

/** One after the other, so that several films at once do not fill the memory. */
let line = Promise.resolve();
const unpack = async ({ id, sheet, at, columns, count }: Order) => {
  const [, , w = 0, h = 0] = at;
  const whole = await createImageBitmap(sheet);
  const frames = await Promise.all(
    Array.from({ length: count }, (_, i) =>
      createImageBitmap(whole, (i % columns) * w, Math.floor(i / columns) * h, w, h),
    ),
  );
  whole.close();
  (self as unknown as Worker).postMessage({ id, frames }, frames);
};
self.onmessage = ({ data }: MessageEvent<Order>) => {
  line = line.then(() => unpack(data)).catch(() => postMessage({ id: data.id }));
};
