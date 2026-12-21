# Lock one offline replica after access loss

Use the same local SQLite driver and exact `{ origin, accountId, zoneId, grantId? }` as the [offline replica](offline.md). For a guest use the invitation identity from `client.guestScope`. Keep a private list of scope keys to revisit on restart. Never put credentials into a scope.

On confirmed sign-out, expired membership or loss of read access, hide the affected screen immediately. Stop foreground polling, cancel outstanding requests, then call the SDK for each affected scope. A timeout, a denied edit or a single expired access token does not establish loss of read access.

```ts
import { revokeReplica, replicaAccess, restoreReplicaAccess } from '@tupa/sdk/revocation';

await revokeReplica(db, scope, async (locked) => {
  await removeCachedDownloads(locked);
  await clearPrivateAppState(locked);
  await deliverPendingCancellations(locked);
});
```

The three functions are app hooks. Supply an idempotent callback for the exact scope. An app without external state can pass `async () => {}`. Remove any already rendered data, close file handles and clear app-managed views, search indexes and downloaded copies. Keep pending attachment sources safe. Clear a separate projection with its own `ProjectionCache.clear()` only when that exact grant has lost access. A revoked app grant alone does not revoke the account's replica.

The first SQLite write blocks the scope. The SDK then unregisters its background sync and queues cancellation for reminder slots in the same database. Deliver the outstanding [reminder commands](../data/reminders.md) through the platform and acknowledge successful cancellations. An already submitted network write may still commit. Existing replica handles cannot read pending work or apply late responses, even after renewed access.

Serialize cleanup for each scope. On any error keep the app view hidden and retry the entire call. A failed first database write can leave the previous state intact. If the process stops during cleanup, `replicaAccess(db, scope)` returns `cleanup` and the gate stays closed. Successful cleanup changes the state to `locked`. All other scopes retain their registrations and data. Unsent operations, clocks and pending attachments remain protected in place. The gate does not encrypt the file, secure direct database access or erase copies on other devices. A device without connectivity cannot learn about early server revocation.

A [portable download cache](offline-assets.md) in this same SQLite database shares the lock. Revoking the account replica removes its downloaded copies, including pins and partial reservations, without deleting the original files or pending uploads. A guest lock cannot clear the account cache. A stream stops before handing out another block. Already delivered bytes are outside the SDK's control. Older clients unaware of this lock must not reopen the local database. The separate Node cache and platform downloads still require the host cleanup callback.

## Reopen explicitly

After the same user signs in again, ask for confirmation before reopening the old local view.

```ts
await restoreReplicaAccess(db, scope, client, { confirm: true });
const local = new OfflineReplica(db, scope, client);
```

The SDK uses a fresh bound provider to check the current account or exact guest invitation and pull one page from the zone. It discards that page. A failed check, an unfinished cleanup or a newer revocation keeps the previous lock. A never-created zone cannot pass the online check until its owner has provisioned the same zone ID. Never transfer pending edits to a different user or invitation. Preserve the protected database for recovery.

A successful check returns the gate to `active`. Review pending edits, current permissions and the guest role before enabling writes. Reopening does not send edits, restart polling or register background work. Renew reminder dispatch separately. The gate is local. Continue to enforce identity checks on startup and server authorization on every request.
