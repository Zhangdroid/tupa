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
