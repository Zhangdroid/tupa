# Private cloud assets

An asset is an immutable byte sequence identified by its lowercase hexadecimal SHA-256 digest. An authenticated zone selects which assets a request can access. Identical bytes are deduplicated within that zone and use independent storage in other zones. Quota counts the owner's stored bytes and active upload reservations across all of their zones.

| Method and path                   | Body or result                                                                                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUT /v1/assets/:hash`            | Send raw bytes, up to 32 MiB. Returns `{ hash, size }`. Repeating a verified PUT for an existing asset returns the same metadata.                    |
| `GET /v1/assets/:hash`            | Downloads verified raw bytes as an attachment.                                                                                                       |
| `GET /v1/assets?after=:hash`      | Returns `{ items: [{ hash, size }], next? }` in hash order, up to 100 entries. Omit `after` for the first page. Use `next` as the subsequent cursor. |
| `DELETE /v1/assets/:hash`         | Removes an unreferenced asset. A reference in any stored record or retained version makes the request return 409.                                    |
| `POST /v1/assets/:hash/downloads` | Returns `{ url, expiresAt }`. Resolve the relative URL against the server endpoint. The link expires after 15 minutes.                               |
| `GET /download/:token`            | Downloads the asset without an account session. Anyone with the link has access until expiry or deletion of the asset.                               |

Upload assets before records that reference them through `payload.assetId`. File metadata such as title and folder lives in records, whose revision history retains its asset references. Quota errors return 413 and digest mismatches return 422.

## Resumable uploads

1. Send `{ hash, size }` to `POST /v1/assets/uploads` with the final byte count and digest. The response includes an upload ID, 4 MiB part size, received part numbers, and a reservation expiry 24 hours after creation. Calling this endpoint again for the same active upload resumes it. An existing asset returns `{ hash, size, complete: true }`.
2. Send each part to `PUT /v1/assets/uploads/:id/parts/:part`, starting with part number 1. Send exactly 4 MiB per part except for the final part, which may be smaller. Parts may arrive in any order. Retrying with the same bytes succeeds. Different bytes for a received part return 409.
3. Use `GET /v1/assets/uploads/:id` to retrieve received part numbers. Use `POST /v1/assets/uploads/:id/complete` when all parts are present. The server verifies the final digest before publishing the asset. If the completion response is interrupted, retry the start request to check whether the asset already exists.
4. Use `DELETE /v1/assets/uploads/:id` to abort and release the reservation. Expired reservations stop counting toward quota and their stored parts are collected on a subsequent upload or abort in the zone.

The final asset has a 32 MiB limit for both upload methods. Failed or interrupted writes may leave an internal object eligible for cleanup. Subsequent upload and abort requests in the zone retry cleanup in bounded batches.
