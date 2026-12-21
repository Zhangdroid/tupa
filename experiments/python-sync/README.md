# Python sync experiment

Run `python3 -I -B experiments/python-sync/check.py` with Python 3.9+ from a checkout.
The standard-library HTTP service in `service.py` uses a loopback port, two
temporary test identities and in-memory state. It imports no Tupa code.
The runner provisions test identities directly, then uses the same v1 client
and 18 unmodified HTTP cases also run against the shipping servers. Two
additional checks cover cross-account access and the shared 4,104-operation
[replay scenario](../../docs/sync-simulation.md).

The [portable protocol](../../conformance/v1/PROTOCOL.md) describes the subset.
The experiment covers per-zone operation receipts, field clocks, tombstones,
guarded writes, partial batch replay, concurrent callers, stable pagination
of the sync feed and preservation of opaque fields. It serializes requests
under one lock. Restarting discards everything. The service uses simplified
record validation and owner-only scopes. It has no login service, persistent
storage, guest access, app grants, production resource controls, media or
financial validation. Do not expose it, deploy it or send it personal data.

Run the complete [v1 suite](../../conformance/v1/README.md) against an actual
replacement before considering migration. Passing this profile demonstrates
that a different implementation can exercise the same wire tests. It does
not establish full compatibility.
