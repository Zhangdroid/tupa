# Reproducible multi-app workloads

Generate a new synthetic zone without credentials or network access. Use a fresh directory with an existing, trusted parent. The generator refuses to overwrite a directory.

```sh
node scripts/verify/synthetic-data.mjs ./bench-archive --groups 4500 --seed 42
node scripts/ops/check-integrity.mjs ./bench-archive
node scripts/verify/synthetic-data.mjs ./bench-sync --groups 4500 --seed 42 --format sync
```

Archive mode writes a [standard zone archive](../operate/cloud-archive.md) containing complete envelopes, a manifest and an empty assets directory. Sync mode writes `sync.ndjson`. Each line is an entire JSON body for `POST /v1/sync`, with at most ten creation operations in dependency order. The CLI prints the workload version, options, record count and SHA-256 of the generated NDJSON. The same version, seed, group count and format produce identical bytes. The archive and sync formats have different encodings.

## Replay

Use a **disposable installation and a fresh zone per workload**. Keep fixtures separate from personal zones. The data includes synthetic participant and finance records that require an owner session. The generator does not provision accounts, create bindings, enable policies or issue grants.

- Import the archive using the ordinary archive importer to preserve synthetic creation times and field clocks. The destination supplies its own zone ID.
- To test writes and operation replay, send sync lines in order or stream the same batches from a local Node harness. Successful retries reuse the same operation IDs. The server sets its own creation time and author during sync. Existing IDs are intentional, so do not mix archive and sync runs in a single zone.

```js
import { syntheticBatches } from './scripts/verify/synthetic-data.mjs';

// client is an owner SDK client already pointed at the disposable zone.
for (const batch of syntheticBatches({ groups: 100, seed: 42 })) {
  await client.push(batch.operations);
}
```

A failed sync batch may have a committed prefix. Replay the same batches and confirm the final feed has exactly the expected number of entries. For independent timing runs start with a new zone. Replaying an existing operation exercises idempotency.

## Workload shape

`--groups` defaults to 100 and accepts 1 to 1,000,000. `--seed` defaults to 42 and accepts unsigned 32-bit integers, including zero. Increasing groups preserves the original record prefix. Seeds change the UUID namespace, dates, amounts and labels. Each zone has six shared records and 23 rows per group plus one reversal every seven groups starting with the first. The total is `6 + 23 * groups + ceil(groups / 7)`. For 4,500 groups it is 104,149.

- Three participants rotate through selected and unselected visits, book highlights, purchases, repayments and reversals. The ledger includes EUR and JPY. The first three operation IDs identify writes. Use the corresponding **record IDs** to choose participants for explicit projection tests.
- Each group links a person, place, book, note, trip, booking, event and follow-up task. Notes and visits share a central place. Books share a collection and events share an organizer. This exercises both ordinary links and high fan-out lookups.
- Pairs of people in positions zero and one of each eight groups share a normalized alias. No identity is automatically confirmed. Repeating calendar days and event instants exercise timeline ties.
- There are no real names, secrets, assets, external model requests, grants or private notes. The workload focuses on structured data. It does not measure file extraction, attachment storage or simultaneous writers.

Generation streams rows in bounded chunks. Archive inspection and import still require memory proportional to the record set. Start small and budget disk space before scaling. Record the format, seed, groups, checksum, host, indexing state and whether the run used an empty zone when reporting timings.

## Compare performance over HTTP

On Linux or macOS from the repository root, use Node 24 and Python 3.9+ to exercise a fresh loopback host with AI disabled. The local wrapper builds the input and records the Node process peak resident memory and stopped data directory size. Build the desired revision before each measurement. Change the output filename for the next revision.

```sh
pnpm build
python3 -I -B scripts/verify/local-benchmark.py --groups 100 --seed 42 > before.json
python3 -I -B conformance/benchmark.py --compare before.json after.json --budget 25
```

For a different host, generate the same `sync.ndjson` and copy `conformance/benchmark.py` and `conformance/v1/wire.py` together, preserving their relative paths. Use a fresh [disposable server](../../conformance/v1/README.md) and the same registration and test environment as v1. Only use trusted generated data. Run `python3 -I -B benchmark.py --workload /private/bench-sync/sync.ndjson`. This mode records only HTTP metrics. It creates accounts and persists all writes on the target.

The runner verifies acknowledgments, reads every feed page in sequence, resends up to 100 batches and checks that they cause no additional change. It samples individual records for equality. Throughput is accepted records divided by total time in initial POST calls. Latencies in milliseconds include JSON processing and a fresh connection per request. The runner uses nearest-rank percentiles. It excludes account provisioning and does not wait for indexing to finish. Keep hardware, network, adapter, software settings and host load comparable. The workload file must fit in client memory.

Offline comparison rejects changed workloads, sample counts or missing metrics. An increase above the percentage budget, or a throughput decrease beyond it, gives exit 1 with a list of regressions. Repeat a noisy measurement before attributing a change to code. Invalid input or a failed workload produces no report and a nonzero exit.

For repeated runs, provide a JSON array of reports in each comparison file.
Use the same number of runs per version, alternating their order on the
same machine. Each metric is compared by its median across runs. For example,
the P95 comparison uses the median of the per-run P95 values. Keep the
individual reports to investigate outliers. A change in workload, run count,
sample counts or host metric availability invalidates the comparison.

### Repeat against a pinned host

In a full checkout after `pnpm build`, run the comparison.

```sh
python3 -I -B scripts/verify/local-benchmark.py --groups 100 --compare-pinned > comparison.json
```

The runner builds the reviewed server at `8a0c9e1` with the installed toolchain
and external dependencies. It uses the current workload generator and client
for both versions. The six fresh hosts run sequentially in three pairs, with
the order reversed for the middle pair. The output holds every observation and
the median comparison alongside the single candidate report. Inspect changes
over 25% as warnings, including host contention and variance within the same
version. Invalid workloads and unsuccessful operations fail the run. For a
strict performance gate use the separate `--compare` command on the two arrays
in `runs.before` and `runs.after`.

### SQLite storage, search and sync at scale

Build once with `pnpm build` using Node 24. Run a local smoke test, then
opt in to a million rows on an idle machine.

```sh
node scripts/verify/sqlite-scale.mjs --rows 5000 --samples 2
node scripts/verify/sqlite-scale.mjs --rows 1000000 --samples 3 > scale.json
```

Each run creates a temporary installation bound to loopback. It requires
5,300 bytes per remaining row plus 1 GiB free on the temporary volume,
checked at setup and between batches. No external host or credentials are
accepted. The temporary installation is removed on completion or failure.

The generator uses the migrated SQLite database directly with normal
triggers enabled while the server is stopped. One owner zone contains 100
interleaved custom types with short titles, one change per record, an FTS
index and queued memory jobs. Seed time measures SQL loading, excluding HTTP
validation. Search and sync timings include loopback HTTP and decoding.
Each sample checks ordered results for rare and common prefixes, Unicode
substring matching, first and tail feed pages, and a credential limited to
one type. A real sync edit, retries and deletion check incremental visibility,
idempotence and search invalidation.

The JSON report contains raw milliseconds in execution order, logical file
sizes in bytes after seeding and shutdown, and a peak sampled between seed
batches including the WAL. The local indexer can run during queries. Use
`pendingMemoryJobs` to see how much work remains. Results cover compact
records and the record search endpoint. They do not predict storage after
full memory indexing, large attachments or concurrent traffic.
