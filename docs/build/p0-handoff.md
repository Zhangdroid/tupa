# P0 engineering handoff

Start from the latest `origin/main`. Read [the roadmap](priorities.md) and [the sync behavior](../sync/offline.md#how-the-three-app-clients-handle-interruptions). Check the latest main report with `pnpm main-status` and compare its commit with the change under test. Keep [design discussions](ui-handoff.md) separate. Finish the reliability work in Home and Trip before expanding the app list.

## Already in the first change

Authorship correction for [cafc49c7](https://github.com/Zhangdroid/tupa/commit/cafc49c7ecaa4c3d12cc17468d6a0feff2a82f1a) — Codex wrote the change. The original commit inherited the local Git identity in error.

- Web, Apple and Android preserve queued work across confirmed membership loss, block uploads for viewers, retry missing attachment bytes and pause on an explicitly older remote cursor. Settings expose pending work, the last successful sync of the current session and reasons for some blocked states.
- Home on Web and iOS separates a personal download from an installation backup. The administrator can see backup and restore drill results, run a bounded storage check and copy a redacted report. See [what the checks prove](../operate/server-status.md).
- The operator can publish private job receipts with `TUPA_RECOVERY_STATUS`. The repository provides tools for encrypted snapshots, verification, test restores and recovery to a fresh destination. No user installation, timer or backup destination was configured by this change.

## One client sync core

The server and HTTP contract are shared. Each platform still makes its own local sync decisions.

| Client  | Current implementation                                                                                                | Persistence                                |
| ------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Web     | [replicaStore](../../packages/app-web/src/records/replica.ts) and [OfflineReplica](../../packages/sdk/src/offline.ts) | SQLite                                     |
| iOS     | [RecordStore.swift](../../packages/app-apple/Sources/TupaRecords/RecordStore.swift)                                   | Atomic zone files and separate attachments |
| Android | [RecordStore.kt](../../packages/app-android/core/src/main/kotlin/one/tupa/records/RecordStore.kt)                     | Atomic zone files and separate attachments |

Use one source of executable rules. Preserve the existing public app interfaces. Platform adapters supply storage transactions, file access, authenticated transport, lifecycle events and scheduling. The server remains authoritative for grants and accepted changes. A client must still be able to decide what to queue, hold and retry while offline.

1. Capture the interruption scenarios below as common input and expected action sequences. Include a revoked zone, a viewer with pending bytes, a lower cursor and a missing listing. Check the existing clients against the same cases.
2. Prototype one pure decision shared by all three builds. Given access, local and remote cursors, and queued work, decide whether to hold, pull or allow upload. Check that a viewer sends no bytes and an older cursor blocks writes. Compare the new decisions with the old ones on fixtures without issuing duplicate requests.
3. Demonstrate that changing one rule in one source changes all three builds. Evaluate generated code and a portable compiled core against build complexity, offline startup cost and debugging. No runtime or language has been selected. Remove the three old branches for this decision after parity is proven.
4. Move queue transitions, attachment retries, receipt handling, clock and merge logic, and recovery into the same core incrementally. Run the fixtures and restart tests after each step. Keep the native storage migration separate so that either change can roll back independently.

## Next session — reproduce interruption and recovery first

Use disposable accounts and synthetic files. Begin with a single shared Trip zone, a second unaffected trip and a small attachment. Keep a trace of operation IDs and counts in the test fixture. Never include real content, tokens or storage paths in a report.

1. Run the same scenario on Web, iOS and Android against one server. Edit offline, attach a file, terminate the app, revoke access elsewhere, reconnect and relaunch. Reinvite as viewer and then editor. Verify no revoked data appears, no viewer upload occurs, the same edit arrives exactly once after permission returns and the second trip continues syncing.
2. Repeat with a lost upload response, a lost write receipt, disk exhaustion during a local save or revocation, token expiry, sign-out and a switch of account or origin. Check that local state cannot be opened by another identity. Confirm a corrupt attachment blocks only its own zone and a valid replacement resumes work. Keep failed drafts recoverable.
3. Exercise simultaneous edits to the same and different fields and delete versus edit. Compare field clocks and tombstones after all clients reconnect. Verify convergence after a second restart.
4. Restore a disposable server with an older cursor, then with a matching cursor and different history. Only the first case is detected today. Design a backward-compatible generation check before attempting automatic repair. Preserve unsent edits, compare histories on copies and require an explicit decision before discarding anything.
5. Turn each failing case into a regression test. Start in `packages/app-web/src/records/records.test.ts` and the native `RecordStoreTests.swift` and `RecordStoreTest.kt` suites. Existing native cases include `recoversAfterAccessLoss`, `retriesMissingAttachment` and `pausesAfterServerRollback`.

## Remaining P0 deliverables

- [ ] **Recovery for individual edits.** Let the user identify a blocked record, retry or safely export their own pending changes without exposing revoked content. Persist the last successful sync per account and origin across launches. Verify behavior with multiple blocked zones.
- [ ] **Native storage.** Apple and Android still replace whole zone files. Measure disk use, startup and edit latency with large libraries. Prototype SQLite migration on copies. Include held edits, file sources, cursors, clocks, pending operation IDs and interrupted migration. Compare both stores and prove rollback before changing defaults.
- [ ] **Complete platform verification.** Run the full Android build with the SDK, exercise native settings on devices and compare all three clients. Inspect verified, stale, missing, running and failed reports, large type, dark mode and long translations. Check the final header on phone, tablet and desktop. Check that non-admin accounts cannot read reports.
- [ ] **Operator setup.** Follow [recovery](../operate/recovery.md#show-backup-and-drill-results-in-home) and [upgrade rehearsal](../operate/upgrade-rehearsal.md). Choose independent storage, keep secrets separately, schedule daily backups and weekly drills, and test an unavailable target and a failed job. Confirm the timestamp of the last good job survives failure. Keep credentials out of Home. Do not enable live jobs or interrupt real writers without the operator's chosen host and maintenance window.
- [ ] **Migration rehearsal.** Restore to an isolated new destination. Compare records, history, files, grants, outstanding jobs and sign-in with the source. Test reconnect, rollback and recovery of edits made after the snapshot. Exercise Node, NAS/container, S3-compatible objects and D1/R2. Workers cannot read local receipts. Design authenticated remote receipt delivery with installation isolation and freshness checks.
- [ ] **Diagnostics.** A small sample does not verify all blobs. Add actionable recovery for missing files, explicit provider coverage and an opt-in way to test a chosen model. Treat idle services as unknown. Avoid automatic paid requests and sensitive clipboard output.

## Verification evidence and limits

The first implementation was exercised with Web unit tests, Node and Workers conformance, disposable restic save, drill, restore and failure cases, a Home Web flow, Swift tests and an iOS simulator build. The Android evidence covers the Kotlin records module on the JVM only. Device tests, a live host migration and deployment remain open. Check the current main report for the integrated revision before assuming CI passed.

Run `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test` and `pnpm verify` from the repository root. For a focused pass run these commands with the relevant platform tools available.

```sh
pnpm test packages/app-web/src/records/records.test.ts
swift test --package-path packages/app-apple --filter RecordStoreTests
swift test --package-path apps/home/shared
pnpm test:contract
node --test scripts/ops/vault.test.mjs scripts/ops/recovery.test.mjs scripts/ops/rehearse.test.mjs
```

Use the [Android guide](android.md) and the [browser flow guide](../testing/flows.md) for platform setup. Record actual results and blockers here as work progresses. P1 covers intake, speech recognition and synthesis, model routing, utilities, memory and end-to-end Trip polish. P2 covers new apps. The [roadmap](priorities.md) keeps the full list.
