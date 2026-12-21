# Background sync

An app can call `BackgroundSync.run` once from a system task. The SDK opens [offline replicas](offline.md) for explicitly registered zones and stops after one bounded round. It does not install a scheduler, keep a process alive or read credentials.

## Register a profile and zones

```ts
import { openDatabaseSync } from 'expo-sqlite';
import { expoSQLiteDriver } from '@tupa/sdk/sqlite-drivers';
import { BackgroundSync } from '@tupa/sdk/background-sync';

const db = openDatabaseSync('replicas.sqlite');
const driver = expoSQLiteDriver(db);
const profile = { origin, accountId };
const jobs = new BackgroundSync(driver, profile);
jobs.register({ ...profile, zoneId });
```

Use the same private database and profile as the foreground replica. Register at opt-in and when the user enables another zone. Registration is idempotent. Register new offline zones using the scope returned by `OfflineReplica.newZone`. If registration is interrupted, reconcile the user's selection against `jobs.list()` on the next foreground launch. Avoid registering every local zone automatically.

A profile is an HTTPS origin, an account ID and an optional grant ID. Local development also permits loopback HTTP. For an invitation use the exact identity from `client.guestScope`, including the grant ID, and separate guest credentials. Each profile has its own registrations, rotation position and lease. Store tokens only in the app's secure credential store. Protect the SQLite file, backups and journals.

## Hook up the system task

1. Define the task handler in the app's startup module so a cold start can load it without mounting the UI. Use the app's native scheduler or Expo task integration. Register a stable task name after opt-in. Request network availability where supported and use a time budget shorter than the system deadline.
2. On each invocation, reload the selected profile from trusted app storage, check that sync is still enabled and reopen the same database. Construct `BackgroundSync` again. Its registration list survives process restarts. Defer when the secure store is locked or the expected session is unavailable.
3. Connect the system cancellation or expiration callback to an `AbortController`. Pass its signal to `run`. Pass the separate per-zone signal supplied to the resolver through to each network request, including identity checks and refreshes.
4. Await the report, close the task's own connection in `finally` and notify the platform of completion. Handle a rejected run, such as a database lock or storage failure, with the platform's retry policy. Keep normal foreground reconnect and refresh behavior. The OS may delay or skip scheduled work.

```ts
import { TupaClient } from '@tupa/sdk';

// App hooks must select the exact session and persist any rotated credentials.
// Return a transport that applies this zone's signal to every request.
const report = await jobs.run(
  async (scope, signal) => {
    const credentials = await sessions.load(scope, signal);
    return new TupaClient(scope.origin, credentials, (url, init) =>
      fetch(url, { ...init, signal }),
    );
  },
  {
    signal: expiration.signal,
    timeoutMs: 20000,
    zoneTimeoutMs: 8000,
    maxZones: 8,
    maxRequests: 32,
  },
);
```

The snippet shows transport wiring. If credentials can refresh, use the app's shared session manager to serialize refresh and durably save changed credentials before another client reuses them. A custom `SyncProvider` must implement `assertScope` or return a bound provider with that method from `syncProvider(scope)`. Confirm identity and permissions on the host. Never forward owner credentials to an invitation host.

## Interpret the result

The example uses the default limits. Calls to pull a page, push a batch, create a zone or upload one file each count toward the per-zone request budget. A provider can make additional HTTP calls internally. Leave room for the initial pull, uploads, push and confirmation pull. Very small budgets can prevent an entire batch from ever completing.

- `report.state` is `finished`, `limited` by the zone count, `busy` when another background task holds this profile's lease, `timed_out` or `cancelled`. A finished round can include failed zones.
- Each entry of `report.results` has a zone ID and state. `synced` includes the remaining pending count, including paused records. `failed`, `removed`, `limited`, `timed_out` and `cancelled` leave unconfirmed operations available for recovery. Errors from one provider are isolated. Use foreground review to diagnose conflicts. Avoid logging raw errors or personal content.
- Each attempted zone advances the persisted rotation position. A crashed task's lease expires at the round's wall-clock deadline. The lease coordinates background jobs sharing one SQLite database. Serialize foreground sync, conflict review and session refresh separately.
- A timeout cannot interrupt synchronous SQLite or undo a remote write. The runner rejects late provider results and a retry uses the same operation IDs. A transport ignoring cancellation can still send requests. Ensure the app propagates abort signals.

## Disable and clean up

Abort and await any active task. Call `jobs.unregister(scope)` to disable one zone or `jobs.clear()` for the current profile on sign-out. Disable the system registration when no opted-in profiles remain. Neither method deletes records, unsent edits or pending attachments. Block local access after sign-out or confirmed revocation and retain protected pending work for explicit recovery.

## Driver boundaries

`expoSQLiteDriver(db)` uses synchronous Expo SQLite methods on one connection. `sqlJsDriver(db)` accepts a SQL.js database in a worker. SQL.js keeps the database in memory. Persist exported bytes atomically, reload them before starting a task and protect against stale snapshots with a single writer or a revision check. Independent in-memory copies cannot coordinate using a SQLite lease. Both drivers require the app to supply the runtime capabilities described in [offline records](offline.md).

The SDK tests exercise the driver interfaces using SQLite and verify restart, cancellation, failure isolation and lease behavior. Native scheduler delivery, device storage protection and background execution limits require app-level device testing.

## Optional Expo task binding

Define one task at module scope. Resolve the current opt-in, account and secure credentials again on a cold start. Do not close over a foreground token.

```ts
import * as tasks from 'expo-task-manager';
import * as scheduler from 'expo-background-task';
import { defineSyncTask } from '@tupa/sdk/background-sync';

export const enableSync = defineSyncTask('tupa.sync', tasks, scheduler, async () => {
  const { jobs, resolve } = await openOptedInProfile();
  return jobs.run(resolve);
});
```

Call `await enableSync(true)` after opt-in and `await enableSync(false)` on opt-out. The app supplies the native capabilities and its own `openOptedInProfile`. Reject if credentials are unavailable. A failed run reports failure to the OS. A bounded round can leave more work for the next wake or foreground launch.

## Optional fairness and failure delays

Pass the same settings on each invocation to share a short task window and avoid repeatedly polling failing zones.

```ts
const result = await jobs.run(resolve, {
  timeoutMs: 15000,
  maxZones: 5,
  fairShare: true,
  backoff: { initialMs: 30000, maxMs: 3600000 },
});
const delays = jobs.retries();
```

With `fairShare`, each selected zone receives at most its share of the remaining time, capped by `zoneTimeoutMs`. Unused time rolls forward. SQLite work and host code still need to yield promptly. Increase the time budget or lower `maxZones` when a single operation regularly needs more time.

With `backoff`, failures and per-zone timeouts delay the next eligible attempt by `initialMs`, then double that delay up to `maxMs`. The scheduler skips delayed zones before applying `maxZones`. A finished round may have no eligible work. No background timer wakes the app. A successful sync or reaching the request limit clears prior failures. Cancellation leaves prior delays in place. A clock earlier than the saved failure time permits another attempt. Omitting both options preserves the original rotation and ignores any saved delays.

`jobs.retries()` returns per-registration zone IDs, failure counts, and last failure and next eligible times in Unix milliseconds for this profile. After fixing the cause, call `jobs.retryNow(scope)` to clear a delay without starting a task. Unregistering also clears the delay. Neither operation discards pending edits. No exception text or session details are stored in retry metadata.

## Device status and login review

Use the same private SQLite driver instance for the background job and the
selected foreground replicas. A local status check needs no session or network.

```ts
const status = jobs.deviceStatus([{ zoneId, replica }]);
const review = await jobs.reviewLogins(client);
// After displaying the inventory and obtaining explicit confirmation:
await jobs.revokeOtherLogin(client, review, selectedSessionId, { confirm: true });
```

- `deviceId` is a random UUIDv7 persisted for this installation database,
  origin, account and optional invitation. It survives reopens. It is separate
  from per-zone HLC writer IDs. A database copy also copies this identifier.
  Never use it to authenticate hardware or group remote devices.
- `deviceStatus` reports only the selected zone IDs, registration, retry time,
  local queue counters, last sync and failure times and suggested recovery
  action from [diagnostics](offline.md). Activity refers to the passed handle.
  Mismatched storage, duplicate selections and locked replicas fail closed.
  Never send local status or the device ID to the server.
- `reviewLogins` requires an owner session. Each row represents a distinct
  server login ID. The device label and same-label count are display hints.
  `observedHere` means this login was current during an authenticated review
  using this installation database. A false value says nothing about its
  physical location. Only opaque IDs are persisted for this association.
  A fresh review drops associations absent from the current inventory.
- Revoke only a selected **other** login using the original immutable review
  on the same job object. The SDK checks identity again before sending the
  existing session revocation request. A changed login or rotated credentials
  can require a new review. Refresh after any uncertain result. This call
  never clears a replica, cancels another login with the same name or erases
  offline files. Use the app's authenticated sign-out and local access controls
  separately. Keep identifiers, inventories and local diagnostics private.
