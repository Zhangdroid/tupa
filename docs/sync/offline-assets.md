# Offline file uploads across restarts

Use this SDK queue when an owner wants to attach an immutable file to a new
[offline record](offline.md). It reuses the [multipart protocol](../data/cloud-assets.md).
The existing `createWithAsset` method stores up to 32 MiB directly in SQLite.
`createWithLargeAsset` stores a durable **reference** to a separately retained
file, its byte length, its digest and the digests of all 4 MiB parts. The local
record, manifest and pending operation commit in the same SQLite transaction.

## Node example

First copy the selected file into a private, durable directory belonging to
this host, account and zone. Use a random stable name, protect the directory and
its parents, and keep credentials and the SQLite database elsewhere. Wait until
the copy is durable before enqueueing. A temporary picker path can disappear
after a restart.

```ts
import { DatabaseSync } from 'node:sqlite';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { assetQueueProvider } from '@tupa/sdk/asset-queue';
import { nodeAssetFiles } from '@tupa/sdk/node-asset-files';

// Use a previously authenticated TupaClient and a stored owner scope.
const db = new DatabaseSync(dbPath);
const driver = sqliteDriver(db);
const files = nodeAssetFiles(privateDirectory);
const provider = assetQueueProvider(client, scope, files.read);
const replica = new OfflineReplica(driver, scope, provider);

// Only on the initial user action. No network is required.
const file = await files.prepare('selected-892c.bin');
const record = replica.createWithLargeAsset('tupa.file', { title: 'Archive' }, file);

// On reconnect or restart, reopen the same database and scope and call sync.
// Do not repeat the create call, which would create a separate record.
await replica.sync();
```

`prepare` hashes the file incrementally. The Node adapter reads only regular
files with a single link in the selected directory. Path separators, URLs and
symbolic links are rejected. It does not manage the original, copy files,
create the directory or delete source bytes.

Other runtimes can supply an `AssetReader` and a manifest prepared locally.
The reader gets the file descriptor, start, exclusive end and optional
`AbortSignal` and returns an `ArrayBuffer`. The descriptor contains `ref`,
`size`, `hash` and `parts`. Use lowercase hexadecimal SHA-256 for the full file
and for each consecutive 4 MiB slice including any shorter tail. Use an opaque
reference matching `[A-Za-z0-9_-][A-Za-z0-9_.-]{0,254}`. Resolve it only within
the selected private scope. Keep platform file permissions in secure storage.

## Resume, pause and recover

- Open with the exact same origin, account and zone. Guest grants are unsupported.
  The provider checks the account and zone before file access. Credentials are
  read from the current session and never serialized into the queue. Recreate
  the provider after a session change. Pass the trusted multipart transport
  as `{ fetch }` when using a custom transport.
- Each retry checks the server reservation and reads only missing parts.
  The SDK checks each slice against the original manifest before transmission.
  The server verifies the final digest before publishing the file. After a
  reservation expires, missing parts may include the entire file. A lost record
  acknowledgement reuses the original operation ID. Confirmation removes the
  manifest. Keep local bytes until no queued item references them and the app
  has confirmed the intended record.
- Inspect `replica.pendingLargeAssets()` for `id`, `op`, `paused`, `ref`, `hash`
  and `size`. Missing access reports `asset_unavailable`. A different digest
  reports `asset_changed`. Both leave the record and upload queued. Restore the
  original file or call `replica.relinkLargeAsset(op, previousRef, nextRef)`
  while idle. A new reference preserves the expected hashes.
- A failed upload stops the current sync before pushing that batch. To let
  independent edits proceed, pause the affected record with
  `replica.pauseRecord(id, reviewedOps)`, passing every pending operation ID for
  that record in order. This pause persists. Call `replica.resumeRecord(id)`
  and sync again after correcting the problem.
- To interrupt an active transfer, pass a signal in
  `assetQueueProvider(client, scope, files.read, { signal })`, abort it and wait
  for sync to settle before pausing. In-flight requests might already have
  committed. Retry with a fresh signal. For [background sync](background-sync.md)
  pass the task's scoped signal to the provider. A multipart transfer counts
  as one provider upload in the request budget and may involve many HTTP
  requests. Use the task timeout to bound the run.
- The SDK accepts manifests up to 128 GiB. The server's advertised multipart
  capacity and remaining storage still apply. An unsupported size leaves the
  file queued. This API does not add a download cache or an automatic cleanup
  policy for local files.

## Shared cache controls

Both download adapters implement `AssetCache` from `@tupa/sdk/asset-cache`.
Memory and disk budgets are host choices. No cleanup runs automatically.

```ts
import { sqliteAssetCache } from '@tupa/sdk/asset-cache';

// Reuse the same private OfflineSQLite driver and authenticated owner scope.
const cache = sqliteAssetCache(driver, scope);
await cache.fetch(client, asset, { signal });
cache.pin(asset, true);
const usage = cache.usage();
const page = cache.entries(25);
const result = cache.trim({ keepBytes: targetBytes, maxEntries: 10 });
```

- `usage()` counts entries including interrupted downloads. It reports
  `readyBytes`, `partialBytes`, `pinnedBytes` and `reclaimableBytes` for this
  scope. Pins are a subset of ready bytes. Only completed unpinned downloads
  count as reclaimable. Logical sizes exclude journals, metadata, unused
  database pages and queued uploads. Check filesystem free space separately.
- `entries(1..100, afterHash?)` lists metadata in ascending digest order.
  Pass the last hash to continue. Concurrent changes can affect later pages.
  Keep the inventory private. Digests and access times can identify files.
- Pinning requires a completed download. Both `remove` and `trim` preserve pins.
  Explicitly call `pin(asset, false)` before removing even a corrupt pin.
  A pin protects against SDK cleanup only. Avoid running older cleanup clients
  unaware of pins against the same database.
- `trim` can finish with `remaining` above the target and `more: false` when
  pins prevent further reduction. Only explicit `remove` clears interrupted
  downloads. Cache operations never modify originals or queued uploads.

### Portable SQLite downloads

Use `sqliteAssetCache` with the same [SQLite drivers](background-sync.md)
as the offline replica. The caller owns the connection and persistence.
The runtime must provide Web Crypto SHA-256 and secure randomness, plus a
streaming Fetch transport for downloads. Run synchronous SQLite work off
the UI thread. A scope includes the canonical origin, owner account and zone.
Do not open another user's scope or expose cached bytes after sign-out.

The portable adapter accepts files up to 32 MiB and buffers one entire file
for verification. Database and digest operations can allocate additional
copies. Choose smaller files on constrained devices. Interrupted transfers
leave an empty reservation and restart from zero. A complete verified BLOB
is published atomically. Every read verifies the whole snapshot again.
`stream` delivers up to 1 MiB per callback from that memory snapshot.
Use the Node adapter below for larger files or durable byte-range resumption.

## Verified Node download cache

`@tupa/sdk/node-asset-cache` stores downloads in a dedicated SQLite database per
owner scope. Pass a private app directory and the same owner scope used for
record sync. The directory and its parents must be trusted. Use a worker thread
for large items. SQLite and digest verification perform synchronous work.

```ts
import { nodeAssetCache } from '@tupa/sdk/node-asset-cache';

const cache = nodeAssetCache(privateDirectory, scope);
try {
  const asset = { hash: expectedDigest, size: expectedLength };
  await cache.fetch(client, asset, { signal });
  // These operations also work after reopening without a connection.
  if (asset.size <= 8 * 1024 * 1024) {
    const bytes = await cache.read(asset, 8 * 1024 * 1024);
  } else {
    await cache.stream(asset, async (chunk, offset) => sink.writeAt(offset, chunk));
  }
} finally {
  cache.close();
}
```

Provide a trusted digest and byte length from authorized cloud metadata.
`fetch` verifies the account and zone and uses the current session. Pass
`{ fetch: transport }` for a custom asset transport. A changed session or
cancellation stops publication. Repeat with a fresh session and the same scope
to resume. Every complete 1 MiB block commits atomically. The final block can be
shorter. If ranges are unavailable the SDK restarts the HTTP request from zero
and skips any durable prefix. Readers see only completed, verified downloads.

`status(asset)` reports stored progress in `received` and the last publication
state in `ready`. Use `read` for buffered access within a specified byte budget
and the 32 MiB hard ceiling. Use `stream` for larger files up to 128 GiB. Both
verify the full SHA-256 before exposing bytes and verify each block again
during delivery. Concurrent eviction can interrupt streaming. Discard any
incomplete output and retry. On `cache_corrupt`, call `remove(asset)` explicitly
and fetch again.

Nothing is automatically evicted. Call `trim({keepBytes, maxEntries})` to evict
up to 1–100 completed unpinned entries, starting with the least recently accessed.
The target and `remaining` count logical bytes of completed downloads, excluding
database overhead and partial transfers. Repeat while `more` is true. Explicit
`remove(asset)` also handles interrupted downloads. Neither operation touches
an upload queue, a source file, or the server.

Owner scopes separate local files by a digest of origin, account and zone.
Scope separation is not encryption. Restrict filesystem permissions, use
device encryption, and authorize the current user before opening the directory
or exposing any bytes. Revocation on the host cannot erase offline copies.
Guests and restricted grants cannot populate this cache. Never persist tokens
or temporary download links in the directory.

For a [local preview](../data/thumbnails.md) after authorization, use
`await nodeThumbnail(await cache.read(asset, 32 * 1024 * 1024), 320)`.
A missing or corrupt download must never be replaced with unverified bytes.
