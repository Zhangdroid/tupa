# What an adapter must guarantee

Tupa owns its data formats and access rules. A deployment supplies implementations. There is no global provider registry and no executable code is loaded from records, account input or HTTP requests.

| Concern    | Stable contract                                                          | Extension point                                                |
| ---------- | ------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Record     | [Envelope, clocks and payload](../packages/schemas/src/index.ts)         | [Per-installation catalog](../packages/schemas/src/catalog.ts) |
| Inference  | [Versioned profile and invocation](../packages/schemas/src/inference.ts) | [Task and model adapter](../server/ai/contracts.ts)            |
| Metadata   | Ordered, atomic SQLite operations                                        | [MetadataAdapter](../server/storage/contracts.ts)              |
| Files      | Get, put and delete complete bytes by opaque key                         | [ObjectAdapter](../server/storage/contracts.ts)                |
| Deployment | Describe, plan, apply and verify                                         | [Setup registry](../scripts/start/registry.mjs)                |

## Install an extension

In Node.js set `TUPA_EXTENSION` to a trusted local ES module. The host calls its default export once, with `z`, `defineTask` and `chatTask`. Return a version 1 [extension](../server/core/extensions.ts) containing just the capabilities you want to replace. An extension runs with the server's privileges. Review it before installation. It is not a sandbox.

```sh
TUPA_EXTENSION=./examples/reading.mjs pnpm cloud:dev
```

Workers use the same extension shape. In a custom Worker entry point, import `createWorker` from [runtime/worker.ts](../server/runtime/worker.ts) and export `createWorker(env => ({ version: 1, ... }))`. Bundle trusted code at build time. The Worker can supply bindings directly. No remote plugin loader is required.

## Records

The server owns IDs, zones, field clocks, authorship and deletion state. Clients supply a type and payload. The [weather example](../examples/reading.mjs) adds `weather.reading` without a SQL migration. Create, patch, sync, import and restore pass through the same validation path. Get `/v1/schemas` to discover installed types and `/v1/schemas/weather.reading` to inspect its JSON Schema. Domain checks such as relationship endpoints, asset availability and permissions still run on the server.

Reserve `tupa.*` for built-ins. Registered types validate their own payloads. Unregistered namespaced types remain readable and can carry opaque JSON for compatibility. Install the same definitions on a destination before restoring if custom validation is required. Prefer additive fields. A breaking envelope change needs a versioned reader, migration and replay tests.

## Storage

Compare an adapter with the [portable cases](../conformance/adapters/README.md) before connecting it to a host. The bridge runs trusted synthetic operations, including SQL, in a disposable directory. It creates local SQLite and disk stores or starts local D1 and R2 emulation with a temporary configuration. It never opens an installation or a remote bucket. A metadata `run` result counts only direct DML effects. For D1 this requires reading SQLite's `changes()` in the same batch, adding one statement per `run`. Trigger writes are checked separately.

```sh
for host in node workers; do
  for suite in sqlite objects; do
    python3 -I -B conformance/adapters/run.py --suite "$suite" -- node "$PWD/scripts/adapter-bridge.mjs" "$host"
  done
done
```

[Node](../server/storage/local.ts) selects SQLite plus disk. [Workers](../server/storage/cloudflare.ts) selects D1 plus R2. The host wires metadata and files independently. A NAS can keep a local database and implement `objects()` with its own object client. Changing where the host runs does not require changing the data format.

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

This sketch assumes a client supplied by the operator. Preserve every key exactly, including zone and temporary-upload prefixes. A missing object returns null. An inaccessible object raises an error. A successful write must be fully readable. Deletion is idempotent. The server handles checksums, grants, quotas and download authorization. Never expose a provider URL as an implicit public download. Changing an adapter does not transfer existing files. Restore an archive or copy and verify objects before cutover.

The metadata protocol is deliberately narrower. Version 1 needs SQLite-compatible SQL, positional bindings, foreign keys, JSON, FTS5, math functions, RETURNING and transactional triggers. The driver must apply [migrations](../server/storage/migrations), return affected-row counts, and roll back a whole batch on failure. The record and its change event commit together. PostgreSQL or a document database would need a separate repository implementation and transaction tests. Swapping a connection string is insufficient.

## Models

A task defines its input and output. An adapter implements one or more tasks. An installation binds a public alias to one model, adapter, exact destination and enabled tasks. Several aliases can share a protocol, and an unsupported task fails before the handler runs. See [AI examples](cloud-ai.md). The [extension tests](../server/core/extensions.test.ts) exercise a custom type, model and object store together through the HTTP API.

The [host compatibility guide](portability.md) describes the S3 adapter, portable OCR and supported runtime combinations.

## Deployment

Add a trusted module next to [the NAS example](../scripts/start/nas.mjs). Supply a unique ID, version, public description, optional non-secret fields, a pure plan and an apply function. Register the module in [targets.mjs](../scripts/start/targets.mjs). The CLI derives its targets, accepted fields and JSON discovery from that list. Return the public origin for the shared health and privacy checks. Keep secrets outside the plan.

## Compatibility checks

Run `pnpm check`, `pnpm test`, `node --test scripts/start.test.mjs scripts/archive.test.mjs` and `pnpm cloud:roundtrip`. Add tests for missing capabilities, interrupted writes, retries and permission boundaries. Host-specific drivers should also pass the same archive round trip in an isolated installation. Never run the disposable smoke suite against a live account.

## Installation policy

Each installation supplies its own storage and credentials. A zone controls sharing within that installation. See the [isolation tests](../server/core/extensions.test.ts).

The optional host policy sets `initialQuotaBytes` for new users (default 1 GiB). Existing users retain their quotas. The `authorizeTask` hook can reject a model call based on the task, profile alias and whether the call is remote without seeing the prompt, assets or credentials.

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
