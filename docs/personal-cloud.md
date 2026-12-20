# Tupa Personal Cloud v0.1

Tupa Cloud is an optional user-operated backend. Each client can continue to work from its own SQLite database offline. Installing the server leaves existing client databases unchanged.

## Run on your own machine

Use Node 24.11 or newer and the pnpm version in the root manifest. From the repository root run:

```sh
pnpm install --frozen-lockfile
pnpm cloud:dev
```

Open http://localhost:8787 for owner setup. See [remote NAS access](cloud-nas.md) for Tailscale and optional guest-only ingress, [sign-in](cloud-auth.md) for passkeys and [sharing](cloud-sharing.md) for invitation flows.

The process listens on 127.0.0.1:8787. A new directory at `.tupa-cloud` holds the database, content, a private bootstrap secret and a local development outbox. Override the path with TUPA_DATA. To run in a container, use `docker compose up -d --build`. The named volume mounts at /data. The published port is loopback-only. Put a TLS reverse proxy in front of it for remote access. Keep bootstrap material, mail codes, the database and bearer tokens private. Back up the whole directory with the service stopped, including SQLite WAL files. The export command below has a different scope.

For first registration pass the local bootstrap value as the bootstrap property on POST /v1/auth/register alongside email and password. The first registered user is the administrator. The bootstrap secret works only for the first account. Initialization stays closed after account deletion. Remove the Worker bootstrap secret after setup. A normal login needs only email and password. See [Identity](cloud-auth.md) for auth routes. Open registration is opt-in. Never expose the development outbox over HTTP.

## Deploy to your own Cloudflare account

The Cloudflare adapter requires a D1 database, a private R2 bucket and a Worker. Select unique resource names for your account. The Worker serves both REST and MCP. The example names target development. Check the target account and available quotas before provisioning.

```sh
export TUPA_ORIGIN=https://cloud.example.com
export TUPA_CLOUD_NAME=tupa-cloud-dev TUPA_BUCKET=tupa-cloud-assets-dev
pnpm exec wrangler d1 create "$TUPA_CLOUD_NAME"
pnpm exec wrangler r2 bucket create "$TUPA_BUCKET"
pnpm cloud:deploy
pnpm exec wrangler secret put TUPA_PEPPER --name "$TUPA_CLOUD_NAME"
pnpm exec wrangler secret put TUPA_BOOTSTRAP --name "$TUPA_CLOUD_NAME"
```

Generate separate, high-entropy secrets with a password manager and keep an encrypted backup of the pepper. Losing or changing that secret invalidates password verification. No real mail delivery is configured in the Worker. Cloud deployments default to closed registration. Do not invite real users until you have configured mail, reviewed authentication and retention policy, and tested restores. Verify `GET /health` and the protected routes on your own URL. The deploy command resolves D1 by name, writes an ignored config, applies pending SQL and deploys. SQL migrations are append-only. Back up before upgrades. Rolling back a Worker does not roll back database changes.

## API and isolation

GET /openapi.json lists routes. Send JSON with Content-Type application/json, Authorization Bearer and an optional X-Zone-Id. IDs use UUIDv7. An account owns a space with a Personal zone. A second zone is a separate sync and access boundary. Sharing uses separately scoped guest credentials for dedicated zones. Requests outside the account or token's allowed zone fail. Use one sync cursor per account and zone. Tokens are bearer credentials. Keep them out of URLs and logs.

| Operation                        | HTTP                                             |
| -------------------------------- | ------------------------------------------------ |
| List and create zones            | GET or POST /v1/zones                            |
| Storage usage                    | GET /v1/storage                                  |
| Registered types                 | GET /v1/schemas                                  |
| Create or list records           | POST or GET /v1/records                          |
| Read, edit, tombstone            | GET, PATCH or DELETE /v1/records/{id}            |
| Older snapshots                  | GET /v1/records/{id}/history?offset=0            |
| Restore a snapshot               | POST /v1/records/{id}/restore with seq           |
| Bidirectional relationships      | GET /v1/records/{id}/related                     |
| Query current data               | GET /v1/search or /v1/timeline                   |
| Exchange offline edits           | GET or POST /v1/sync                             |
| Import a small interchange file  | POST /v1/import with format and content          |
| Restore one archived snapshot    | POST /v1/restore with record and a login session |
| Preview retrieval with citations | POST /v1/ai/preview with question and optional q |

Create a record with a type and payload. Optional id and op make explicit retries possible. Patch with a patch object, an optional unset array and optional deleted flag. Send `{"deleted":false}` to undo a tombstone. Version 1 documents use JSON and an immutable type. An optional stable source string deduplicates imports within a zone and type. Names outside the reserved tupa namespace are available to extensions. The system validates built-in fields but permits additional JSON. An extension owns validation of its custom fields. Use the schema package as the contract. Metadata and field clocks are separate from user-provided payload fields.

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

For offline ordering send a unique clock (13 decimal epoch milliseconds, hyphen, six decimal logical digits, hyphen, device UUID). Advance beyond every observed clock before editing. Keep clocks within two minutes of the server. Without a clock, the server orders edits by receipt. A later edit to one field leaves unrelated fields intact. Arrays and nested objects are atomic. Deletion is an independent field, so a stale patch cannot revive a deleted record. Restore explicitly. Device clocks determine conflict order only; the authenticated account determines the writer. The change log is appended by SQLite triggers and currently retained indefinitely. Plan disk growth before bulk imports. The initial protocol has no history compaction, end-to-end encryption or live push notifications.

SQL migrations change core structures. New document types can use the existing table. The reader rejects unknown schema versions instead of rewriting them. Add an explicit upgrade function and compatibility tests before introducing v2. Keep originals separate from search indexes. The archive transfers the current per-zone data to another installation. It excludes credentials, login history and session state. See [Archives](cloud-archive.md).

## Reproducible checks

Run `pnpm cloud:roundtrip` to start two isolated local instances with disposable credentials. The script applies migrations, starts the Workers emulator with private D1 and R2 bindings, creates test accounts, tests authorization and search, exports the source zone, verifies checksums, restores to Node and removes the temporary data. This does not publish a Worker.

For a first deployment in a development checkout with a prepared, ignored `server/.wrangler/dev-secrets.json` containing exactly TUPA_PEPPER and TUPA_BOOTSTRAP, `pnpm cloud:deploy --dev-secrets` uploads both secrets together with the development Worker. Never replace the pepper for an existing installation. Regular redeployments do not require this flag.

## Development

- `packages/schemas` contains validation and format importers.
- `server/records` contains record services, sync and queries. See [server/ai](../server/ai) for [AI adapters](cloud-ai.md).
- `server/storage` contains the SQLite/filesystem and D1/R2 adapters. The relational interface requires SQLite semantics, JSON and FTS5. A different SQL dialect will need query changes.
- `packages/sdk` contains the fetch client and SyncProvider contract.
- `server` holds HTTP, identity, private assets, [MCP](cloud-mcp.md), and SQL. Deployment and archive commands live in [scripts](../scripts).
- `pnpm test` runs Vitest. Run `node --test scripts/archive.test.mjs` for archive tests. Use `pnpm check` for formatting, lint and type checks.
- `pnpm cloud:smoke` creates temporary synthetic accounts and deletes them on completion. It consumes first-owner setup permanently. Set TUPA_DISPOSABLE=1 only on a disposable installation. Set TUPA_URL and TUPA_BOOTSTRAP for a remote test, plus TUPA_RESTORE_URL and TUPA_RESTORE_BOOTSTRAP to verify a separate destination.

The HTTP service uses Hono, its Node adapter and SimpleWebAuthn for credential verification. Zod and the MCP SDK are already used by Tupa. SQLite, file I/O, digests, tokens, fetch and streams use platform facilities. The deployment has no built-in paid model key.
