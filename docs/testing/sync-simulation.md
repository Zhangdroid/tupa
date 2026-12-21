# Long-running sync simulations

## Portable wire test

Use a trusted, fixed copy of the [v1 conformance directory](../../conformance/v1/README.md).
Its Python standard-library runner works against a backend in any language.
The normal suite includes a 104-operation scenario and a pinned trace digest.
Use the standalone command below for a longer test on each implementation.

Prepare a **fresh disposable installation** for every invocation. Follow the
same isolation, registration and secret injection steps as for `run.py`.
The command requires `TUPA_DISPOSABLE=1`, a loopback HTTP or HTTPS
`TUPA_TEST_URL` and a private `TUPA_TEST_BOOTSTRAP`. It consumes first setup
and permanently writes synthetic accounts, records and feed history. Disable
external services and never run it against real user data.

```sh
python3 -I -B conformance/v1/sync_scenario.py --seed 1729 --rounds 512
```

A run starts with eight tasks. Each round submits eight edits from a seeded
schedule of five writers with block delays of up to 32 rounds. The workload
includes Unicode values, overwrites, field removals, tombstones and restores.
It injects rejected operations midway through batches, discards successful
responses and replays earlier operations after later edits. Reads retry the
same cursor and vary page sizes. The oracle computes the highest clock per
field, checks every receipt and feed event, and verifies all final records and
an empty tail. The client drains the feed periodically to bound its memory.

Use the same directory, seed and round count for both implementations. Both
commands must exit successfully. Compare `events`, `partialFailures` and
`traceSha256` in the JSON results. The digest covers the checked sequence of
synthetic values, field clocks, IDs, deletion flags and schema versions. It
excludes account IDs, zone IDs, wall-clock timestamps and noncontiguous feed
sequence numbers. The example produces 4,104 events, 128 partial failures and
the digest `e54737a8ef9cf3881ac2bfe63d9f9ed51ee2039b36a709eb6e3e8117b38f5720`.

Defaults are seed 1729 and 256 rounds. Seeds range from 1 to 2,147,483,646.
Choose 1 to 10,000 rounds according to disposable storage and runtime budgets.
A setup failure can exit before producing JSON. Treat missing, incomplete or
failed reports as failures. This report is independent of the full-suite
reports used by the [compatibility matrix](compatibility-matrix.md).

## Durable SDK simulation

Run `pnpm test server/records/sync-stress.test.ts` to exercise actual local
SQLite replicas. The long scenario repeatedly closes and reopens three local
databases. Sixteen cycles of independent editing, device clock rollback,
persisted holds, dropped acknowledgements and changing reconnection order
produce 984 operations including initial records. Every replica must agree
with both the final cloud feed and a separately replayed operation model.
These tests simulate faults. They do not measure battery usage or prove native
background scheduler behavior.

## Repeat on both bundled hosts

Run `node scripts/verify/roundtrip.mjs --sync-soak` from a trusted checkout to create
disposable Node and local Workers installations and run the 512-round scenario
against both. This command checks the case counts and pinned digest independently
on each host. It does not need a personal server or cloud account.

## Mixing client generations on one host

The portable [mixed-client cases](../../conformance/v1/test_mixed_clients.py)
run as part of the standard v1 suite against a fresh installation. Two login
sessions share a zone. One sends the historical queue shape, including empty
patches and field removals. The other sends conditional edits with both
`expected` and `expectedOp`. They read the same feed with different page sizes.

The cases check preservation of nested reminder data unknown to the earlier
writer, stale conditional edits after a lower-clock update, stable receipts
across deletion and restoration, refusal of unsupported schema versions,
and the strict record envelope consumed by earlier readers. A response to a
replayed operation can predate another device's edit. Confirm against the
feed before updating the local view.

### Historical SDK and SQLite upgrade drill

Run the following from a trusted checkout with workspace dependencies installed
and Git object `a73d295214928c8e90732465842aca944ed9b8d4` available locally.
A shallow clone without that object cannot run this check.

```sh
node scripts/verify/mixed-sdk.mjs
```

The script builds the historical client, offline replica and schemas from
fixed Git paths using the current build tools and installed Zod. It runs both
SDKs against the current in-process app and a disposable SQLite store. It
does not fetch historical dependencies or use a live host. The portable HTTP
suite remains independent of this implementation drill.

1. Two devices edit different fields on one reminder. Both retain the new
   structured reminder data and the old client's changed title.
2. The earlier SDK cannot parse a newly reserved type such as `tupa.book`.
   Its pull fails and the entire page rolls back. Both unsent note operations
   and the previous cursor must survive. Upgrade before sending new built-in
   types to zones with older readers. Never skip a failed page to force progress.
3. After closing the old client, the current one opens its exact database
   and attempts both edits. The test drops the successful response, reopens
   the file, and checks identical operation IDs, clocks and receipts, exactly
   two committed note events and final convergence with the second device.

This exercises a one-way upgrade. Avoid downgrading or sharing a live database
with an unupgraded client. Older clients cannot enforce newer local access
locks after revocation. Independently gate the database, files and credentials
in the host app. Stop display and sync when access is lost. Preserve unsent
edits under the original protected scope for review. Server revocation cannot
erase an offline copy or force an old client to lock it.
