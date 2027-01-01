# Offline records

Use `@tupa/sdk/offline` for a local SQLite view of a single zone. The app can open the database, read records and queue edits without reaching the host. A `SyncProvider` exchanges records with the user's cloud through the existing v1 sync protocol. The cloud decides the final value of each field.

## Open a replica

This example uses Node's built-in SQLite driver. The app supplies an authenticated `TupaClient` and the origin, account ID and zone ID saved after an earlier sign-in. Keep credentials in the platform's secure store.

```ts
import { DatabaseSync } from 'node:sqlite';
import type { TupaClient } from '@tupa/sdk';
import { OfflineReplica, sqliteDriver, type ReplicaScope } from '@tupa/sdk/offline';

function openZone(client: TupaClient, scope: ReplicaScope, path: string) {
  const db = new DatabaseSync(path);
  const replica = new OfflineReplica(sqliteDriver(db), scope, client.syncProvider(scope));

  return {
    replica,
    async close() {
      try {
        await replica.stop();
      } finally {
        db.close();
      }
    },
  };
}
```

Use a durable, private file path. Open one replica per active scope. Supply the canonical host origin without a path, the stable account ID returned by `client.account()` and a zone UUID. The provider verifies the account on first network access and pins requests to that session and zone. After a sign-out or account change, stop using the previous replica. Reopen it with a new provider only after signing back in as the same account.

Scope keys isolate host, account, zone and optional grant in SQLite. They do not authenticate access to a local file. The app must gate access to the cache and protect it at rest. Revoking a grant on the host cannot erase data already downloaded. The built-in provider supports account sessions and separately scoped guest invitations. A custom provider must bind its authority to exactly one scope, enforce permissions on the server and reject scope mismatches in `assertScope`. Never put tokens into the scope or use an account replica to serve a restricted app or AI.

## Start a new zone offline

With a previously signed-in owner's account and origin, the SDK can allocate a fresh UUIDv7 and commit the first record with its pending zone before contacting the server.

```ts
const driver = sqliteDriver(db);
const account = { origin, accountId };
const { scope, replica, record } = OfflineReplica.newZone(driver, account, client, 'Trip', {
  type: 'tupa.trip',
  payload: { title: 'Kyoto' },
});
replica.create('tupa.task', { title: 'Pack' });
await replica.sync();
```

Pass a short, nonsensitive zone label of up to 83 UTF-16 code units. The SDK appends a random suffix to prevent same-title collisions. Display the original record title. To rediscover local data after restart, call `OfflineReplica.localZones(driver, account)` and reopen each returned zone ID with the same owner profile. This query requires SQLite JSON functions. It lists owner replicas with documents, including unconfirmed ones. A `pendingName` means zone creation still awaits a receipt. Separately check `replica.status().pending` for pending records.

During sync, the bound provider calls `PUT /v1/zones/{id}` with a JSON name before reading the feed. Creation returns 201. A retry with the same ID, owner and name returns 200. A conflicting ID or name returns 409. `client.createZone(name, id)` issues the same idempotent request. If an older server or proxy rejects PUT, upgrade it before retrying. Never fall back to creating a new ID after an ambiguous result. The zone and its documents are separate cloud transactions. A failed sync can leave an empty zone until replay. Only offer sharing once the trip header is confirmed.

## Open an invited zone

Use the guest client returned by `TupaClient.accept` after independent approval. Never forward a home account token to the inviting host.

```ts
const shared = await remote.shared();
const scope = remote.guestScope(shared.id, zoneId);
const guest = new OfflineReplica(sqliteDriver(db), scope, remote);
await guest.sync();
```

Use only a zone returned by `shared.items`. Persist its role, deadline and scope with the correct local profile so reopening works offline. The host's contact ID identifies the invitation and acts as the local writer ID. Reopening a different invitation cannot recover the first invitation's queue. The SDK checks the contact and zone on first sync and checks the current edit role before each push. The server enforces access on each request. Guest replicas cannot upload files.

Disable editing for view-only grants and hide expired content. On confirmed loss of access, stop polling and block local display. Keep unsent edits protected for explicit recovery. The SDK retains the local database. An offline device cannot detect early revocation. A new invitation is a separate identity and must not receive another invitation's unsent edits automatically.

## Edit and reconnect

```ts
const trip = replica.create('tupa.trip', { title: 'Weekend' });
replica.update(trip.id, { title: 'Weekend in Kyoto', packing: true });
replica.update(trip.id, {}, ['packing']);
const trips = replica.list({ type: 'tupa.trip', limit: 30 });
const { pending, cursor } = replica.status();
```

- `get(id)` includes tombstones and returns `undefined` for an unknown ID. `list({type, after, limit})` skips tombstones and returns records in ascending ID order. Pass the last ID as `after` for the next page. The default page size is 50.
- `create(type, payload, source?)`, `update(id, patch, unset?)`, `delete(id)` and `restore(id)` return the local view immediately. Editing a deleted record does not restore it. Each edit stores the view, an operation UUID and the device's hybrid logical clock in one SQLite transaction. An invalid edit or failed commit leaves the earlier view and queue intact.
- Call `await replica.sync()` on reconnect or an explicit refresh. Concurrent calls share a single run. Edits made during a run are queued for the next one. Read the local view again after sync to show remote changes.
- For automatic foreground sync, call `replica.start({ intervalMs: 30000, onError })` with a non-throwing callback that marks the UI offline or reports an actionable error. This schedules an immediate attempt, wakes on local writes and retries at the chosen interval. Call `await replica.stop()` before closing the database. It stops scheduling and waits for any active sync, which can reject. The app owns network timeouts and lifecycle events.

## Attach files offline

```ts
const file = await replica.createWithAsset('tupa.file', { title: 'Dinner receipt' }, bytes);
const hash = file.payload.assetId;
if (typeof hash === 'string') {
  const localBytes = replica.pendingAsset(hash);
}
```

Pass an ArrayBuffer up to the v1 limit of 32 MiB. Await the result before showing a durable save. The SDK copies the bytes, calculates SHA-256 locally and commits the file, operation and record together. No connection is needed. The host and account checks run when syncing. A custom provider must implement idempotent `upload(hash, bytes)` and reject an unverified receipt. The SQLite driver must bind BLOBs and return them as Uint8Array. Protect the database and its journal like the source files.

Sync verifies and uploads each active attachment before sending its record. A lost response can cause a whole-file retry. Matching files share one upload per batch. A pause keeps the bytes local. A failed record write can leave an unreferenced upload on the host. Acknowledgement or explicit conflict resolution removes the associated pending copy in the same transaction as the operation. `pendingAsset(hash)` only reads pending copies in this scope. Save a separate local copy if the file should stay available offline after sync.

## Recovery and conflicts

Sync first pulls ordered pages and checks the zone. Each transaction saves the confirmed snapshots, overlays every pending local edit and advances the cursor and clock together. The cursor can have gaps. A malformed page rolls back as a unit.

The replica sends the queued operations in order, up to ten per request. After a partial response or crash, it retries the original operation IDs and clocks. A replayed receipt may predate another device's update. The replica pulls the feed again and only removes confirmed operations when the confirmed snapshots cover their field clocks. The server chooses the latest clock for each top-level field and the deletion flag separately. A newer remote value may therefore replace a local edit after confirmation. Unsent edits remain visible over the new snapshot.

An error leaves unconfirmed work queued. The app can inspect `status()` and, for recovery, `pending()`. Pending mutations contain personal data. Avoid logging them or raw error details. A permanent rejection can block later operations. Surface the error, preserve the database and address the cause before retrying. For records created with a bare asset ID through `create`, supply the corresponding file to the same zone before sync. Only `createWithAsset` queues the bytes.

### Locate an error in a batch

When a sync write fails, check `error instanceof CloudError` and `error.failedOperation`. When available it contains `{ index, id, op }` mapped from the submitted batch. Match the operation ID against `pending()` before presenting the affected record for review. Index zero means the first operation in that batch, not necessarily the start of the local queue. Do not automatically discard, pause or resubmit a rewritten edit. A stale response or a different session may no longer match.

An earlier operation can already be committed remotely. Retrying original IDs is safe. A network error, authorization failure or older server can omit this hint. Never guess which record caused an unknown error.

### Unblock other edits

After a failed sync, show the affected record and all its pending edits. Once the user has reviewed them, call `pauseRecord(id, reviewedOperationIds)` with those operation IDs in queue order. This persists a hold on that record, including later edits. A changed queue requires a fresh review. No payload or operation ID is rewritten. Paused edits remain visible locally, and both `status().pending` and `pending()` still include them. Use `paused()` to distinguish held records. A successful sync can therefore leave paused work.

Retry sync for other records. A dependent record may also need to wait for its parent. After addressing the cause, call `resumeRecord(id)` and sync. For a revision conflict, compare `confirmed(id)` and `get(id)`. Only an explicit `acceptConfirmed(id, reviewedRevision, reviewedOperationIds)` discards the reviewed local edits and releases the hold. Pause, resume and conflict resolution require an idle replica. When polling, await `stop()` before changing the queue.

### Keep a reviewed correction

When a purchase, selected visit or highlight conflicts, stop polling and show the local view, the confirmed revision and every pending edit for this record. Capture the revision and ordered operation IDs when presenting the review. Never refresh these identifiers silently when the user submits the form.

```ts
const confirmed = replica.confirmed(id);
const reviewed = replica
  .pending()
  .filter((change) => change.id === id)
  .map((change) => change.op);
// Only after the user reviews both versions and chooses the corrected split.
if (confirmed) {
  replica.replaceReviewed(id, confirmed.updatedAt, reviewed, { purchase: corrected });
  await replica.sync();
}
```

The replacement releases a pause and replaces the reviewed edits in one SQLite transaction. It receives a new operation ID and requires the displayed server revision. A failed validation, changed queue or changed confirmed revision preserves the original edits. A concurrent server edit can still reject the replacement. Present the new conflict again. Deleted targets and immutable transfers are ineligible. A purchase with a recorded repayment remains locked by the server.

## Other SQLite runtimes

Implement `OfflineSQLite` with synchronous `exec(sql)`, `run(sql, ...params)` and `all(sql, ...params)` on one connection. Support multi-statement schema initialization, positional bindings, transactions and rows keyed by column name. Propagate failures. The runtime also needs Web Crypto random bytes, URL parsing and UTF-8 encoding. No provider SDK or Node import is required by the replica.

Node SQLite is covered by `pnpm test packages/shared/sdk/src/offline.test.ts`. Use the [SQLite drivers and background task integration](background-sync.md) for Expo or SQL.js. Native scheduler delivery, device persistence and UI performance still require device testing. Run synchronous database work off the UI thread for large workloads.

## Recover a long-offline replica

Stop polling and coordinate with background workers before review. Use
`catchUp(maxPages)` to fetch a bounded prefix of the remaining cloud feed.
The default is 8 pages and the allowed range is 1–1,000. Each page holds up to
30 events and commits its cursor and local overlays atomically. It sends no
edits or files and never creates zones. A pending new zone requires normal sync
first. Resume from the durable cursor after interruption.

```ts
const page = await replica.catchUp(4);
if (page.more) {
  // Schedule another catch-up before reviewing conflicts.
}
const health = replica.diagnostics();
const queue = replica.recoveryPage({ limit: 25 });
```

Diagnostics expose counts of pending operations, records, files and paused
records, cursor, active state, approximate oldest pending age from the local
clock, and last full sync and failure timestamps in milliseconds. The action
hint survives restart. `sign_in`, `check_access`, `check_storage`, `check_file`,
`check_clock`, `check_provider`, `review_record` and `retry` are fixed categories.
A successful sync clears the hint, including when some records remain paused.
A successful catch-up alone leaves it intact. Do not automatically transmit
diagnostics. They omit credentials, identifiers, payloads and raw exceptions.

The local recovery page is private. It groups pending edits by record ID, with
hold state and a failure flag only for a matching operation from the last
failure. Use `after: queue.next` when present. Page sizes range from 1 to 100.
Display records only after authorizing the current user for this scope.

```ts
const review = replica.reviewPending(id);
// Present review.local and review.confirmed and each superseded field.
// If the user explicitly chooses to keep their local title:
replica.reassert(review, ['title']);
```

Review identifies ordinary fields whose cloud clocks already outrank the
latest pending edits. It also flags superseded deletion changes and potential
revision conflicts. These are observations at the current local cursor.
`reassert` appends a fresh ordinary edit only for the chosen superseded fields,
including explicit removals. It preserves previous operations and any hold.
The full displayed snapshots, operation IDs and hold must still match, even
when the confirmed revision timestamp stayed unchanged. Fetch a new review
on `review_changed`. The next sync still uses normal field-clock merging. A
concurrent unseen edit may win. Deleted records, asset references, financial
records and selected facts require their dedicated review flows. Never use
this method to automatically override a remote change.

## Drain a backlog and correct rejected creations

Use `await replica.syncBatches(2)` to submit up to two batches. The allowed
range is 1–100, default 1. Each contains up to ten edits subject to request
size. Repeat while `more` is true. This flag excludes paused records, while
`pending` includes them. The budget limits record pushes. Catch-up reads and
attachment requests can add work. Use a bounded background task for a time
limit. A partial run leaves the full-sync success timestamp unchanged.

For a rejected creation with no confirmed record, review the exact failed
operation. Use the same private SQLite file after restarting. The additional
workflow below supports purchases, repayments, repayment reversals, visits and
highlights with one queued operation. It requires an explicit server rejection
such as overpayment, an invalid reversal or an unknown reference. It is
unavailable for confirmed transfers, authorization failures, ambiguous network
errors and unrecognized or missing operation hints. A new push invalidates the
previous rejection before transmission.

```ts
const plan = replica.previewCorrection(id, replacementPayload);
// Show the original, proposed payload, reason and all dependencies.
// After an explicit choice to correct this particular creation:
replica.correctRejected(plan, { confirm: true, op: plan.op });
```

Supply the entire replacement payload. Use a freshly caught-up owner snapshot
and stop polling during review. Review requires confirmed participants or
linked targets, or the relevant purchase and its transfers. Pending changes
to those dependencies must settle first. A proposal releasing a selected
visit or highlight additionally requires `releaseSelection: true` after
separate confirmation. The plan is valid only on the replica that issued it.
A changed queue, dependency, hold or proposal requires fresh review.

The transaction preserves the original record ID, source and pause, archives
the rejected operation locally and enqueues a fresh operation. Use
`correctedEdits(id)` for that private history. These entries contain sensitive
payloads. Protect the database and never include the entries in diagnostics.
A transaction failure leaves the previous edit intact. Unpause separately
when ready. The server still validates the corrected write. This workflow
does not change or reverse any confirmed transfer.

## Review a pending record

Durable Web stores expose `pendingRecords(zoneId, after?)`. Follow `next` to see subsequent pages. Pass the reviewed ID and ordered operation IDs to `recover(zoneId, { id, operations, action })`. Swift and Kotlin offer `pendingRecords` and `recover` on the record store. Review again after any change. The Rust decision rejects an obsolete review, an in-flight reconciliation or a non-writable record. A closed Web handle, a held zone or a viewer cannot export a pending change.

The three stores report `supersededFields` (the number of distinct pending payload keys with a newer confirmed winner) and `deletionSuperseded` (a newer winner for a local deletion or restoration). A pending unset counts as a field. A later local edit to the same key replaces the earlier comparison. Unrelated remote edits do not count. The summary omits payloads and field names. A stale native instance stops listing reviews when another instance advances its SQLite generation. Reopen to read the current queue.

The three stores include `revisionConflict` in the review. If the confirmed revision matches the starting revision or a queued edit on that record, a lost receipt can explain the pending operations. Rust suppresses the conflict warning in those cases. This hint never clears the queue. Sync still verifies the server response and the affected fields.

- `pause` holds that record across restarts. Other records can continue, including records in the same trip. The zone remains blocked while edits are paused.
- `retry` removes the pause without changing operation IDs or source references. Web runs sync. Native stores schedule sync when polling or the caller can run it explicitly.
- `export` returns private JSON with version 1 and the reviewed local operations in order. Web returns text and native stores return UTF-8 bytes. Keep the result out of logs, clipboard diagnostics and automatic sharing. It can contain private edits. It omits the confirmed record, other records and file bytes. It is neither a restore package nor permission to replay writes.

## How the three app clients handle interruptions

The Web app uses the SDK's SQLite replica. Apple and Android use a [shared SQLite schema](../build/rust-core.md#native-cutover-and-rollback) with separate attachment files under the app's account directory. The following behavior is covered in the Web records tests and both native RecordStore suites.

| Event                                              | Required behavior                                                                                                                                                                        |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A shared zone confirms loss of read access         | Hide the zone. Keep pending operations and their source files through a restart. Web locks the replica. Native clients mark the zone held and clear the cached base in one transaction.  |
| Fresh membership for the same zone                 | Reopen under the same account. Native clients rebuild their base from the server. A viewer may pull but must never push pending edits or upload bytes.                                   |
| The server requests attachment bytes again         | Retry from the local source. Keep the operation queued when the bytes are missing or corrupt.                                                                                            |
| The server advertises a cursor below the local one | Pause that zone and retain both the local base and pending edits. Check the server restore and compare histories on isolated copies before reopening writes. Other zones can still sync. |

The Web SDK exposes an opaque `sessionKey` symbol for in-memory caches. It stays stable during a token refresh and changes on a new login. Do not persist it. Bind previews and queued work to that identity, check it after decoding a file and discard stale responses. Home also releases object URLs when leaving the data page.

File and thumbnail requests belong to the access that opened them. After confirmed removal, discard late responses even if the same account rejoins the zone before the transfer finishes. Check again after local reads and before publishing downloaded bytes. Keep pending upload sources separate from disposable caches. Apps reading only another app's headers discover removals at the next complete header refresh, which can be up to five minutes apart while online.

When a restored native profile contains both the active and held files for one zone, the clients leave both files untouched and keep that zone hidden even after a fresh invitation. Other zones can still sync. The sync state stays blocked. Stop the app and compare both queues on private copies before recovering either one. Preserve both sets of operation IDs, edits and attachment sources. Reopen only after resolving the conflict. The [migration rehearsal](../build/rust-core.md) rejects ambiguous copies.

A missing listing alone does not prove a rollback. Account clients save a random change marker with their committed cursor. If a restored server reuses that cursor, the directory can flag a different marker even while idle. When the server has moved further ahead, it checks the old position before serving a page and checks it again before a batch write. Stop on a mismatch, preserve local work and compare copies before choosing a history. A marker identifies one event in an append-only history. It cannot detect arbitrary edits to earlier rows. Pre-upgrade events and older servers have no markers. A client that has saved a marker stops if a subsequent page omits it.

The local lock protects access through the app and provides no file encryption. An offline device learns about a changed grant only on contact. An in-flight request may already have reached the server.

The [shared decision](../build/p0-handoff.md#one-client-sync-core) requires a current role before sending pending edits in a known shared zone. If a server omits the role map, an open copy can still pull. A locked copy stays locked.

Settings can show pending work, the last complete sync and a reason for a blocked sync. The timestamp survives restart per server, account and app when SQLite is writable. It describes the active zones on this device. A held queue remains private. A failed sync leaves the previous timestamp intact. Keep the account's local data intact while diagnosing any blockage. See [replica access](replica-revocation.md) for the lower-level SDK steps.
