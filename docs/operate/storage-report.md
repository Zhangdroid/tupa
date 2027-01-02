# Inspect local storage without removing data

Stop all writers to a standalone installation using SQLite and local objects.
Use an encrypted scratch directory outside the source, as for [recovery](recovery.md).
Run `node scripts/tupa.mjs storage --data /private/stopped`. Never point the tool at
live data or metadata whose files are hosted remotely. For remote installations
use a restored local copy to check archived objects. Such a copy cannot reveal
extra objects left behind in a bucket.

The command opens a private database copy, streams file hashes, checks the
source tree for changes and prints counts only. It never follows object keys
from the database as paths. It does not reclaim any space.

- `objects` and `bytes` count physical files under files/. `blobs` and `parts`
  count expected whole objects and resumable upload parts. `missing` and
  `corrupt` count discrepancies against those expectations.
- `historicalOnly` protects objects retained by history or deleted records.
  `unreferenced` counts intact blobs without any current or historical
  reference. An unsynced edit on another device may still need them.
- `duplicateCopies` counts extra intact whole copies with the same SHA-256.
  They may belong to different people. Never combine them across access boundaries.
  Duplicate and unreferenced totals can overlap. Do not add their byte counts.
- `reservedOrRetired` covers files still known to the upload object registry
  outside committed blobs and parts. `untracked` counts other files lacking a
  database mapping. Investigate interrupted transfers or a mismatched restore.

Exit code 0 indicates no missing, corrupt or untracked file. Code 1 requests
review, and code 2 means the scan could not run safely. On integrity errors,
preserve the original and verify an independent backup before repairing a copy.

The installation check in `node scripts/tupa.mjs doctor --data /private/stopped` includes these same totals under `storage`. It reuses the stopped database copy and file hashes. Missing or corrupt objects produce an error. Untracked files request attention. Duplicate copies and unreferenced bytes are informational. None of these findings authorize cleanup.

## Compare a bucket with a verified installation backup

Use a trusted, complete installation backup from the same host and point in time, including the remote files. Pause writers while obtaining a consistent snapshot. This check covers referenced blobs and unfinished parts. It verifies the archive first. It never uploads, removes or repairs objects. Do not pass a zone export.

```sh
node scripts/tupa.mjs storage --archive /private/backup --inventory /private/inventory.json
```

For this offline mode, normalize a complete listing from a dedicated bucket to a UTF-8 JSON file up to 64 MiB. Set `complete` only after collecting all pages. Every entry has a unique opaque key and nonnegative integer byte count. When available supply the lowercase SHA-256 digest of the original bytes. An ETag is insufficient. Do not share this file with an agent.

```json
{ "version": 1, "complete": true, "objects": [{ "key": "example", "bytes": 123 }] }
```

Entries without a digest remain `sizeOnly` even when their length matches. Objects outside the restore set count as `extra`. They can be active uploads, newer files or reserved keys. Never treat that count as permission to delete.

For a direct read, first run `pnpm build` and set [S3 environment variables](portability.md) in the operator process with read-only access. Explicitly running the following command sends signed GET requests for all expected keys, potentially incurring request and transfer charges.

```sh
node scripts/tupa.mjs storage --archive /private/backup --verify-s3
```

Direct reads verify the complete digest. Originals above 32 MiB use a streaming range request. There is no listing in this mode, so `extra` is null. A 404 counts as missing. Denied reads, redirects, interrupted transfers and oversized responses count as unreadable. Mismatched bytes count separately. Reports contain counts only. Exit 0 means all expected objects verified and no extra objects were reported. Exit 1 requires review and exit 2 means the check could not run. Neither mode can prove that a changing bucket is a consistent snapshot.
