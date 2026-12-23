# Private cloud assets

An asset is an immutable byte sequence identified by its lowercase hexadecimal SHA-256 digest. An authenticated zone selects which assets a request can access. Identical bytes are deduplicated within that zone and use independent storage in other zones. Quota counts the owner's stored bytes and active upload reservations across all of their zones.

| Method and path                   | Body or result                                                                                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/assets/capabilities`     | Returns the active storage limits and optional range and streaming capabilities.                                                                     |
| `PUT /v1/assets/:hash`            | Send raw bytes, up to 32 MiB. Returns `{ hash, size }`. Repeating a verified PUT for an existing asset returns the same metadata.                    |
| `GET /v1/assets/:hash`            | Downloads verified raw bytes as an attachment.                                                                                                       |
| `GET /v1/assets?after=:hash`      | Returns `{ items: [{ hash, size }], next? }` in hash order, up to 100 entries. Omit `after` for the first page. Use `next` as the subsequent cursor. |
| `DELETE /v1/assets/:hash`         | Removes an unreferenced asset. A reference in any stored record or retained version makes the request return 409.                                    |
| `POST /v1/assets/:hash/downloads` | Returns `{ url, expiresAt }`. Resolve the relative URL against the server endpoint. The link expires after 15 minutes.                               |
| `GET /download/:token`            | Downloads the asset without an account session. Anyone with the link has access until expiry or deletion of the asset.                               |

Temporary links stop working as soon as the owner starts account deletion. The server checks the link before reading storage and again before releasing the response, including for byte ranges. A transfer already in progress can finish. Deleting and re-uploading identical bytes does not restore a link.

Upload assets before records that reference them through `payload.assetId`. File metadata such as title and folder lives in records, whose revision history retains its asset references. Quota errors return 413 and digest mismatches return 422.

## Resumable uploads

1. Send `{ hash, size }` to `POST /v1/assets/uploads` with the final byte count and digest. The response includes an upload ID, 4 MiB part size, received part numbers, and a reservation expiry 24 hours after creation. Calling this endpoint again for the same active upload resumes it. An existing asset returns `{ hash, size, complete: true }`.
2. Send each part to `PUT /v1/assets/uploads/:id/parts/:part`, starting with part number 1. Send exactly 4 MiB per part except for the final part, which may be smaller. Parts may arrive in any order. Retrying with the same bytes succeeds. Different bytes for a received part return 409. Send the optional `X-Part-SHA256` header with the lowercase hexadecimal digest for that part. A mismatch returns 422 before storage. Check the returned `{ part, hash }` receipt.
3. Use `GET /v1/assets/uploads/:id` to retrieve received part numbers. Use `POST /v1/assets/uploads/:id/complete` when all parts are present. The server verifies the final digest before publishing the asset. If the completion response is interrupted, retry the start request to check whether the asset already exists.
4. Use `DELETE /v1/assets/uploads/:id` to abort and release the reservation. Expired reservations stop counting toward quota and their stored parts are collected on a subsequent upload or abort in the zone.

Failed or interrupted writes may leave an internal object eligible for cleanup. Subsequent upload and abort requests in the zone retry cleanup in bounded batches. A local assembly can temporarily need space for both the received parts and the complete file.

## Large assets and range downloads

Check `GET /v1/assets/capabilities` with an authenticated owner session. Byte counts use binary units. The owner's remaining quota can be lower than the transport limit.

| Built-in storage | directMaxBytes | multipartMaxBytes | partSize | streaming | range |
| ---------------- | -------------: | ----------------: | -------: | --------- | ----- |
| Node local files |       33554432 |        4294967296 |  4194304 | true      | true  |
| S3 or Workers R2 |       33554432 |          33554432 |  4194304 | false     | false |

All direct PUT requests remain limited to 32 MiB. Larger files require resumable upload and a streaming adapter. Unsupported sizes return 413. The Node adapter rechecks the size and digest of every part, computes the final SHA-256 incrementally and publishes only a verified complete file. The asset layout and version 1 archive format are unchanged. The [archive CLI](../operate/cloud-archive.md) streams large files and verifies that the destination advertises sufficient multipart capacity before restoring any items. The CLI cannot predict disk exhaustion or quota changes during import.

On a range-capable host, send a single `Range: bytes=START-END`, `bytes=START-` or `bytes=-LENGTH` to the authenticated download route or a valid temporary link. End positions are inclusive. A successful range returns 206 and `Content-Range`. Invalid, multiple or unsatisfiable ranges return 416. A mismatched `If-Range` validator requests a full response. Storage without range support returns 501 for a range request. Each streamed download verifies the complete object on one file handle and checks the blocks again during delivery. Use one transfer per download or resumption. A separate request for every part repeats full-object verification.

## SDK transfer helper

Use `@tupa/sdk/large-assets` with an explicit trusted host, zone UUID and current bearer token. The SDK accepts an optional AbortSignal as `endpoint.signal`. A failed or expired session requires a retry with valid credentials for the same zone.

```ts
import { assetCapabilities, uploadAsset, downloadAsset } from '@tupa/sdk/large-assets';

const endpoint = { origin, zoneId, token };
const capabilities = await assetCapabilities(endpoint);
const asset = { hash, size: file.size };
await uploadAsset(endpoint, asset, (start, end) => file.slice(start, end).arrayBuffer());
await downloadAsset(
  endpoint,
  asset,
  async (chunk, offset) => {
    await sink.writeAt(offset, chunk);
    await sink.saveOffset(offset + chunk.length);
  },
  savedOffset,
);
```

Compute the complete file digest before upload using an incremental SHA-256 implementation on the device. Keep the file immutable during transfer. Repeating `uploadAsset` checks the existing reservation and reads only missing slices. For downloads, bind saved offsets to the same host, zone, digest and output file. Supply zero for a new file. The callback receives chunks in order, with backpressure. Verify the complete local file against the expected digest before exposing it. A transfer without range support must restart at zero.

The in-memory input to `createWithAsset` remains limited to 32 MiB. Use the [file-backed offline queue](../sync/offline-assets.md) and `createWithLargeAsset` for larger files, or transfer the bytes first and link the returned hash in a record. Media extraction that needs a whole buffer skips files over 32 MiB. Their metadata and text fields remain searchable. When extraction was requested, an affected result has `partial: true` and `metadata.skipped: "large_asset"`.

Full-host recovery to the buffered S3 adapter rejects backups containing blobs or pending upload reservations over 32 MiB with `remote_asset_too_large` before the first remote object request. Restore these backups to local files. Keep the original backup until a migration has been verified.
