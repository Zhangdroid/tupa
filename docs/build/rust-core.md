# One Rust client core

The first P0 is moving portable client behavior into [Rust](../../packages/sync-core/src/lib.rs). Prove it in Home and Trip. Keep app APIs stable. Keep UI, credential storage, platform file and SQLite handles, HTTP transport and background wakeups in adapters. The self-hosted server still authorizes every request and decides which writes it accepts. Its API stays compatible with older clients.

## What runs today

The Web SDK instantiates a small embedded WebAssembly module on first use, including in offline workers. Swift imports a C module from a locally built static XCFramework. Kotlin calls the same functions through JNI on Android and the test JVM. The compiler generates all three from the same Rust file. No client needs to install Rust or contact a service to use it.

The core decides whether a locked replica may reopen, what action a directory and cursor allow, how to advance the hybrid logical clock, how many bytes and edits fit a push, how to classify a failure, whether a batch may retire and when to persist a successful pass. Bindings marshal integer values. The hybrid clock keeps its existing wire format. One [set of fixtures](../../packages/sync-core/cases.json) runs through all three adapters.

A successful attachment PUT can be followed by a failed record POST, a lost response, or a delayed feed. Keep the original operation and source until the feed covers the affected fields. Native clients save the shortened queue and source references together, including references from later edits. Apple rechecks pending uploads before evicting a cached file. SQLite releases the source for a specific operation in the dequeue transaction. A locked copy stays hidden until fresh authority returns. A viewer can read without uploading.

[History SQL](../../packages/sync-core/history.sql) runs on all three platforms. Web stores the replica in SQLite. Apple and Android still store zones in atomic files and attachment bytes separately. The [staging SQL](../../packages/sync-core/stage.sql) is a rehearsal on copies with a [disk-backed test](../../packages/app-web/src/records/storage.test.ts). It separates confirmed records, queued edits and upload references. It discards stale authority and cached base records from held files, including files left intact by a crash. It requires SQLite JSON functions. It never runs when opening an app.

## Duplication inventory and order

These paths mark equivalent responsibilities. Some platforms implement only part of each feature. Share the rules after checking their behavior against the server and offline fixtures.

| Order                      | Web                                                                     | Apple                                                                                        | Android                                               | Portable work left                                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| P0 sync                    | `app-web/src/records/replica.ts`, `sdk/src/offline.ts`, `revocation.ts` | `TupaRecords/RecordStore.swift`, `Zone.swift`                                                | `records/RecordStore.kt`, `Zone.kt`                   | Directory pagination, feed validation, per-field winners, overlay, tombstones, receipt checks, retry order and interrupted reconciliation |
| P0 storage                 | `sdk/src/access-lock.ts`, `asset-*`, SQLite outbox                      | `TupaRecords/ZoneFiles.swift`, `SyncHistory.swift`                                           | `records/ZoneFiles.kt`, `LocalSQL.kt`, `DeviceSQL.kt` | One versioned SQLite layout, transaction and migration plans, source verification, cleanup, access generations and account isolation      |
| P0 recovery                | `apps/home/src/data`, `uploads`, `server`                               | `apps/home/shared/Core` including DataServer, ServerStatus and Inventory, plus `TupaUploads` | Common records and account modules, no Home app       | Shared copy validation, backup freshness, retry and repair plans. Host snapshots and restore stay with the operator                       |
| Common modules             | `account/src`, `app-web/src/time`, `world`                              | `TupaAccount`, `TupaTime`, `TupaWorld`                                                       | `account`, `time`, `world`                            | Server addresses, join and pairing links, preferences, date math, rates, place lookup and cached facts                                    |
| Trip                       | `apps/trip/src/core`                                                    | `apps/trip/shared/Core`                                                                      | `apps/trip/android/core`                              | Model validation, money and refunds, calendar, search, actions, links, maps, papers and itinerary calculations                            |
| Assistants and diagnostics | `assistant/src`, `account/src/problems`                                 | `TupaAssistant`, `TupaUnderstanding`, `TupaProblems`                                         | `understanding`, `problems`                           | Permission-aware context, event parsing, tool routing, redaction and grouping. Keep model, microphone and crash capture adapters local    |

The existing Note clients also duplicate actions, imports and document handling in `apps/note/src/core` and `apps/note/shared/Core`. Personal record filtering and upload handling in `app-web/src/uploads` and `TupaUploads` need the same storage guarantees as Trip. Keep the first migration focused on the shared stores used by Home and Trip.

Package paths start at `packages/`. Apple module names live under `app-apple/Sources` or `account-apple/Sources`. Android package paths start at `app-android/core/src/main/kotlin/one/tupa`.

Next, move feed confirmation and the queued operation transaction into Rust. Rehearse imports on native copies from both encoders. Compare every clock, operation ID, tombstone, source hash and held scope before cutover. Simulate disk exhaustion and interrupted saves. Demonstrate rollback including edits after migration, then measure startup, file size and edit latency at scale. Keep the old files intact until these checks pass.

## Build and verify

Use rustup. CI uses Rust 1.101.0. Normal Web development uses the committed module. After changing Rust, regenerate the Web module and rerun the native builds. The Node-only check verifies the source fingerprint and bindings. CI also recompiles the binary and compares its bytes.

```sh
rustup target add wasm32-unknown-unknown
cargo test --manifest-path packages/sync-core/Cargo.toml --locked --offline
node packages/sync-core/build.ts
node packages/sync-core/build.ts --check --compile
pnpm test packages/app-web/src/records packages/sdk/src/offline
```

On macOS run this before opening Xcode or testing Swift packages, and after each core change.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin x86_64-apple-darwin
packages/sync-core/native.sh apple
swift test --package-path packages/app-apple
```

For Swift tests on Linux, install Rust and a C toolchain, run `packages/sync-core/native.sh linux` and add `-Xlinker -L$PWD/packages/sync-core/target` to the Swift test command from the repository root.

On Android, Gradle builds a library for each ABI. The desktop JVM tests require the host Rust compiler and C linker. The Android build uses Rust's linker directly for this freestanding module and rejects unresolved symbols.

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
(cd apps/trip/android && ./gradlew :tupa-core:test :trip-core:test :app:mergeDebugNativeLibs)
```

Run `node packages/sync-core/bench.mjs` with Playwright Chromium and WebKit installed and commit `d0a2f740` available. Set `CHROMIUM` and `WEBKIT` to override the browser paths. The benchmark alternates the two implementations, checks identical actions and reports medians for the first call in fresh pages and repeated groups of 1,000 decisions. It excludes network, SQLite and application startup. Measure data transfer separately before moving large payloads. Prefer one call per batch over passing JSON or invoking a callback for every field.
