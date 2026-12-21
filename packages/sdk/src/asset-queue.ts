import { assetManifest, assetPartSize, type AssetReader } from './asset-manifest';
import { assetHash } from './assets';
import type { TupaClient } from './index';
import { uploadAsset } from './large-assets';
import type { LargeAssetProvider, ReplicaScope } from './offline';

export { assetManifest, assetPartSize, type AssetReader, type AssetFile } from './asset-manifest';

/** Pin the file reader and uploads to the same owner session as record sync. */
export function assetQueueProvider(
  client: TupaClient,
  scope: ReplicaScope,
  read: AssetReader,
  options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): LargeAssetProvider {
  if (scope.grantId !== undefined) throw Error('owner_required');
  const bound = client.syncProvider(scope);
  const { origin, zoneId } = scope;
  const { signal, fetch: transport = fetch } = options;
  return {
    ...bound,
    async uploadLarge(input, check) {
      const file = assetManifest(input);
      const source = Object.freeze({ ...file, parts: Object.freeze([...file.parts]) });
      const credentials = client.credentials;
      const token = credentials.accessToken;
      function guard() {
        signal?.throwIfAborted();
        if (client.credentials !== credentials || client.credentials.accessToken !== token)
          throw Error('session_changed');
        check();
      }
      guard();
      // Verify the pinned account and explicit zone even when called outside a replica.
      if ((await bound.pull(0, 1)).zoneId !== zoneId) throw Error('zone_mismatch');
      guard();
      await uploadAsset(
        {
          origin,
          zoneId,
          token,
          ...(signal && { signal }),
          fetch: (url, init) => {
            guard();
            return transport(url, init);
          },
        },
        file,
        async (start, end) => {
          guard();
          if (start % assetPartSize || end !== Math.min(start + assetPartSize, file.size))
            throw Error('unexpected_part_size');
          let bytes: ArrayBuffer;
          try {
            bytes = (await read(source, start, end, signal)).slice(0);
          } catch {
            guard();
            throw Error('asset_unavailable');
          }
          guard();
          if (
            bytes.byteLength !== end - start ||
            (await assetHash(bytes)) !== file.parts[start / assetPartSize]
          )
            throw Error('asset_changed');
          return bytes;
        },
      );
      guard();
    },
  };
}
