import { hash } from '@tupa/schemas';
import type { AssetInfo } from './large-assets';

export const assetPartSize = 4 * 1024 * 1024;

export interface AssetFile extends AssetInfo {
  /** Opaque, durable, app-private file reference. Never sent to the host. */
  ref: string;
  /** The SHA-256 of each consecutive 4 MiB slice, including the shorter tail. */
  parts: readonly string[];
}

export type AssetReader = (
  file: Readonly<AssetFile>,
  start: number,
  endExclusive: number,
  signal?: AbortSignal,
) => Promise<ArrayBuffer>;

/** Persist only the validated manifest, never extra caller metadata or credentials. */
export function assetManifest({ ref, hash: digest, size, parts }: AssetFile): AssetFile {
  if (
    typeof ref !== 'string' ||
    !/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,254}$/.test(ref) ||
    !Number.isSafeInteger(size) ||
    size < 0 ||
    size > 128 * 1024 ** 3 ||
    !Array.isArray(parts) ||
    parts.length !== Math.ceil(size / assetPartSize)
  )
    throw Error('invalid_asset_manifest');
  return {
    ref,
    hash: hash.parse(digest),
    size,
    parts: Array.from(parts, (part) => hash.parse(part)),
  };
}
