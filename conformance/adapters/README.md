# Replay adapter calls independently

Copy this directory outside the implementation. It uses Python 3.9+ and its standard library. The same reviewed JSON files drive any language. No SDK, server, HTTP host or provider account is required. The included Python bridge uses in-memory storage and SQLite with JSON, FTS5, math and RETURNING support.

Run from this directory. Replace the command after `--` with the trusted adapter's test bridge. Use absolute paths to bridge files.

```sh
python3 -I -B test_runner.py
python3 -I -B run.py --suite objects -- python3 -I -B "$PWD/reference.py"
python3 -I -B run.py --suite sqlite -- python3 -I -B "$PWD/reference.py"
```

The bridge must own a fresh disposable store. These calls write and remove objects, create tables and execute SQL. Never connect a production store. The runner starts one trusted local process for the entire suite in a fresh temporary working directory. It inherits only PATH, LANG and SYSTEMROOT when present. The runner does not invoke a shell. The process can access the host with the caller's privileges. Supply no secrets and never execute a bridge supplied by an untrusted app.

## Bridge protocol

Read one UTF-8 JSON object from standard input through EOF. Execute the operations in order, on one instance. Continue after individual operation errors. Write one UTF-8 JSON object to standard output, then exit zero. Use a nonzero exit for a broken bridge. Log nothing to stdout. The following two documents illustrate one call and one result.

```json
{
  "version": 1,
  "protocol": "tupa.sqlite.v1",
  "operations": [{ "method": "all", "args": ["SELECT ? AS sample", 7] }]
}
```

```json
{
  "version": 1,
  "protocol": "tupa.sqlite.v1",
  "results": [{ "ok": true, "value": [{ "sample": 7 }] }]
}
```

- Return exactly one result per operation in the original order. Use `{"ok":false}` for an operation that raised an error. A successful operation with no value returns `{"ok":true,"value":null}`. Never include exception text.
- In [objects.json](objects.json) the protocol is `tupa.objects.v1`. Methods are `put(key, bytes)`, `get(key)` and `delete(key)`. Binary values in both directions use standard padded Base64. Preserve opaque keys exactly. Empty bytes encode as an empty string. A missing object reads as null. Missing deletes succeed.
- In [sqlite.json](sqlite.json) the protocol is `tupa.sqlite.v1`. Each `run(sql, ...args)` returns an affected row count. Each `all(sql, ...args)` returns rows as objects. `batch(statements)` receives one array of arrays, each containing SQL followed by positional bindings. Commit all statements in order or roll back the complete batch. Enable foreign keys.
- The runner sends no expected answers. The local JSON fixtures contain `cases` with stable IDs, method, args and expected result. Comparison is exact for types, keys, values and array order. Equivalent JSON numbers compare equally. Booleans remain distinct. The runner rejects duplicate object keys, missing or extra results, extra envelope fields, failed processes, replies over 2 MiB and runs over 30 seconds.

## Interpret the result

Exit zero means every case passed. Stdout reports version, protocol, SHA-256 of the exact suite file, success, passed IDs and failed IDs. An unusable process or reply fails all cases with `bridge_failed`. Provider output stays out of reports. Use the same runner revision and exact fixture bytes on both adapters. Check matching protocol, suite digest and full case list. Retain known-good reports before a rewrite.

The object cases exercise complete bytes, empty values, missing paths, independent zone and upload keys, replacement, retries and repeated deletion. They do not test optional streaming, fault injection, crash durability, simultaneous writers or provider access policies. The metadata cases exercise parameter binding, Unicode, nulls, counts, foreign keys, trigger effects, ordered commit, rollback, recovery, JSON, search prefixes and math. They do not install product migrations, exercise concurrent connections or certify every SQL query. Run host-specific migration and recovery checks as well as the separate public HTTP/MCP contract. A successful test of the reference bridge verifies the test harness only.

## Model tasks and exact vector search

Run a trusted, network-free bridge with the same envelope. These two protocol names describe test fixtures only. For the built-in profiles, run the commands from the repository root.

```sh
for suite in tasks vectors; do
  python3 -I -B conformance/adapters/run.py --suite "$suite" -- node "$PWD/scripts/verify/retrieval-bridge.mjs"
done
```

- `tupa.task-test.v1` simulates the version 1 `task-http` transport. Args are input, simulated HTTP status, and simulated JSON response. Use the synthetic model alias `fixture` and record the outbound JSON bodies in `requests`. Return these with the validated `value`. Invalid input, rejected requests and invalid results fail that operation. Do not contact a provider. These checks exercise serialization and validation only.
- `tupa.vector-test.v1` checks a small exact cosine search. Start empty. Assign parts 1, 2, ... to additions in order. Deletions apply to a zone and record ID. Return part numbers in descending similarity order above 0.28 with ties by descending part number. Exclude zero vectors and filter by zone, model and optional type before ranking. A complete result has `truncated: false`. Additions and removals return null. The same process handles all queries so an index can be warm. This fixture checks invalidation, scope and ranking, without establishing recall for approximate indexes.
