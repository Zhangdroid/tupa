# Minimal Python server

A small in-memory server that implements only records and sync. It exists to
test the tests: if a second server written from the protocol alone passes the
same cases, those cases describe the protocol and not our TypeScript code. It
is not part of the product.

Run `python3 -I -B conformance/minimal-server/check.py` with Python 3.9+ from a checkout.
The standard-library HTTP service in `server.py` uses a loopback port, two
temporary test identities and in-memory state. It imports no Tupa code.
The runner provisions test identities directly, then uses the same v1 client
and 19 unmodified HTTP cases also run against the shipping servers. Two
additional checks cover cross-account access and the shared 4,104-operation
[replay scenario](../../docs/testing/sync-simulation.md).

The [portable protocol](../v1/PROTOCOL.md) describes the subset.
It covers per-zone operation receipts, field clocks, tombstones,
guarded writes, partial batch replay, concurrent callers, stable pagination
of the sync feed, per-event checkpoints, the owner directory snapshot and preservation of opaque fields. It serializes requests
under one lock. Restarting discards everything. The service uses simplified
record validation and owner-only scopes. It has no login service, persistent
storage, guest access, app grants, production resource controls, media or
financial validation. Do not expose it, deploy it or send it personal data.

Run the complete [v1 suite](../v1/README.md) against an actual
replacement before considering migration. Passing this profile demonstrates
that a different implementation can exercise the same wire tests. It does
not establish full compatibility.
