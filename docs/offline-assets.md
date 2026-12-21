# Offline file uploads across restarts

Use this SDK queue when an owner wants to attach an immutable file to a new
[offline record](offline.md). It reuses the [multipart protocol](cloud-assets.md).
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
- The SDK accepts manifests up to 4 GiB. The server's advertised multipart
  capacity and remaining storage still apply. An unsupported size leaves the
  file queued. This API does not add a download cache or an automatic cleanup
  policy for local files.
