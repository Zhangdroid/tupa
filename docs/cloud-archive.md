# Tupa archives

Use the archive CLI to copy a zone from a Tupa server, verify the copy offline, or restore it to a new zone on another compatible server. It runs with Node.js 24 and the repository script.

## Export and verify

Set `TUPA_URL` to the server origin and supply an authorized bearer token in `TUPA_TOKEN`. To choose a specific zone, set `TUPA_ZONE` to its ID. Without that setting the server uses the token's default zone. Use an HTTPS origin for remote servers.

```sh
node scripts/archive.mjs export my-tupa-archive
node scripts/archive.mjs verify my-tupa-archive
```

Choose a destination directory that does not exist. Pause writes to the source zone during export when you need a consistent point-in-time copy. Export reads the sync feed and asset listing in pages. If it stops early, the manifest is absent or verification fails. Choose a fresh directory for a retry.

The archive contains private data in plain text and original binary formats. Keep it in private storage. Verification checks internal consistency and content integrity. Anyone who can modify both the archive data and manifest can produce a different archive that passes verification.

## Restore

Create a destination zone on the target server. Set `TUPA_URL`, `TUPA_TOKEN` and `TUPA_ZONE` for that destination.

```sh
node scripts/archive.mjs import my-tupa-archive
```

Import verifies the complete archive locally before uploading. It checks asset and relation references, participants on active purchases, parent purchases for payments, original payments for reversals, and targets of visits and highlights. A deleted book or place can still be a valid target. The destination still validates the payload and enforces permissions. Import copies assets first and restores records in dependency order. Reversed payments and their corrections precede replacement payments. Relations come last. The server assigns the destination zone and preserves record IDs. If a request fails partway through, retry the same archive against the same destination. The server accepts matching items and rejects divergent records with the same identity.

## Directory format

| Path              | Contents                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json`   | Archive format version, export time, source zone when known, sync cursor, record count, records SHA-256, and a sorted asset index.      |
| `records.ndjson`  | One UTF-8 JSON object per line. Each is the latest complete cloud record, including its identity, payload, clocks, and deletion status. |
| `assets/<sha256>` | Original binary bytes. The file name is the lowercase SHA-256 of the content. The manifest also lists its size in bytes.                |

Accounts, credentials, zone memberships, participant bindings, projection policies and access grants stay on the issuing server. A selected highlight or visit keeps its selection in the source record. Before enabling projections on the new host, review selections and re-establish the intended identities and permissions.
