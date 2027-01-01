# Data and sync

Implementing a client or server in another language? Start with the [independent v1 protocol and executable examples](../../conformance/v1/PROTOCOL.md).

## API and isolation

GET /openapi.json lists routes. Send JSON with Content-Type application/json, Authorization Bearer and an optional X-Zone-Id. IDs use UUIDv7. An account owns a space with a Personal zone. A second zone is a separate sync and access boundary. Sharing uses separately scoped guest credentials for dedicated zones. Requests outside the account or token's allowed zone fail. Use one sync cursor per account and zone. Tokens are bearer credentials. Keep them out of URLs and logs.

| Operation                        | HTTP                                             |
| -------------------------------- | ------------------------------------------------ |
| List and create zones            | GET or POST /v1/zones                            |
| Retry a new zone by UUIDv7       | PUT /v1/zones/{id} with name                     |
| Discover owned records by type   | GET /v1/me/records?type=tupa.trip&limit=30       |
| Storage usage                    | GET /v1/storage                                  |
| Registered types                 | GET /v1/schemas                                  |
| Create or list records           | POST or GET /v1/records                          |
| Read, edit, tombstone            | GET, PATCH or DELETE /v1/records/{id}            |
| Older snapshots                  | GET /v1/records/{id}/history?offset=0            |
| Restore a snapshot               | POST /v1/records/{id}/restore with seq           |
| Bidirectional relationships      | GET /v1/records/{id}/related                     |
| Query current data               | GET /v1/search or /v1/timeline                   |
| Wait for zone changes            | GET /v1/sync/watch                               |
| Exchange offline edits           | GET or POST /v1/sync                             |
| Import a small interchange file  | POST /v1/import with format and content          |
| Restore one archived snapshot    | POST /v1/restore with record and a login session |
| Preview retrieval with citations | POST /v1/ai/preview with question and optional q |

With `shared=1`, `GET /v1/me/records` also looks into zones that the person joined. Its first page then has `latest`, the last change of every zone the person can open. A device that has synced up to that number needs no `GET /v1/sync` for the zone, so one request tells it that nothing is new. A server without `latest` is older: sync every zone.

[Offline creation](../sync/offline.md#start-a-new-zone-offline) accepts the same ID and name from the same session owner on replay. A conflicting owner or label returns 409. The [owner directory](../build/trip.md#home-screen) requires a login session and one type. Pass the opaque next token as after. This account endpoint spans owned zones, unlike zone-specific record reads.

Create a record with a type and payload. Optional id and op make explicit retries possible. Patch with a patch object, an optional unset array and optional deleted flag. Send `{"deleted":false}` to undo a tombstone. Version 1 documents use JSON and an immutable type. An optional stable source string deduplicates imports within a zone and type. Names outside the reserved tupa namespace are available to extensions. Most built-in types permit additional JSON. [Shared purchases, repayments and participant records](../access/personal-views.md) use strict schemas. Financial edits require an expected revision. Ordinary records can opt into conditional updates too. In PATCH or a sync operation, set `expected` to the previously observed `updatedAt`. A stale clock returns 409. For strict source ownership checks also send `expectedOp` with the last acknowledged operation UUID. This requires `expected` and compares the current operation in the same write. An older field edit may leave the maximum clock unchanged, but it still changes the operation. Retrying a committed write with the same operation and mutation returns its original receipt. Omitting both guards on ordinary records preserves field-level merging. An extension owns validation of its custom fields. Use the schema package as the contract. Metadata and field clocks are separate from user-provided payload fields.

```json
{
  "type": "tupa.note",
  "payload": {
    "title": "Site visit",
    "content": "The lobby opens at eight.",
    "tags": ["travel"],
    "occurredAt": "2026-01-01T16:00:00Z"
  }
}
```

Folders and files use folderId for containment and title for display. Rename or move with a patch. Upload bytes before creating a record with assetId. To version a file, upload new bytes and patch assetId. Old versions pin their bytes. See [Storage](cloud-assets.md). Create a tupa.relation with from, to, kind and origin (manual, import or ai). AI-originated relations require confidence and evidence. Both endpoints must be non-relation records in the same zone. Related results are capped at 100. Deleting an endpoint hides it from related results.

Filters include q, type, source, tag, folder, from (inclusive), to (exclusive), deleted (0 or 1), offset and limit (1 to 100). Supply lat, lng and km together for a distance filter. Timeline defaults to all live records, newest event first. Search uses SQLite FTS5 prefix terms for ASCII words and normalized substring matching for mixed text and CJK. The latter may scan the zone. This is lexical search. No embedding service or automatic inference is required.

## Sync and storage lifecycle

A client persists operations in a local outbox before push. POST /v1/sync accepts an operations array of 1 to 10 mutations. Each includes op and id. Supply type on first creation. Send only changed top-level payload fields. Generate a fresh op per edit and retain it across retries. The same op returns the original receipt. A push batch commits one operation at a time. Retry the same operations after an interrupted response. Pull with GET /v1/sync?cursor=0&limit=30 and persist the returned cursor only after locally committing the page. Repeat while hasMore. Gaps between sequence numbers are normal.

If the server can identify a rejected operation, its 4xx JSON includes a zero-based `failedIndex` alongside `error`. For example, `{"error":"revision_conflict","failedIndex":1}` points to the second submitted operation. An invalid envelope fails before processing the batch. Payload and business validation can fail after earlier writes have committed. This position does not acknowledge any writes. Retry with stable operation IDs and use the change feed for confirmation.

For offline ordering send a unique clock (13 decimal epoch milliseconds, hyphen, six decimal logical digits, hyphen, device UUID). Advance beyond every observed clock before editing. Keep clocks within two minutes of the server. Without a clock, the server orders edits by receipt. A later edit to one field leaves unrelated fields intact. Arrays and nested objects are atomic. Deletion is an independent field, so a stale patch cannot revive a deleted record. Restore explicitly. Device clocks determine conflict order only; the authenticated account determines the writer. The change log is appended by SQLite triggers and currently retained indefinitely. Plan disk growth before bulk imports. The initial protocol has no history compaction or end-to-end encryption. [Sync watches](../sync/sync-watch.md) can prompt an earlier pull while a client is connected.

SQL migrations change core structures. New document types can use the existing table. The reader rejects unknown schema versions instead of rewriting them. Add an explicit upgrade function and compatibility tests before introducing v2. Keep originals separate from search indexes. The archive transfers the current per-zone data to another installation. It excludes credentials, login history and session state. See [Archives](../operate/cloud-archive.md).

## Development

- `packages/typescript/schemas` contains validation and format importers.
- `server/records` contains record services, sync and queries. See [server/ai](../../server/ai) for [AI adapters](../memory/cloud-ai.md).
- `server/storage` contains the SQLite/filesystem and D1/R2 adapters. The relational interface requires SQLite semantics, JSON and FTS5. A different SQL dialect will need query changes.
- `packages/typescript/sdk` contains the fetch client and SyncProvider contract.
- `server` holds HTTP, identity, private assets, [MCP](../memory/cloud-mcp.md), and SQL. Deployment and archive commands live in [scripts](../../scripts).
- `pnpm test` runs Vitest. Run `node --test scripts/ops/archive.test.mjs` for archive tests. Use `pnpm check` for formatting, lint and type checks.
- `pnpm cloud:smoke` creates temporary synthetic accounts and deletes them on completion. It consumes first-owner setup permanently. Set TUPA_DISPOSABLE=1 only on a disposable installation. Set TUPA_URL and TUPA_BOOTSTRAP for a remote test, plus TUPA_RESTORE_URL and TUPA_RESTORE_BOOTSTRAP to verify a separate destination.

The HTTP service uses Hono, its Node adapter and SimpleWebAuthn for credential verification. Zod and the MCP SDK are already used by Tupa. SQLite, file I/O, digests, tokens, fetch and streams use platform facilities. The deployment has no built-in paid model key.
