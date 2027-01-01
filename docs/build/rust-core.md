# One Rust client core

The first P0 is moving portable client behavior into [Rust](../../packages/shared/sync-core/src/lib.rs). Prove it in Home and Trip. Keep app APIs stable. Keep UI, credential storage, platform file and SQLite handles, HTTP transport and background wakeups in adapters. The self-hosted server still authorizes every request and decides which writes it accepts. Its API stays compatible with older clients.

## What runs today

The Web SDK instantiates a small embedded WebAssembly module on first use, including in offline workers. Swift imports a C module from a locally built static XCFramework. Kotlin calls the same functions through JNI on Android and the test JVM. The compiler generates all three from the same Rust file. No client needs to install Rust or contact a service to use it.

The core decides whether a locked replica may reopen, what action a directory and cursor allow, how to advance the hybrid logical clock, how many bytes and edits fit a push, how to classify a failure, whether a batch may retire and when to persist a successful pass. Bindings marshal integer values. The hybrid clock keeps its existing wire format. One [set of fixtures](../../packages/shared/sync-core/cases.json) runs through all three adapters.

A successful attachment PUT can be followed by a failed record POST, a lost response, or a delayed feed. Keep the original operation and source until the feed covers the affected fields. Native clients save the shortened queue and source references together, including references from later edits. Apple rechecks pending uploads before evicting a cached file. SQLite releases the source for a specific operation in the dequeue transaction. A locked copy stays hidden until fresh authority returns. A viewer can read without uploading.

[History SQL](../../packages/shared/sync-core/history.sql) runs on all three platforms. Web stores the replica in SQLite. Apple and Android still store zones in atomic files and attachment bytes separately. The [staging SQL](../../packages/shared/sync-core/stage.sql) is a rehearsal on copies with a [disk-backed test](../../packages/web/app/src/records/storage.test.ts). It separates confirmed records, queued edits and upload references. It discards stale authority and cached base records from held files, including files left intact by a crash. It requires SQLite JSON functions. It never runs when opening an app.

## Personal apps

[One catalog](../../packages/shared/sync-core/personal.json) describes the local record types for Book, Clip, Habits, Money, Note, People, Photos and To-do. Edit it and regenerate the bindings with the build command below. All eight Web apps use it. Note also uses the generated Swift declaration. Trip has its own zones and is currently the Android client. The server CLI and Web clients use the same [schema parser](../../packages/typescript/schemas/src/apps.ts) for each app's custom field declarations in `shared/types.json`.

The catalog only narrows data already available to the signed-in account. It never grants access to another person's zone or authorizes an app, assistant or tool. The server still checks access and returns the authorized feed. This change reduces local record storage, without reducing transfer size.

- `types` selects home records. `beside` adds read-only Trip headers. `inside.types` also selects participants for People, participants and purchases for Money, and participants and tasks for To-do. Only To-do declares a write inside a trip, for tasks. A viewer can never write.
- Each Web app has a dedicated database. Only use the SDK projection option with that isolation. The adapter checks a whole request before saving attachments. Rust validates sequence order, clocks, page boundaries and the committed cursor on all three clients. Every valid record advances the clock, including skipped types.
- When the selection shrinks, keep queued edits, their bases and their upload sources. Hide them and hold their uploads until the type is writable again. Other eligible edits still sync. When it grows, persist the scan position separately and replay just the added types up to the previous cursor. A restart resumes the scan. An older server cannot silently replace the committed cursor. Test both directions on SQLite and on Apple's zone files.
- Rust also checks civil dates and computes month ends and anchored recurrences. Book, Habits, Money, People, To-do and Trip use these rules where applicable. Locale, time zone conversion and lunar calendars remain separate.

## Duplication inventory and order

These paths mark equivalent responsibilities. Some platforms implement only part of each feature. Share the rules after checking their behavior against the server and offline fixtures.

| Order                      | Web                                                                                | Apple                                                                                        | Android                                               | Portable work left                                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| P0 sync                    | `web/app/src/records/replica.ts`, `typescript/sdk/src/offline.ts`, `revocation.ts` | `TupaRecords/RecordStore.swift`, `Zone.swift`                                                | `records/RecordStore.kt`, `Zone.kt`                   | Directory pagination, record validation, per-field winners, overlay, tombstones, receipt checks, retry order and interrupted reconciliation |
| P0 storage                 | `typescript/sdk/src/access-lock.ts`, `asset-*`, SQLite outbox                      | `TupaRecords/ZoneFiles.swift`, `SyncHistory.swift`                                           | `records/ZoneFiles.kt`, `LocalSQL.kt`, `DeviceSQL.kt` | One versioned SQLite layout, transaction and migration plans, source verification, cleanup, access generations and account isolation        |
| P0 recovery                | `apps/home/web/data`, `uploads`, `server`                                          | `apps/home/shared/Core` including DataServer, ServerStatus and Inventory, plus `TupaUploads` | Common records and account modules, no Home app       | Shared copy validation, backup freshness, retry and repair plans. Host snapshots and restore stay with the operator                         |
| Common modules             | `web/account/src`, `web/app/src/time`, `world`                                     | `TupaAccount`, `TupaTime`, `TupaWorld`                                                       | `account`, `time`, `world`                            | Server addresses, join and pairing links, preferences, date math, rates, place lookup and cached facts                                      |
| Trip                       | `apps/trip/web/core`                                                               | `apps/trip/shared/Core`                                                                      | `apps/trip/android/core`                              | Model validation, money and refunds, calendar, search, actions, links, maps, papers and itinerary calculations                              |
| Assistants and diagnostics | `web/assistant/src`, `web/account/src/problems`                                    | `TupaAssistant`, `TupaUnderstanding`, `TupaProblems`                                         | `understanding`, `problems`                           | Permission-aware context, event parsing, tool routing, redaction and grouping. Keep model, microphone and crash capture adapters local      |

The existing Note clients also duplicate actions, imports and document handling in `apps/note/web/core` and `apps/note/shared/Core`. Upload handling in `web/app/src/uploads` and `TupaUploads` needs the same storage guarantees as Trip. Keep the first SQLite migration focused on the shared stores used by Home and Trip.

Package paths start at `packages/`. Apple module names live under `apple/app/Sources` or `apple/account/Sources`. Android package paths start at `android/core/src/main/kotlin/one/tupa`.

Next, move feed confirmation and the queued operation transaction into Rust. Rehearse imports on native copies from both encoders. Compare every clock, operation ID, tombstone, source hash and held scope before cutover. Simulate disk exhaustion and interrupted saves. Demonstrate rollback including edits after migration, then measure startup, file size and edit latency at scale. Keep the old files intact until these checks pass.

## Build and verify

Use rustup. CI uses Rust 1.101.0. Normal Web development uses the committed module. After changing Rust, regenerate the Web module and rerun the native builds. The Node-only check verifies the source fingerprint and bindings. CI also recompiles the binary and compares its bytes.

```sh
rustup target add wasm32-unknown-unknown
cargo test --manifest-path packages/shared/sync-core/Cargo.toml --locked --offline
node packages/shared/sync-core/build.ts
node packages/shared/sync-core/build.ts --check --compile
pnpm test packages/web/app/src/records packages/typescript/sdk/src/offline
```

On macOS run this before opening Xcode or testing Swift packages, and after each core change.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin x86_64-apple-darwin
packages/shared/sync-core/native.sh apple
swift test --package-path packages/apple/app
```

For Swift tests on Linux, install Rust and a C toolchain, run `packages/shared/sync-core/native.sh linux` and add `-Xlinker -L$PWD/packages/shared/sync-core/target` to the Swift test command from the repository root.

On Android, Gradle builds a library for each ABI. The desktop JVM tests require the host Rust compiler and C linker. The Android build uses Rust's linker directly for this freestanding module and rejects unresolved symbols.

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
(cd apps/trip/android && ./gradlew :tupa-core:test :trip-core:test :app:mergeDebugNativeLibs)
```

Run `node packages/shared/sync-core/bench.mjs` with Playwright Chromium and WebKit installed and commit `d0a2f740` available. Set `CHROMIUM` and `WEBKIT` to override the browser paths. The benchmark alternates the two implementations, checks identical actions and reports medians for the first call in fresh pages and repeated groups of 1,000 decisions. It excludes network, SQLite and application startup. Measure data transfer separately before moving large payloads. Prefer one call per batch over passing JSON or invoking a callback for every field.
