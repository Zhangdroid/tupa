# Tupa priorities

Agreed on 2026-12-31. Prove the common foundation in Home and Trip before adding another app. These are priorities and acceptance criteria, not a list of shipped features. Keep the other [UI conversation](ui-handoff.md) aligned here.

## P0 · Keep data safe

### First priority · One Rust core for Web, Apple and Android

- Move portable client logic into [one Rust core](rust-core.md), starting with sync and storage. Keep UI and platform APIs in adapters. Start with the [cross-platform migration plan](p0-handoff.md#one-client-sync-core). The milestone is a single change to a rule taking effect on all three clients, with the old implementations removed.

- Reproduce lost offline edits after removal and missed attachment retries. Hide a revoked zone and stop sending immediately on confirmation. Keep unsent operations and their source files private across restarts. Restore them only for the same account, host and zone with fresh authority. Viewers never push.
- Keep the original operation IDs through interrupted uploads, missed receipts, process death, full disks and token refreshes. Check bytes before sending and keep the queue until confirmed. Make rejected writes recoverable without losing other trips.
- Test the same scenarios across clients. Include concurrent changes to the same and different fields, delete versus edit, sign-out and account switches, restored servers with older cursors, and large libraries. Measure the native SQLite cutover, cold start and pending writes on hardware. Preserve old data and a rollback path.
- Give users a quiet state when current, and counts, last success, failing records, reasons, retry and safe recovery of their own edits when needed. No private data in diagnostics.

### Home and server operations

- Treat server management and simultaneous local and Cloudflare R2 backups as P0. Use one consistent capture, independent encrypted repositories and [per-target settings and results](../operate/server-status.md#manage-backup-targets). A failed copy must stay visible even if another succeeds.

- Distinguish a user export, a synced copy and a verified installation backup. Expose freshness, failures and the last recovery drill to admins. Keep keys and locations out of the browser.
- Support unattended daily encrypted incremental snapshots to an independent target, multiple versions, verification, restore to a fresh location and a rehearsal before cutover. Never replace live data on a click. Include external objects and host secrets in the operator's recovery plan.
- Check database, storage, missing or unreadable files, capacity, provider availability and pending sync separately. Offer an on-demand redacted report and actionable repairs. Never imply that a configured provider was tested. Do not make paid calls automatically.
- Make upgrades, rollback and host migrations repeatable across local, Docker/NAS, object storage and Cloudflare. Rehearse with a disposable installation, compare files and records, check access and reconnect devices. Explore encrypted off-site peer storage later.

### First delivery and remaining work

Start with the [P0 engineering handoff](p0-handoff.md) for test scenarios and acceptance criteria.

- Implemented and exercised locally — [sync interruption handling](../sync/offline.md#how-the-three-app-clients-handle-interruptions) on Web, Swift and Kotlin, persistent last-sync feedback, [administrator checks](../operate/server-status.md), and [operator backup and drill receipts](../operate/recovery.md#show-backup-and-drill-results-in-home) in Home on Web and iOS. The recovery tests use disposable data and a real encrypted repository. No live installation has been configured.
- Remaining sync work — device tests for process death, disk exhaustion, sign-out and account changes, recovery UI for the per-record retry and export APIs, divergent legacy histories without checkpoints, and device verification of the [native SQLite migration and rollback](rust-core.md#native-cutover-and-rollback). The clients share Rust sync decisions, storage guards, clock advancement, batch limits, settlement policy and sync history SQL. Web retains its scoped outbox layout. Native Trip opens an indexed directory. Measure very large pending queues and clients that still request a full snapshot.
- Remaining operations work — enable the jobs on the chosen host, rehearse a real host migration, test the Workers report binding and dual backups on live R2 and broaden service diagnostics. A storage sample cannot prove a complete backup or validate a model key. Test the full Android app and native UI on devices before release.

## P1 · Make two apps excellent

1. **Intake and files.** One private inbox in Home for shares, links, screenshots, voice, text, photos, mail and PDFs. Extract, deduplicate and propose a destination with review and undo. Reuse OCR, document parsing, EXIF, thumbnails, previews, resumable transfer and offline pins. Build on existing jobs for restart, cancellation, retry, progress, network and battery policy.
2. **Intelligence.** Compare native dictation with TinyASR, and current language detection with tinylid. Benchmark mixed languages, names, numbers, time, money, first text, accuracy, memory and energy. Add system speech synthesis, optional local engines, translation and a model download manager. Evaluate quick/daily/deep against optional Vercel Auto using fixed cases and actual cost and latency. Respect device-only policy, explicit remote consent, user keys and per-task budgets.
3. **Common utilities.** Places, maps, offline time zones, natural dates, unit and currency conversion, notifications, reminders, calendar and file imports, share extensions, version history, undo, and user-controlled automation. Extract a capability once two real workflows need it.
4. **Trip end to end.** San Diego fixture from flight and hotel imports through place capture, invites, offline ticket readiness, next stop, weather, receipt splitting, settlement, photos, timeline, recap and retrieval. Reopen in Home and check the audience at each step.
5. **Memory and privacy.** Connect contacts, places, expenses, plans and files by reversible links. Distinguish direct facts from inferences. Show sources, correct mistaken links, test full-text and semantic search and recheck grants after revocation. No implicit cross-app visibility.
6. **Experience and scale.** Follow the UI brief. Measure cold start (~1 s to existing content), local search (<100 ms target), scroll and transitions on real hardware. Test 1,000 trips and 100,000 records without loading the entire library. Prove poor connectivity leaves local editing responsive.
7. **Home management.** Per-app usage, duplicates, large files, device activity, access history, integrations, service costs, model location, version and maintenance status.

## P2 · Expand after the gates

Consider Money first. Reuse an authorized Trip expense without re-entry, double counting or sharing unrelated finances. Keep Fitness, Notes, Photos, Calendar, People and other ideas in the backlog. Defer a marketplace, broad provider expansion, model training and architecture rewrites until justified by measured needs. Keep every self-hosted feature free.
