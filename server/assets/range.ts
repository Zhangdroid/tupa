import { digest, requireThat, type DB, type Storage } from '../core/platform';
import { partSize } from './limits';

/** Validate the blocks touched by a seek against receipts committed with the verified original. */
export async function verifiedRange(
  db: DB,
  storage: Storage,
  zone: string,
  key: string,
  asset: { hash: string; size: number },
  start: number,
  end: number,
  signal: AbortSignal,
) {
  const first = Math.floor(start / partSize);
  const last = Math.ceil(end / partSize);
  const hashes = await db.all<{ part: number; digest: string }>(
    'SELECT part,digest FROM asset_blocks WHERE zone=? AND hash=? AND part>? AND part<=? ORDER BY part',
    zone,
    asset.hash,
    first,
    last,
  );
  if (!hashes.length && storage.streams)
    return storage.streams.openVerified(key, asset, start, end, signal);
  requireThat(hashes.length === last - first, 500, 'missing_block_receipts');
  const source = await storage.range!(
    key,
    asset.size,
    first * partSize,
    Math.min(asset.size, last * partSize),
    signal,
  );
  if (!source) return null;
  const reader = source.getReader();
  let rest: Uint8Array | undefined;
  let index = first;
  async function block() {
    signal.throwIfAborted();
    const offset = index * partSize;
    const bytes = new Uint8Array(Math.min(partSize, asset.size - offset));
    let used = 0;
    while (used < bytes.length) {
      if (!rest?.length) rest = (await reader.read()).value;
      if (!rest) throw Error('asset_truncated');
      const length = Math.min(rest.length, bytes.length - used);
      bytes.set(rest.subarray(0, length), used);
      used += length;
      rest = rest.subarray(length);
    }
    const receipt = hashes[index - first]!;
    requireThat(
      receipt.part === index + 1 && (await digest(bytes.buffer)) === receipt.digest,
      500,
      'asset_corrupt',
    );
    index++;
    return bytes.subarray(Math.max(0, start - offset), Math.min(bytes.length, end - offset));
  }
  // Fail before sending headers if the first requested block is already corrupt.
  try {
    const initial = await block();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(initial);
      },
      async pull(controller) {
        try {
          if (index < last) controller.enqueue(await block());
          if (index === last) {
            await reader.cancel();
            controller.close();
          }
        } catch (error) {
          await reader.cancel().catch(() => {});
          controller.error(error);
        }
      },
      async cancel() {
        await reader.cancel();
      },
    });
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}
