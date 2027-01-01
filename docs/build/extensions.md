# What an adapter must guarantee

Tupa owns its data formats and access rules. A deployment supplies implementations. There is no global provider registry and no executable code is loaded from records, account input or HTTP requests.

| Concern    | Stable contract                                                                        | Extension point                                                              |
| ---------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Record     | [Envelope, clocks and payload](../../packages/typescript/schemas/src/index.ts)         | [Per-installation catalog](../../packages/typescript/schemas/src/catalog.ts) |
| Inference  | [Versioned profile and invocation](../../packages/typescript/schemas/src/inference.ts) | [Task and model adapter](../../server/ai/contracts.ts)                       |
| Metadata   | Ordered, atomic SQLite operations                                                      | [MetadataAdapter](../../server/storage/contracts.ts)                         |
| Files      | Get, put and delete complete bytes by opaque key                                       | [ObjectAdapter](../../server/storage/contracts.ts)                           |
| Deployment | Describe, plan, apply and verify                                                       | [Setup registry](../../scripts/start/registry.mjs)                           |

## Install an extension

In Node.js set `TUPA_EXTENSION` to a trusted local ES module. The host calls its default export once, with `z`, `defineTask` and `chatTask`. Return a version 1 [extension](../../server/core/extensions.ts) containing just the capabilities you want to replace. An extension runs with the server's privileges. Review it before installation. It is not a sandbox.

```sh
TUPA_EXTENSION=./examples/reading.mjs pnpm cloud:dev
```

Workers use the same extension shape. In a custom Worker entry point, import `createWorker` from [runtime/worker.ts](../../server/runtime/worker.ts) and export `createWorker(env => ({ version: 1, ... }))`. Bundle trusted code at build time. The Worker can supply bindings directly. No remote plugin loader is required.

## Records

The server owns IDs, zones, field clocks, authorship and deletion state. Clients supply a type and payload. The [weather example](../../examples/reading.mjs) adds `weather.reading` without a SQL migration. Create, patch, sync, import and restore pass through the same validation path. Get `/v1/schemas` to discover installed types and `/v1/schemas/weather.reading` to inspect its JSON Schema. Domain checks such as relationship endpoints, asset availability and permissions still run on the server.

Reserve `tupa.*` for built-ins. Registered types validate their own payloads. Unregistered namespaced types remain readable and can carry opaque JSON for compatibility. Install the same definitions on a destination before restoring if custom validation is required. Prefer additive fields. A breaking envelope change needs a versioned reader, migration and replay tests.

## Storage

Compare an adapter with the [portable cases](../../conformance/adapters/README.md) before connecting it to a host. The bridge runs trusted synthetic operations, including SQL, in a disposable directory. It creates local SQLite and disk stores or starts local D1 and R2 emulation with a temporary configuration. It never opens an installation or a remote bucket. A metadata `run` result counts only direct DML effects. For D1 this requires reading SQLite's `changes()` in the same batch, adding one statement per `run`. Trigger writes are checked separately.

```sh
for host in node workers; do
  for suite in sqlite objects; do
    python3 -I -B conformance/adapters/run.py --suite "$suite" -- node "$PWD/scripts/verify/adapter-bridge.mjs" "$host"
  done
done
```

[Node](../../server/storage/local.ts) selects SQLite plus disk. [Workers](../../server/storage/cloudflare.ts) selects D1 plus R2. The host wires metadata and files independently. A NAS can keep a local database and implement `objects()` with its own object client. Changing where the host runs does not require changing the data format.

```ts
function objects() {
  return {
    protocol: 'tupa.objects.v1' as const,
    storage: {
      get: (key: string) => client.readOrNull(key),
      put: (key: string, bytes: ArrayBuffer) => client.writeFully(key, bytes),
      delete: (key: string) => client.deleteIfPresent(key),
    },
  };
}
```

This sketch assumes a client supplied by the operator. Preserve every key exactly, including zone and temporary-upload prefixes. A missing object returns null. An inaccessible object raises an error. A successful write must be fully readable. Deletion is idempotent. An optional `storage.deleteMany(keys)` can remove a page of up to 100 keys when an account leaves. Resolve only when every key is gone. Throw on partial failure, because the server retries the entire page. Adapters that implement only `delete(key)` continue to work and the server keeps track of each completed prefix. The server handles checksums, grants, quotas and download authorization. Never expose a provider URL as an implicit public download. Changing an adapter does not transfer existing files. Restore an archive or copy and verify objects before cutover.

The metadata protocol is deliberately narrower. Version 1 needs SQLite-compatible SQL, positional bindings, foreign keys, JSON, FTS5, math functions, RETURNING and transactional triggers. The driver must apply [migrations](../../server/storage/migrations), return affected-row counts, and roll back a whole batch on failure. The record and its change event commit together. PostgreSQL or a document database would need a separate repository implementation and transaction tests. Swapping a connection string is insufficient.

## What a host says about itself

The administrator sees [how the server is doing](../operate/server-status.md). An entry point adds what only it knows as `host` of its [Platform](../../server/core/platform.ts): the name of the `place`, and `disk()` where a disk can fill up. An adapter for metadata or files may carry a `name` and `included`, the bytes a free plan covers. One for metadata may have a `size()`, and one for files a [`limit()`](#installation-policy). All of it is optional.

## Models

A task defines its input and output. An adapter implements one or more tasks. An installation binds a public alias to one model, adapter, exact destination and enabled tasks. Several aliases can share a protocol, and an unsupported task fails before the handler runs. See [AI examples](../memory/cloud-ai.md). The [extension tests](../../server/core/extensions.test.ts) exercise a custom type, model and object store together through the HTTP API.

The [host compatibility guide](../operate/portability.md) describes the S3 adapter, portable OCR and supported runtime combinations.

## Places, photos, weather and exchange rates

`/v1/world` answers what an app wants to know about the world: suggestions while typing a place, photos of it, its weather, what a sight looks like, exchange rates, and when a flight leaves. [contracts.ts](../../server/world/contracts.ts) describes a source. `GET /v1/world` says which ones this server has, and apps work without any of them. A signed-in account is required. The keys stay on the server, and searches are never logged.

| Source  | Set                                                                   | Notes                                                                                                                                                                                                                                                    |
| ------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cities  | Nothing                                                               | The list from GeoNames is part of the web app and works offline. CC BY 4.0                                                                                                                                                                               |
| Places  | `TUPA_APPLE_TEAM_ID`, `TUPA_APPLE_MAPS_KEY_ID`, `TUPA_APPLE_MAPS_KEY` | Apple Maps Server API. Needs a paid developer account. Only the name, address and position of a chosen place are stored                                                                                                                                  |
| Photos  | `TUPA_UNSPLASH_KEY`                                                   | Pictures load from Unsplash itself, and the photographer is named with links. A new key allows 50 searches an hour                                                                                                                                       |
| Weather | Nothing, or `TUPA_WEATHER=off`                                        | Open-Meteo, free for uses that are not commercial. Days beyond its 16 days of forecast show what the last five years brought. The server rounds positions to 0.1 degrees before it asks. CC BY 4.0                                                       |
| Sights  | Nothing, or `TUPA_LANDMARKS=off`                                      | Wikipedia and Wikimedia Commons. Only when exactly one article within reach has the name of the plan. The server rounds positions to 0.01 degrees. Each picture keeps its author and license                                                             |
| Rates   | Nothing, or `TUPA_RATES=off`                                          | Daily rates of central banks through Frankfurter. Only two currencies and a range of days are sent, never an amount                                                                                                                                      |
| Flights | `TUPA_AERODATABOX_KEY`                                                | AeroDataBox through API.Market. The free plan is for uses that are not commercial and asks for a credit. Only the number and the day are sent                                                                                                            |
| Pages   | Nothing, or `TUPA_PAGES=off`                                          | Fetches a page that someone keeps, and its pictures, from its own site. The site sees the server, never who asked. Addresses inside a private network are refused, also behind a redirect or a name, see [addresses.ts](../../server/world/addresses.ts) |

Maps are drawn on the device in our own style from the free tiles of [OpenFreeMap](https://openfreemap.org), without a key. The device asks for them directly, so OpenFreeMap sees which part of the world someone looks at, never what they keep there. To serve the tiles yourself, change the addresses in [build.ts](../../packages/design/map/build.ts) and run it.

To use another source, return `world: { photos, places, weather, landmarks, rates, flights, pages }` from an [extension](#install-an-extension). Each one replaces the built-in source of that kind.

## Deployment

Add a trusted module next to [the NAS example](../../scripts/start/nas.mjs). Supply a unique ID, version, public description, optional non-secret fields, a pure plan and an apply function. Register the module in [targets.mjs](../../scripts/start/targets.mjs). The CLI derives its targets, accepted fields and JSON discovery from that list. Return the public origin for the shared health and privacy checks. Keep secrets outside the plan.

## Compatibility checks

Run `pnpm check`, `pnpm test`, `node --test scripts/start/start.test.mjs scripts/ops/archive.test.mjs` and `pnpm cloud:roundtrip`. Add tests for missing capabilities, interrupted writes, retries and permission boundaries. Host-specific drivers should also pass the same archive round trip in an isolated installation. Never run the disposable smoke suite against a live account.

## Installation policy

Each installation supplies its own storage and credentials. A zone controls sharing within that installation. See the [isolation tests](../../server/core/extensions.test.ts).

New users get a quota of 1 GiB, and those who joined by an invitation 200 MiB. The administrator is held back only by the storage, as far as its adapter knows a `limit()`: the free space of a local disk less 2 GB, or 9 GB in R2, which stays below the free amount. An S3 store has no such answer, so the operator sets `TUPA_FILES_LIMIT_GB`. Without it the limit is 9 GB for Backblaze B2, and the quota applies to other S3 stores. The optional host policy sets `initialQuotaBytes` for new users instead. It then holds for the administrator too. Existing users retain their quotas. The `authorizeTask` hook can reject a model call based on the task, profile alias and whether the call is remote without seeing the prompt, assets or credentials.

## Local vector index

After configuring a local embedding profile, an operator running the standalone Node host can set `TUPA_VECTOR_INDEX_MIB=128` for a flat, normalized float32 index. The setting is a positive integer budget for cached vector and row ID arrays. Leave it unset for the existing bounded lookup. Do not combine it with a custom `vectorLookup`.

The first search loads the selected zone, model and optional record type in pages. A warm search checks membership and scores the cached vectors by dot product. It can append new parts and rebuilds after removals. The host still rechecks current records, scope and authorization before returning evidence. The cache is process-local. No additional model request or remote database is involved.

This trades CPU and private process memory for coverage beyond the default 2,048 recent fragments. It scores all matching vectors and keeps the best 60 candidates. Work grows linearly with count and dimension. Large scopes that exceed the budget are streamed again on every query. The budget excludes transient allocations, map overhead and overlapping requests. Use a separate indexed adapter for installations where that cost is unacceptable. A changing source during construction can cause a transient unavailable status. Text search remains usable.

### Measure local vector ranking

Run `TUPA_VECTOR_BENCHMARK=1 pnpm test server/runtime/vector-index.test.ts --reporter=verbose`
to load 30,000 deterministic 32-dimensional vectors into disposable SQLite.
The benchmark checks the top 60 against an independent full sort, including
equal scores across blocks, then measures 25 warm queries. Compare on the
same machine and workload. These timings include SQLite version checks and
ranking, excluding model inference, HTTP and indexing. A bounded sorted
candidate list avoids sorting every block of matches. Distance computations
still scale linearly with the size of the selected scope.

### Check retrieval recall and index invalidation

Run `TUPA_VECTOR_RECALL_BENCHMARK=1 pnpm exec vp test server/runtime/vector-recall.test.ts --reporter=verbose`. Seed 851807 creates 100,000 64-dimensional fragments and 20 independent queries sampled from the same topics. The fixture uses a 32 MiB local index and compares the first ten results per query to a separate exhaustive double-precision cosine calculation. It also measures the 2,048-fragment bounded fallback. The smaller default test runs in CI.

One local before-and-after run on the same machine gave these results. The 100k run includes 20 warm queries and the existing dense 30k run includes 25. Times cover lookup and scoring only. Use the commands above for local measurements.

| Workload            | Before p50 / p95 | After p50 / p95 | Recall@10 before / after  |
| ------------------- | ---------------- | --------------- | ------------------------- |
| 100k, 64 dimensions | 49.73 / 52.09 ms | 6.83 / 10.25 ms | 100% / 100%               |
| 30k, 32 dimensions  | 14.05 / 14.72 ms | 1.15 / 1.18 ms  | Exact top 60 in both runs |

The 100k cold build and first query took 558 ms before and 527 ms after. The bounded fallback found 2% of the exhaustive top ten on this particular uniform-age corpus. The default remains bounded. The benchmark measures fragment retrieval, excluding embedding quality, answer quality, authorization, HTTP and writes. It uses multiple fragments of one synthetic record to isolate ranking cost. Results will depend on model dimensions and data distribution.

Only the built-in SQLite adapter uses the optimized cache. On first use it installs connection-local temporary triggers tracking changes for up to 512 recently registered zones. Unchanged queries skip membership scans. Append-only changes validate the prefix, while removal, replacement and counter eviction require rebuilding the affected scope. Rolled-back transactions also roll back the counters. Commits by another SQLite connection invalidate cached membership conservatively through SQLite's data version. A change during scoring discards the result. Other adapters stream matching rows again. No persistent schema changes or permission shortcuts are required.
