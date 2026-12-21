# Comparing backend implementations across releases

Copy `conformance/matrix.py` anywhere with Python 3.9+ and use the standard library
only. The command works offline on saved reports. It does not start a backend,
execute archived code, import Tupa or need credentials. Any implementation with
the corresponding HTTP contract can be tested.

## Collect matching pairs

For each supported release, run its own [wire suite](../../conformance/v1/README.md)
on fresh disposable deployments of the reference and replacement. Keep their
fixture settings and scale identical. Save stdout as JSON and diagnostics separately.
Each run writes data, so allocate a separate installation even for a rerun.
When a server fails, keep any resulting JSON and continue collecting other pairs.

A reviewed, frozen v1 ZIP from `scripts/verify/freeze-contract.py` can supply the unscaled
reference. Run that same release's suite against the replacement. Only execute a
suite from a trusted source. The comparison checks the ZIP's suite fingerprint
against its embedded report but does not authenticate the release or the report.

```sh
python3 -I -B conformance/matrix.py \
  --pair previous previous-v1.zip previous-on-replacement.json \
  --pair current current-reference.json current-on-replacement.json \
  --format markdown > compatibility.md
```

Pairs are independent. Each accepts a unique public label, a baseline JSON or
frozen v1 ZIP, and a candidate JSON. Both reports must use the same integer
protocol, suite fingerprint and scale within a pair. The baseline must be a
successful nonempty run. Matching requires exactly its passing case IDs and
a successful candidate. Failures, missing cases and extra IDs are listed separately.

Fault totals cover `test_sync_faults.` by default. Repeat `--fault-prefix` to add
other public case prefixes. Older suites with no matching cases show `n/a`.
Use `--require-faults` to fail any pair with no such coverage.

## Compare measurements

Frozen bundles intentionally omit measurements. For performance, collect two
JSON reports with the same `run.py --scale N`, positive N, comparable hardware,
and matching storage and search configuration. Repeat noisy runs before setting
a budget. No budget is enforced by default.

```sh
python3 -I -B conformance/matrix.py \
  --pair scale1000 reference-1000.json candidate-1000.json \
  --require-faults --max-slowdown-percent 25 --max-quality-drop 0.05 \
  > measurements.json
```

The example allows up to 25% growth in each of `cityP95Ms` and `writeAndIndexMs`,
and up to 0.05 absolute loss in each English and Chinese `recallAt10` and
`returnedPrecisionAt10` value. A threshold applies to every pair in the invocation.
Missing required observations or a zero timing baseline fail the corresponding
gate. Deltas are candidate minus baseline. Relative changes use the baseline.

The default JSON output contains `version`, `ok`, `settings` and one row per pair.
Rows are `passed`, `failed`, `incomparable` or `invalid`. A missing or malformed
input leaves other rows available. Exit status is 0 when all pass, 1 for any
unsuccessful pair, or 2 for invalid command arguments. Only publish reports using
public labels and case IDs. The tool omits input paths and unknown metadata.
Run `python3 -I -B conformance/test_matrix.py` to exercise the standalone CLI.

## Replay the four release baselines

Run `pnpm build` then `python3 -I -B scripts/verify/contract-history.py` in a full
checkout. The 71, 99, 126 and 142 case suites each run against a separate disposable
installation. These checks cover older callers that cannot adopt new routes,
including the original trip, grant and projection contracts. They do not use
live credentials. For a replacement backend, extract the frozen release ZIP
and follow the [portable test instructions](../../conformance/v1/README.md) instead.

## Exercise the mixed S3 adapter

Run `node scripts/verify/roundtrip.mjs --conformance --s3` to compare a fresh standalone
Node service with a local Worker using emulated D1 and a disposable in-memory
S3 endpoint. The runner also requires actual PUT, GET and DELETE requests at the
fixture. No cloud credentials or existing account are required. The fixture
checks the authorization header prefix, not full signature verification,
bucket policies or production behavior. Keep the separate archive round trip
with `node scripts/verify/roundtrip.mjs --s3` for restore coverage.
