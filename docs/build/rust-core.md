# One Rust client core

The first P0 is moving portable client behavior into [Rust](../../packages/shared/sync-core/src/lib.rs). Prove it in Home and Trip. Keep app APIs stable. Keep UI, credential storage, platform file and SQLite handles, HTTP transport and background wakeups in adapters. The self-hosted server still authorizes every request and decides which writes it accepts. Its API stays compatible with older clients.

## Source layout

[lib.rs](../../packages/shared/sync-core/src/lib.rs) holds the export macro and module declarations. Keep rules and their tests together in the owning module. All clients compile the same crate.

- [Sync](../../packages/shared/sync-core/src/sync/mod.rs) coordinates directory decisions, permissions and hybrid clocks. [Feed](../../packages/shared/sync-core/src/sync/feed.rs) validates ordered history and replay. [Outbox](../../packages/shared/sync-core/src/sync/outbox.rs) decides when a batch and its sources may retire. [Conflict](../../packages/shared/sync-core/src/sync/conflict.rs) covers revision guards and recovery.
- [Storage](../../packages/shared/sync-core/src/storage.rs) owns import, access generations and SQLite effects. [Home](../../packages/shared/sync-core/src/home.rs) covers private answers and capacity.
- [Calendar](../../packages/shared/sync-core/src/calendar.rs), [itinerary](../../packages/shared/sync-core/src/itinerary.rs) and [money](../../packages/shared/sync-core/src/money.rs) hold portable app rules.

The Web fingerprint includes the relative paths and contents of all Rust sources under `src/`. The Android host and device builds track the same directory. Rebuild the Apple library after changing any module.

## What runs today

The Web SDK instantiates a small embedded WebAssembly module on first use, including in offline workers. Swift imports a C module from a locally built static XCFramework. Kotlin calls the same functions through JNI on Android and the test JVM. The compiler generates all three from one Rust crate. No client needs to install Rust or contact a service to use it.

The core decides whether a locked replica may reopen, what action a directory and cursor allow, how to advance the hybrid logical clock, how many bytes and edits fit a push, how to classify a failure, whether a batch may retire and when to persist a successful pass. Bindings marshal integer values. The hybrid clock keeps its existing wire format. One [set of fixtures](../../packages/shared/sync-core/cases.json) runs through all three adapters.

### Timeouts and retry

Record lists and settings use `tupa_sync_display` on Web, Apple and Android. The store supplies its state and whether a sync has succeeded before. The core decides when an empty list is credible, when to wait, which states need a notice and whether to allow a manual sync or offer retry. Render saved items immediately. Keep a background pass quiet and delay the first loading message by 800 ms. A completed command can still leave the store offline. Read the resulting state before announcing success, and keep the local edit and the retry action visible on failure. Test this with the To-do offline flow, including reopening on a second device.

Foreground record stores use `tupa_failure` and `tupa_retry_delay`. A connection failure or HTTP 408 with pending work gets another pass after 10 seconds. Without pending work, or after 429 or 5xx, start at 30 seconds. Consecutive failures advance through 30, 60 and 120 seconds, capped at two minutes. A successful pass resets the delay. A manual sync, an edit or a resume can start a pass immediately. A paused or closed store cancels its timer. This is a schedule for a new reconciliation, never a replay of an arbitrary request.

A final 401 requires sign-in. 403, conflicts and invalid data need attention. They do not trigger the temporary failure schedule. Normal directory checks can still discover changed permissions. A failed pass keeps unconfirmed edits and does not advance the last successful sync. A cached Home response must belong to the same live login and query. Timeouts may use that cache. A denial invalidates private answers and a rate limit does not authorize a cached response.

Apple and Android use native 20-second request inactivity or read timeouts. Web bounds ordinary JSON GETs, the two inventory queries and JSON sync at 20 seconds including the body. This deadline also settles a read when the transport ignores cancellation. Streams, file transfers and long polls use separate transports or limits. The SDK does not automatically repeat an ambiguous write on timeout.

The account directory is ordered by zone and record ID. Rust checks the page size and requires each continuation to match the last pair and advance beyond the previous cursor. A missing role map makes the scan incomplete for inferring removals, even if later pages include roles. Clients accumulate IDs and memberships until the scan finishes. Invalid or interrupted pagination cannot publish a partial role change, open a zone or unlock a held queue.

The directory and page decisions also compare optional history markers. A committed marker survives earlier pages of a projection replay. A changed or missing marker at the committed position blocks the pass, including pushes. See the [wire contract](../../conformance/v1/PROTOCOL.md#pull-and-reconcile) for compatibility and recovery limits.

A successful attachment PUT can be followed by a failed record POST, a lost response, or a delayed feed. Keep the original operation and source until the feed covers the affected fields. Native clients save the shortened queue and source references together, including references from later edits. Apple rechecks pending uploads before evicting a cached file. SQLite releases the source for a specific operation in the dequeue transaction. A locked copy stays hidden until fresh authority returns. A viewer can read without uploading.

[History SQL](../../packages/shared/sync-core/history.sql) runs on all three platforms. The Web SDK retains its scoped SQLite schema. Web, Apple and Android call the same Rust storage decision for generation checks, access loss and renewed access. Web compares its opaque generation token and the native drivers compare a profile revision under the writer lock. A second native writer with an old revision must reopen. Only a verified membership can release a hold. SQLite transactions and file operations stay in the host drivers.

Apple and Android use one [schema and import](../../packages/shared/sync-core/stage.sql) and [statement set](../../packages/shared/sync-core/native.sql) for live record stores. The bindings generate SQL order and parameter bindings once from Rust effects. Rust chooses the queue and attachment writes for each transaction. If the previous queue is an unchanged prefix, only new operations are encoded and inserted. A pause or feed refresh leaves unchanged queue rows and upload references alone. A dequeue may leave noncontiguous survivors, so it replaces the queue in order. Unknown prior state uses a full write. Each plan still requires a live generation under the writer lock. A feed save also writes the changed confirmed rows. Changing a projection can replace the whole base. Attachment bodies stay in the profile directory. Web uses a separate transaction implementation for its existing outbox and per-grant scopes.

At startup, both native stores use the same catalog query. A type index is added once to new and existing databases. The catalog reads zone metadata, directory entries, participants, pending edits, the bases those edits need and upload references. Trip reads a single zone for its plan. Explicit whole-library consumers can still request all records. The catalog is never a replacement base. Reopen the full zone before writing to it or changing a type selection. Deferred reads check the profile generation, access state and revocation markers inside the SQLite transaction.

After a push, all three adapters decode the record envelopes and send Rust the batch length and the positions with matching record and zone IDs. Reject any missing, extra or mismatched receipt. The pull after the push is still mandatory. For each change Rust checks the record revision and the evidence for each field, unset and tombstone. For a review it compares the latest local edit to each field with the confirmed winner. Adapters pass up to fifteen clock comparisons per call without sending payloads across the boundary. See [pending record review](../sync/offline.md#review-a-pending-record).

The [offline projection](../../packages/shared/sync-core/src/storage/projection.rs) checks patch counts and overlapping writes and removals before a batch enters the queue. During replay a pending delete or restore stays visible. Only a strictly newer edit replaces the revision and its author together. Adapters compare keys and clocks locally and pass integers to Rust. Web and Apple also ask this module which selected types need historical replay after a change. Android currently keeps the full selection.

Before enqueuing a change to an existing record, Web, Apple and Android ask Rust whether to use field clocks, attach the previous revision or refuse the edit. Purchases, visits and highlights use the revision immediately before each local change, including a deletion or restoration queued behind another edit. Repayments and reversals are immutable. Bindings send a numeric record tag and a flag for a personal selection. The Web SDK validates the extension field against the schema. Native clients conservatively request a revision check when the field is present on an extension record or its patch. The server still verifies access and the revision. Never substitute a newer server revision on retry, which would bypass review of a concurrent withdrawal.

## Client presentation logic

Home's Web overview and the three Trip apps use one inclusive date range calculation. The platform supplies today's calendar day in the destination time zone. A missing end means one day. Impossible and reversed ranges are undated. Trip also uses the same eligibility rule for the next timed stop, greeting period and priority of the departure detail. A stay stops being next after check-in, while a flight remains current through landing.

Trip also uses Rust for whole free minutes, clashes, time at the airport, open-ended plans, evening suggestions and walking estimates. A short overlap still counts as a clash. A hotel check-in or airport buffer alone does not. Add the allowance on the timeline before converting to the destination clock. Round the later of 18:00, the last plan's end and the current local time up to a local half hour, even in zones with quarter-hour offsets. Do not offer an evening for a past day, a last flight or train, an end after 18:30, or a time at or after 20:00. Adapters keep platform time zone rules and pass minute-resolution wall times.

Trip and Money resolve the current participant within authorized records. An explicit account link wins. A joined reader without a link has no inferred share. Only the owner can fall back to the earliest participant, and only while that participant has no account link. The rule conveys no permission to read or write.

Trip on all three clients and Money on Web use Rust to parse amounts. The host supplies the currency precision and sends the original UTF-16 in groups of up to eight units. Rust validates thousands and decimal separators, handles a zero share separately from a positive purchase and rejects values outside the exact Web integer range. Locale-specific display and currency metadata stay with the platform. Test inputs that span two calls, currencies with zero or three decimals and values just above and below the limit.

For weighted imports Rust computes exact integer portions and remainders without multiplying two potentially large values. Each client sorts tied remainders by participant ID. For example, allocating two units with weights 1, 3 and 10 gives the second and third participants one unit each. The schema package keeps an independent BigInt calculation for protocol callers and unusually large aggregate weights.

Trip's three expense editors share fixed amount, remaining balance, equal allocation and uneven split decisions. Bindings supply a subtotal and participant ranks sorted by ID. Rust assigns indivisible minor units to the lowest ranks. A draft without participants keeps the entire balance unassigned. The server retains independent validation and arithmetic. Client tests compare the WebAssembly calculation with the server at the largest safe total.

Keep portable choices about screen state, validation and actions in Rust. Return a decision or compact data to a view model. The host resolves time zones, formats the result, selects localized resources, draws the view and handles gestures and accessibility. Avoid moving UI objects, large record graphs or localized strings across the boundary. Compare real workflows on each platform when replacing existing logic.

Home computes remaining storage, quota control steps and allowance coverage in Rust. Missing database measurements or allowances keep coverage unknown. Web and Apple use these decisions today. The Android core tests the same byte counts through JNI.

Home also uses Rust to decide whether a private read can use an earlier answer. An offline or temporarily unavailable service can fall back to the same login's cache. A denial invalidates the answer. Once the login changes, a late success cannot write, a late denial cannot erase the next login's data and a slow cache lookup cannot supply the previous person's results. Web checks the profile and credential zone as well as the session. Apple closes the cache before removing its directory. Android tests the decision over JNI and has no Home inventory screen yet.

## Personal apps

[One catalog](../../packages/shared/sync-core/personal.json) describes the local record types for Book, Clip, Habits, Money, Note, People, Photos and To-do. Edit it and regenerate the bindings with the build command below. All eight Web apps use it. Note also uses the generated Swift declaration. Trip has its own zones and is currently the Android client. The server CLI and Web clients use the same [schema parser](../../packages/shared/schemas/src/apps.ts) for each app's custom field declarations in `shared/types.json`.

The catalog only narrows data already available to the signed-in account. It never grants access to another person's zone or authorizes an app, assistant or tool. The server still checks access and returns the authorized feed. This change reduces local record storage, without reducing transfer size.

- `types` selects home records. `beside` adds read-only Trip headers. `inside.types` also selects participants for People, participants and purchases for Money, and participants and tasks for To-do. Only To-do declares a write inside a trip, for tasks. A viewer can never write.
- Each Web app has a dedicated database. Only use the SDK projection option with that isolation. The adapter checks a whole request before saving attachments. Rust validates sequence order, clocks, page boundaries and the committed cursor on all three clients. Every valid record advances the clock, including skipped types.
- When the selection shrinks, keep queued edits, their bases and their upload sources. Hide them and hold their uploads until the type is writable again. Other eligible edits still sync. When it grows, persist the scan position separately and replay just the added types up to the previous cursor. A restart resumes the scan. An older server cannot silently replace the committed cursor. Test both directions on Web and native SQLite.
- Rust also checks civil dates and computes month ends and anchored recurrences. Book, Habits, Money, People, To-do and Trip use these rules where applicable. Locale, time zone conversion and lunar calendars remain separate.

## Duplication inventory and order

These paths mark equivalent responsibilities. Some platforms implement only part of each feature. Share the rules after checking their behavior against the server and offline fixtures.

| Order                      | Web                                                                         | Apple                                                                                        | Android                                               | Portable work left                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| P0 sync                    | `web/core/records/replica.ts`, `shared/sdk/src/offline.ts`, `revocation.ts` | `TupaRecords/RecordStore.swift`, `Zone.swift`                                                | `records/RecordStore.kt`, `Zone.kt`                   | Record validation, local overlay construction, retry ordering, interrupted reconciliation and adapter payload handling                 |
| P0 storage                 | `shared/sdk/src/access-lock.ts`, `asset-*`, SQLite outbox                   | `TupaRecords/ZoneFiles.swift`, `SyncHistory.swift`                                           | `records/ZoneFiles.kt`, `LocalSQL.kt`, `DeviceSQL.kt` | One versioned SQLite layout, transaction and migration plans, source verification, cleanup, access generations and account isolation   |
| P0 recovery                | `apps/home/web/core/data`, `ui/uploads`, `ui/server`                        | `apps/home/shared/Core` including DataServer, ServerStatus and Inventory, plus `TupaUploads` | Common records and account modules, no Home app       | Shared copy validation, backup freshness, retry and repair plans. Host snapshots and restore stay with the operator                    |
| Common modules             | `web/account/src`, `web/core/time`, `world`                                 | `TupaAccount`, `TupaTime`, `TupaWorld`                                                       | `account`, `time`, `world`                            | Server addresses, join and pairing links, preferences, date math, rates, place lookup and cached facts                                 |
| Trip                       | `apps/trip/web/core`                                                        | `apps/trip/shared/Core`                                                                      | `apps/trip/android/core`                              | Model validation, money and refunds, calendar, search, actions, links, maps, papers and itinerary calculations                         |
| Assistants and diagnostics | `web/assistant/src`, `web/account/src/problems`                             | `TupaAssistant`, `TupaUnderstanding`, `TupaProblems`                                         | `understanding`, `problems`                           | Permission-aware context, event parsing, tool routing, redaction and grouping. Keep model, microphone and crash capture adapters local |

The existing Note clients also duplicate actions, imports and document handling in `apps/note/web/core` and `apps/note/shared/Core`. Upload handling in `web/core/uploads` and `TupaUploads` needs the same storage guarantees as Trip. Keep the first SQLite migration focused on the shared stores used by Home and Trip.

Package paths start at `packages/`. Apple module names live under `apple/app/Sources` or `apple/account/Sources`. Android package paths start at `android/core/src/main/kotlin/one/tupa`.

## Feed and storage verification

Rust accounts for each slot of the sent batch exactly once. Each adapter looks up the live operation ID and compares the wire clocks for the record, its oldest touched field and its deletion flag. Missing clocks and untouched fields have different encodings. A single missing winner or operation blocks the entire batch. The storage driver commits the exact operation IDs and retains sources used by later work.

The [zone fixture](../../packages/shared/sync-core/zone.json) round-trips through both native codecs. The SQLite test imports it into active and held scopes, interrupts a transaction, forces a full database and checks a rollback copy after another edit. A held copy must still use the held extension. The SDK separately tests SQLite exhaustion while saving a real offline edit.

Use `node packages/shared/sync-core/rehearse.mjs /private/copy` on an isolated copy of one stopped native profile. Include the zone files, held files and the entire `files/` subtree. Never use a running profile. It imports into a temporary database, checks the rollback view and validates upload bytes by digest, including held files. It refuses conflicting active and held copies, malformed checkpoints, unreadable record or edit fields, missing sources and changes during the check. Only counts leave the tool. Original files are never replaced.

### Native cutover and rollback

On first open the native store creates `records.sqlite` in the existing app, server and account folder. It verifies queued file hashes and decodes the staged zones inside the migration transaction. An error rolls back the import. The profile and device must match on reopen. A missing database after cutover or an unknown schema version blocks opening. Keep the database and `legacy-v1/` together. A committed import retires byte-identical originals to that private directory. It can complete the move on restart. Conflicting, changed or reintroduced files stay in place and block the affected zone. Never pick one queue by date.

A revocation renames a prepared marker before modifying SQLite. A restart finishes an interrupted hold before loading records. The live hold removes the confirmed rows and old membership and preserves the pending queue, clock, paused IDs and file references. The **private archive can contain historical data**. Protect it with the same device access controls as the profile. Never serve archive files as a cache.

To roll back after new edits, stop the app and make an isolated private copy of the entire profile. Leave the original intact. Finish any interrupted migration or revocation on the copy with the current client first. Resolve ambiguous queues separately. Run the following with a new destination outside the copy.

```sh
node packages/shared/sync-core/rehearse.mjs --rollback /private/copy /private/new-export
```

The command requires a closed database without journal sidecars. It checks integrity and ownership, writes the device ID and current active and held snapshots, copies pending sources and reimports the export for validation. It omits credentials, borrowed headers, historical originals and disposable downloads. Verify the counts and open the export offline with a compatible old build in a separate sandbox for the same account. Do not run two writers or point a downgraded build at the original profile. Treat an incomplete output after process termination as unusable and retry with a fresh destination.

Run `node packages/shared/sync-core/storage-bench.mjs` for a disposable comparison with 1,000 trips and 100,000 synthetic records. The startup measurement (`openMs`) compares eager loading of all JSON files with opening SQLite and fetching the first page. Do not interpret that as a storage engine speed ratio. The matched read measurement (`pageMs`) alternates which backend goes first across 31 zones and reports the median time to read the same 30 live records in ID order. It checks every page for equality. It measures the one-time type index build, the actual native catalog query (including the queued ticket in each zone), and one complete trip separately. It also reports disk bytes and median edit latency over 31 saves, reopens the database read-only, checks integrity and compares every zone with the rollback view. This host-side layout experiment excludes attachment bodies, native decoding costs and UI startup. Measure those on devices and test private copies before a release. Keep original files intact.

## Build and verify

Use rustup. CI uses Rust 1.101.0. Normal Web development uses the committed module. After changing Rust, regenerate the Web module and rerun the native builds. The Node-only check verifies the source fingerprint and bindings. CI also recompiles the binary and compares its bytes.

```sh
rustup target add wasm32-unknown-unknown
cargo test --manifest-path packages/shared/sync-core/Cargo.toml --locked --offline
node packages/shared/sync-core/build.ts
node packages/shared/sync-core/build.ts --check --compile
pnpm test packages/web/core/records packages/shared/sdk/src/offline
```

On macOS run this before opening Xcode or testing Swift packages, and after each core change.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin x86_64-apple-darwin
packages/shared/sync-core/native.sh apple
swift test --package-path packages/apple/core
```

For Swift tests on Linux, install Rust, SQLite development headers and a C toolchain, run `packages/shared/sync-core/native.sh linux` and add `-Xlinker -L$PWD/packages/shared/sync-core/target` to the Swift test command from the repository root.

On Android, Gradle builds a library for each ABI. The desktop JVM tests require the host Rust compiler and C linker. The Android build uses Rust's linker directly for this freestanding module and rejects unresolved symbols.

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
(cd apps/trip/android && ./gradlew :tupa-core:test :trip-core:test :app:mergeDebugNativeLibs)
```

Run `node packages/shared/sync-core/bench.mjs` with Playwright Chromium and WebKit installed and commit `d0a2f740` available. Set `CHROMIUM` and `WEBKIT` to override the browser paths. The benchmark alternates the two implementations, checks identical actions and reports medians for the first call in fresh pages and repeated groups of 1,000 decisions. It excludes network, SQLite and application startup. Measure data transfer separately before moving large payloads. Prefer one call per batch over passing JSON or invoking a callback for every field.
