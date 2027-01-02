# P0 engineering handoff

Start from the latest `origin/main`. Read [the roadmap](priorities.md) and [the sync behavior](../sync/offline.md#how-the-three-app-clients-handle-interruptions). Check the latest main report with `pnpm main-status` and compare its commit with the change under test. Keep [design discussions](ui-handoff.md) separate. Finish the reliability work in Home and Trip before expanding the app list.

## Already in the first change

Authorship correction for [cafc49c7](https://github.com/Zhangdroid/tupa/commit/cafc49c7ecaa4c3d12cc17468d6a0feff2a82f1a) — Codex wrote the change. The original commit inherited the local Git identity in error.

- Web, Apple and Android preserve queued work across confirmed membership loss, block uploads for viewers, retry missing attachment bytes and pause on an explicitly older remote cursor. Settings expose pending work, the last successful sync of the current session and reasons for some blocked states.
- Home on Web and iOS separates a personal download from an installation backup. The administrator can see backup and restore drill results, run a bounded storage check and copy a redacted report. See [what the checks prove](../operate/server-status.md).
- The operator can publish private job receipts with `TUPA_RECOVERY_STATUS`. The repository provides tools for encrypted snapshots, verification, test restores and recovery to a fresh destination. No user installation, timer or backup destination was configured by this change.

## Server management and recovery

P0 includes [local and R2 backups](../operate/recovery.md#back-up-to-local-storage-and-cloudflare-r2). Use the [admin SDK](../operate/server-status.md#manage-backup-targets) for Home. The operator defines repositories and controls when writers stop. Keep restore and secret management off the web. Test a missing destination, a stale report, a failed rehearsal and a conflicting edit. Exercise both copies on a disposable host before enabling a production timer. The local tests use real restic and can use a loopback S3 service. A live Cloudflare round trip and the UI remain separate work.

### What Home can use now

- [Backup jobs](../operate/server-status.md#manage-backup-targets) return independent results for each destination. Show whether polling is alive, the next due time, each last successful verification and the last rehearsal. Treat a queued command as pending. A failed drill can coexist with a verified backup. A successful local copy cannot establish remote health.
- [Model checks](../operate/server-status.md#check-one-model-on-request) preview the selected endpoint before an explicit test. Do not trigger a model call on page load. Keep installation status and repair reports out of the offline inventory cache.
- [Inventory queries](../data/inventory.md#api) support matching file content within the owner's selection. Use the returned cursor intact, including the byte count. Keep both zone ID and record ID. Two references in one zone may already share storage. Neither a match nor the sum of the displayed sizes establishes how much space a deletion would free.
- [Home's read policy](rust-core.md#client-presentation-logic) distinguishes a temporary outage from a refusal or a changed login. Exercise both a slow response after sign-out and a profile change in another tab. The local inventory cache is disposable. The pending edit queue and its source files are separate.

## One client sync core

The [personal app catalog](rust-core.md#personal-apps) now drives type selection in eight Web apps and Apple Note. Extend it when changing which records an app keeps. Cover a narrower selection with pending edits and a wider selection after a restart. Shared Rust checks the feed and Gregorian calendar rules. Server grants are unchanged. See [native cutover and rollback](rust-core.md#native-cutover-and-rollback) before downgrading.

All three record stores now use a shared decision. [The Rust rules](../../packages/shared/sync-core/src/sync/mod.rs) choose whether to skip, hold, pull, reconcile or lock a zone. Follow the [shared core build guide and inventory](rust-core.md) to regenerate WebAssembly, native libraries, adapters and test vectors. The Web suite runs `--check` against committed output. The same [cases](../../packages/shared/sync-core/cases.json) run offline. A missing role map no longer renews cached edit authority or unlocks a held queue. A missing header with a known cursor is insufficient evidence of revocation.

[Shared SQL](../../packages/shared/sync-core/history.sql) persists the last complete sync in milliseconds. Web binds the origin, account and app in the key. Native apps open a database inside the existing origin and account directory and bind the account and app. Android injects its SQLite driver so Kotlin records remain usable on the JVM. A failed metadata write leaves records usable. The last-sync timestamp is independent of the records database.

| Client  | Current implementation                                                                                                    | Persistence                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Web     | [replicaStore](../../packages/web/core/records/replica.ts) and [OfflineReplica](../../packages/shared/sdk/src/offline.ts) | SQLite                                  |
| iOS     | [RecordStore.swift](../../packages/apple/core/Sources/TupaRecords/RecordStore.swift)                                      | SQLite records and separate attachments |
| Android | [RecordStore.kt](../../packages/android/core/src/main/kotlin/one/tupa/records/RecordStore.kt)                             | SQLite records and separate attachments |

Use one source of executable rules. Preserve the existing public app interfaces. Platform adapters supply storage transactions, file access, authenticated transport, lifecycle events and scheduling. The server remains authoritative for grants and accepted changes. A client must still be able to decide what to queue, hold and retry while offline.

### Next extraction

Keep schema migrations, transactional writes, retry policy, field clocks, validation and app calculations in shared code. Keep platform drivers limited to opening SQLite, reading files, making authenticated requests, securing credentials and scheduling work. A second app should reuse this core without importing another app's UI. Host authorization and final conflict resolution stay on the server.

Rust is the first P0. Native and Web stores now keep upload sources until the feed confirms the edits. A regression test on each platform interrupts the record POST after a successful upload, revokes access, reopens the store and restores first viewer then editor access. The native tests also remove the remote bytes to prove the device can resend them. The native clients share the migration, statement bindings and Rust storage policy. Keep Web outbox and grant isolation intact when changing the common policy.

## Next session — reproduce interruption and recovery first

Use disposable accounts and synthetic files. Begin with a single shared Trip zone, a second unaffected trip and a small attachment. Keep a trace of operation IDs and counts in the test fixture. Never include real content, tokens or storage paths in a report.

1. Run the same scenario on Web, iOS and Android against one server. Edit offline, attach a file, terminate the app, revoke access elsewhere, reconnect and relaunch. Reinvite as viewer and then editor. Verify no revoked data appears, no viewer upload occurs, the same edit arrives exactly once after permission returns and the second trip continues syncing.
2. Repeat with a lost upload response, a lost write receipt, disk exhaustion during a local save or revocation, token expiry, sign-out and a switch of account or origin. Check that local state cannot be opened by another identity. Confirm a corrupt attachment blocks only its own zone and a valid replacement resumes work. Keep failed drafts recoverable.
3. Exercise simultaneous edits to the same and different fields and delete versus edit. Compare field clocks and tombstones after all clients reconnect. Verify convergence after a second restart.
4. Restore a disposable server with an older cursor, then with a matching cursor and different history. Account clients detect the second case once they have saved a marked event. Test older databases and servers without marks separately. Preserve unsent edits, compare histories on copies and require an explicit decision before discarding anything.
5. Turn each failing case into a regression test. Start in `packages/web/core/records/records.test.ts` and the native `RecordStoreTests.swift` and `RecordStoreTest.kt` suites. Existing native cases include `recoversAfterAccessLoss`, `retriesMissingAttachment` and `pausesAfterServerRollback`.

## Remaining P0 deliverables

- [ ] **Recovery for individual edits.** [Record store APIs](../sync/offline.md#review-a-pending-record) support review, pause, retry and private export. Connect the controls in the UI, show record-specific reasons and verify behavior with multiple blocked zones on devices.
- [ ] **Native storage verification.** Apple and Android now migrate the shared record store to SQLite. Run the [copy and rollback checks](rust-core.md#native-cutover-and-rollback) on stopped device copies. Measure cold start, disk use, memory and edit latency on hardware. Interrupt the import and revocation, fill the volume and verify a rollback after new edits. Measure the indexed Trip directory and the first on-demand detail read separately.
- [ ] **Complete platform verification.** Run the full Android build with the SDK, exercise native settings on devices and compare all three clients. Inspect verified, stale, missing, running and failed reports, large type, dark mode and long translations. Check the final header on phone, tablet and desktop. Check that non-admin accounts cannot read reports.
- [ ] **Operator setup.** Follow [recovery](../operate/recovery.md#show-backup-and-drill-results-in-home) and [upgrade rehearsal](../operate/upgrade-rehearsal.md). Choose independent storage, keep secrets separately, schedule daily backups and weekly drills, and test an unavailable target and a failed job. Confirm the timestamp of the last good job survives failure. Keep credentials out of Home. Do not enable live jobs or interrupt real writers without the operator's chosen host and maintenance window.
- [ ] **Migration rehearsal.** Restore to an isolated new destination. Compare records, history, files, grants, outstanding jobs and sign-in with the source. Test reconnect, rollback and recovery of edits made after the snapshot. Exercise Node, NAS/container, S3-compatible objects and D1/R2. Workers cannot read local receipts. Design authenticated remote receipt delivery with installation isolation and freshness checks.
- [ ] **Diagnostics.** The [local repair tool](../operate/recovery.md#recover-missing-files-without-rolling-back-records) builds an isolated candidate. Follow the [object storage recovery procedure](../operate/recovery.md#when-an-object-is-missing-from-s3-or-r2) for remote files. Connect the [opt-in model check](../operate/server-status.md#check-one-model-on-request) to a private administrator review. Keep idle services unknown and endpoints out of copied reports. Rehearse against live independent storage before relying on it.

## Verification evidence and limits

The shared decision and success timestamp were exercised with the Web records suite, Swift record store tests and Gradle `:tupa-core:test`. Android core tests inject a test driver. The Android SQLite adapter compiled against API 37.1, but a local full Gradle app build could not install the required SDK platform without license acceptance. Verify the adapter in an installed app. No record file was migrated.

The first implementation was exercised with Web unit tests, Node and Workers conformance, disposable restic save, drill, restore and failure cases, a Home Web flow, Swift tests and an iOS simulator build. The Android evidence covers the Kotlin records module on the JVM only. Device tests, a live host migration and deployment remain open. Check the current main report for the integrated revision before assuming CI passed.

Run `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test` and `pnpm verify` from the repository root. For a focused pass run these commands with the relevant platform tools available.

```sh
pnpm test packages/web/core/records
packages/shared/sync-core/native.sh apple
swift test --package-path packages/apple/core --filter RecordStoreTests
swift test --package-path apps/home/shared
pnpm test:contract
node --test scripts/ops/vault.test.mjs scripts/ops/recovery.test.mjs scripts/ops/rehearse.test.mjs
```

Use the [Android guide](android.md) and the [browser flow guide](../testing/flows.md) for platform setup. Record actual results and blockers here as work progresses. P1 covers intake, speech recognition and synthesis, model routing, utilities, memory and end-to-end Trip polish. P2 covers new apps. The [roadmap](priorities.md) keeps the full list.
