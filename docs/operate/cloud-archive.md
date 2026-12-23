# Tupa archives

Use the archive CLI to copy a zone from a Tupa server, verify the copy offline, or restore it to a new zone on another compatible server. It runs with Node.js 24 and the repository script.

## Download from the settings

**Copy or delete** in the settings of any web app downloads the whole account as one ZIP file. Unpack it, and each folder in `zones` is an archive as described below, ready for `verify` and `import`. The browser prepares the file in memory, up to 4 GB. Use the command for a larger account.

## Export and verify

Set `TUPA_URL` to the server origin and supply an authorized bearer token in `TUPA_TOKEN`. To choose a specific zone, set `TUPA_ZONE` to its ID. Without that setting the server uses the token's default zone. Use an HTTPS origin for remote servers.

```sh
node scripts/ops/archive.mjs export my-tupa-archive
node scripts/ops/archive.mjs verify my-tupa-archive
```

Choose a destination directory that does not exist. Pause writes to the source zone during export when you need a consistent point-in-time copy. Export reads the sync feed and asset listing in pages. If it stops early, the manifest is absent or verification fails. Choose a fresh directory for a retry.

The archive contains private data in plain text and original binary formats. Keep it in private storage. Verification checks internal consistency and content integrity. Anyone who can modify both the archive data and manifest can produce a different archive that passes verification.

## Restore

Create a destination zone on the target server. Set `TUPA_URL`, `TUPA_TOKEN` and `TUPA_ZONE` for that destination.

```sh
node scripts/ops/archive.mjs import my-tupa-archive
```

Import verifies the complete archive locally before uploading. It checks asset and relation references, participants on active purchases, parent purchases for payments, original payments for reversals, and targets of visits and highlights. A deleted book or place can still be a valid target. The destination still validates the payload and enforces permissions. Import copies assets first and restores records in dependency order. Reversed payments and their corrections precede replacement payments. Relations come last. The server assigns the destination zone and preserves record IDs. If a request fails partway through, retry the same archive against the same destination. The server accepts matching items and rejects divergent records with the same identity.

## Directory format

| Path              | Contents                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json`   | Archive format version, export time, source zone when known, sync cursor, record count, records SHA-256, and a sorted asset index.      |
| `records.ndjson`  | One UTF-8 JSON object per line. Each is the latest complete cloud record, including its identity, payload, clocks, and deletion status. |
| `assets/<sha256>` | Original binary bytes. The file name is the lowercase SHA-256 of the content. The manifest also lists its size in bytes.                |

Accounts, credentials, zone memberships, participant bindings, projection policies and access grants stay on the issuing server. A selected highlight or visit keeps its selection in the source record. Before enabling projections on the new host, review selections and re-establish the intended identities and permissions.

## Export open formats offline

Use Node.js 24 with `scripts/ops/portable-export.mjs` and its sibling `scripts/ops/archive.mjs`. This operation only reads local files. It requires no installed packages, server, bearer or data import. Keep the archive and destination in private storage and stop other writes to both folders while exporting or verifying.

```sh
node scripts/ops/portable-export.mjs export my-tupa-archive reading-copy
node scripts/ops/portable-export.mjs verify reading-copy
node scripts/ops/portable-export.mjs verify reading-copy --archive my-tupa-archive
```

Choose a new directory outside the archive, with an existing parent. The exporter verifies the entire input archive first, including omitted attachments and tombstones. By default it writes the latest live records in ID order. Add `--include-deleted` to also expose deleted payloads. Add `--with-assets` to copy the original binary files referenced by the selected records. Both flags can be combined. Assets without a selected reference stay in the source archive. Asset verification and copying stream bytes. Allow memory for the zone's record set.

| File            | Contents                                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `records.json`  | Array of complete record envelopes for programmatic use, including extensions, clocks, source strings and references.                                          |
| `records.csv`   | Quoted spreadsheet rows with IDs, timestamps, source, label and JSON payload. Cells starting with potential spreadsheet formulas receive a leading apostrophe. |
| `records.md`    | Record headings, readable text and JSON payloads. Untrusted input stays in indented code blocks.                                                               |
| `manifest.json` | Selection flags, zone, counts, linked asset hashes and SHA-256 digests with byte lengths for all three formats.                                                |
| `assets/`       | Optional verified copies named by SHA-256. No title or other payload field is used as a filename.                                                              |

Import the CSV as UTF-8 text with comma separators and spreadsheet formulas disabled. Treat Markdown as untrusted input and avoid viewers that execute scripts or fetch remote resources. Use JSON when exact values matter. All formats may contain personal data. A live record can still mention a deleted record or another person's name.

Standalone verification checks the expected file set, regular files, sizes, digests, selected assets and consistency of the derived formats with JSON. Supplying `--archive` also verifies the original and reconstructs the expected export from it. Integrity checks alone cannot authenticate an archive or export against someone who can replace both the data and its manifest. Keep the trusted original for restore. These files are reading copies and may omit dependencies. On failure, keep any incomplete output private and use a fresh destination.
