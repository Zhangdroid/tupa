# Check relationships before restoring an archive

Run this read-only check from a local checkout with workspace dependencies installed. Give it a complete [zone archive](cloud-archive.md). It never opens a live database, contacts a server, repairs data or writes a report to disk.

```sh
node scripts/ops/check-integrity.mjs /private/path/to/zone-archive
```

The tool verifies the archive first, including the record checksum, assets, zone and basic reference checks. It then uses the same TypeScript schemas as the backend. Local esbuild bundles the checker in memory. Only repository code is compiled.

| Exit | Meaning                                                                                                                                   |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | No errors. Inspect any warnings.                                                                                                          |
| 1    | The archive passed basic verification but the record set has integrity errors.                                                            |
| 2    | The check could not run or basic archive verification failed. Check dependencies and run `node scripts/ops/archive.mjs verify DIRECTORY`. |

The JSON report includes counts and the first 100 findings. Each finding identifies a one-based line of `records.ndjson`, severity and code. No titles, identifiers, source strings, amounts or payloads are included. Counts can still be private. Keep the archive and report on the owner's device.

- `invalid_record`, `mixed_zones`, `duplicate_id` and `duplicate_source` cover envelopes, payloads and uniqueness. Source uniqueness includes tombstones and is scoped by record type.
- `invalid_relation` and `invalid_linked_fact` check endpoint types and direction for built-in entity, business, collection and selected-fact links. App-specific relationship names retain generic endpoint checks.
- `invalid_duplicate` flags an inconsistent confirmation shape, canonical order or source. `outdated_duplicate` warns that an endpoint clock changed. Archives lack the full operation history needed to prove an old confirmation is current.
- `invalid_folder` and `folder_cycle` check live file and folder ancestry. `hidden_endpoint` warns about a live link to a tombstone. Restoring that endpoint can make the link visible again.
- `missing_participant` checks live purchase participants. `inconsistent_settlement` marks a purchase group with invalid repayment direction, aggregate amount, currency, cancellation or missing purchase. Check all transfers for that purchase. A cancelled transfer and its reversal must agree even if their net effect is zero.

Applications can call `inspectZone(records)` from `@tupa/schemas/integrity` on a complete, reconciled single-zone snapshot. Supply one latest envelope per ID, including tombstones. That function skips archive bytes and asset verification. Partial sync pages, projection entries and filtered exports cannot establish integrity. A successful check cannot prove the authenticity of data or verify host-specific extensions, active grants or detached private annotations. Use [annotation inspection](../access/annotation-migration.md) with live authorization for those private associations.
