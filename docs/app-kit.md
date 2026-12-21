# Start a backend integration

Use the repository checkout with Node and pnpm. The generator writes local source files only. It never contacts a host, registers a client or grants access.

```sh
pnpm build
node scripts/tupa.mjs app init ../library example.library tupa.book tupa.note example.library.review
node scripts/tupa.mjs app check ../library
```

Choose a fresh output directory with an existing parent and an app ID in your own namespace. The generator refuses an existing destination. The first version supports [collections](collections.md), books, bookmarks, notes, tasks, places, people, organizations, contacts, events, reminders, reservations and trips. Extension types must start with the app ID followed by a dot. Attachments, financial records and relations need their own prerequisite fixtures.

- Review `manifest.json` with the [manifest guide](app-manifests.md). The initial request list is empty. The manifest cannot restrict the power of an existing credential.
- `schemas.json` describes the wire payloads at generation time. Extension payloads are open JSON objects until you supply domain validation. The check compares the snapshot with the installed catalog and validates the local examples. It does not execute generated code.
- `domain.ts` is a typed adapter for an existing SQLite [OfflineReplica](offline.md). Consume it in a TypeScript workspace with `@tupa/sdk` and `@tupa/schemas`. Initialize the replica with the user's selected zone, storage and sync provider. Keep app-specific logic in your code.
- Add synthetic domain examples in `examples.json` and independent assertions in `test_app.py`. Keep the generated Python test, `tupa_client.py` and `wire.py` together. Regenerate into a separate directory to review changes when upgrading.

## Run a local sandbox

After building, run `node scripts/tupa.mjs app sandbox ../library` with Python 3.9+ available as `python3`. Use synthetic examples. This command validates the selected starter's manifest, schemas and examples. It starts a private test instance on an OS-assigned IPv4 loopback port with fresh temporary storage, closed registration and AI disabled. It creates test accounts and exercises both raw HTTP and the Python client. Exit 0 reports success. Each invocation starts from scratch and removes the temporary instance on completion. A forced termination can leave test data in temporary storage.

The sandbox accepts no host, credentials or deployment options. It runs only the trusted checkout's client and test templates. It never executes Python, TypeScript or environment settings supplied by the starter. To test modified client code or additional assertions, review them first and run the portable test separately on a fresh disposable target. A temporary server is a testing convenience. It provides no isolation for executing untrusted programs.

## Use the standalone Python client

Copy `tupa_client.py` into a Python 3.9+ project. It depends only on the standard library. Supply an HTTPS origin or a loopback HTTP origin, an existing account or zone-scoped record credential, an explicit zone ID and the types your application handles. Keep credentials outside source files and logs. Client-side type filtering cannot narrow the authority of a credential. Do not distribute account credentials to untrusted apps or AI agents.

```python
from tupa_client import TupaClient, new_id

client = TupaClient(origin, token, zone_id, ["tupa.note"])
record_id, create_op = new_id(), new_id()
original = client.create("tupa.note", {"title": "Reading", "content": "Chapter one"},
                         record_id=record_id, op=create_op)
page = client.page("tupa.note", limit=20)
edit_op = new_id()
changed = client.update(original, {"content": "Chapter two"},
                        op=edit_op, expected_op=create_op)
```

Call `client.get(record_id)` to read the latest record. Use `offset=page["next"]` for subsequent pages until the offset is null. If the user confirms deletion, `client.delete(changed, op=new_id(), expected_op=edit_op)` writes a tombstone.

Persist IDs, input and intent before writing. On a lost response retry the identical request with the same IDs. An acknowledgment can describe a historical revision. Refresh the live record if freshness matters. Updates and deletes use the supplied record's HLC and optionally its last known operation ID for conflict detection. On `TupaError` with `status == 409`, re-read and reconcile before making another edit. Status 0 means transport or response validation failed. The client does not sign in, refresh tokens or retry automatically. It is an online adapter for scripts. The TypeScript starter uses SQLite for offline application edits.

## Run the portable test

Use a new disposable installation with closed registration and no real delivery or inference. Inject the unused bootstrap secret privately as `TUPA_TEST_BOOTSTRAP`. This consumes setup, creates two accounts and writes synthetic data. Destroy the disposable instance afterwards.

```sh
cd ../library
TUPA_DISPOSABLE=1 TUPA_TEST_URL=http://127.0.0.1:8787 python3 -I -B test_app.py
```

The test uses only Python's standard library and the public HTTP protocol. It checks each example through creation, read, denial to the second account and deletion. Run it alongside the [frozen backend contract](../conformance/v1/README.md) on separate fresh targets.

## Review schema evolution

Build the updated checkout first. Keep the original starter's `schemas.json` alongside its manifest and synthetic examples. You can compare against the installed catalog or another generated starter with the same app ID.

```sh
node scripts/tupa.mjs app plan ../library
node scripts/tupa.mjs app plan ../library ../next-library
node scripts/tupa.mjs app stage ../library ../candidate-metadata
node scripts/tupa.mjs app check ../candidate-metadata
```

`plan` reads JSON only. The optional second starter must pass the current `app check`. The JSON report shows structural changes by type and payload path, old examples rejected by the current catalog, and additions or removals in requested access. An array item uses `/*` and property names use JSON Pointer escaping. An access change requires a fresh user decision. The commands never issue or change grants.

- `unchanged` means the stored schema snapshot matches and the old synthetic examples validate. Compare your own generated code and tests separately.
- `review` covers optional fields, relaxed requirements, additional types, reordered snapshots and permission changes. Check for collisions with existing extension fields. Older strict readers may reject additional properties.
- `migration_required` exits with code 2. Removed fields or types, new required fields, changed version numbers or validation constraints, and invalid old examples stop staging. Even a compatible constraint change can require manual review. Invalid inputs and file errors exit with code 1.

`stage` always uses the installed catalog and original manifest. It writes only `manifest.json`, `schemas.json`, `examples.json` and `upgrade-report.json` in a fresh directory outside the source tree. Check the candidate and review its diff before adopting it. Preserve your domain code, test assertions and unsynced edits. Regenerate a separate starter with `init` to compare code templates.

The pure TypeScript `compareSchemas(previous, candidate)` helper in `@tupa/schemas/evolution` accepts two snapshot arrays. It performs conservative structural comparison without executing scripts or resolving external references. JSON Schema omits some runtime validations, server permission checks and extension behavior. Keep the old wire examples, exercise the application contract on a disposable new server, and test migrations against copies of real data before changing a live application. These tools do not migrate records, local SQLite state or pending operations.

New starters include `release.json` with an initial example release of `0.1.0`. Set the real release before distribution. Use [lifecycle planning](app-manifests.md#plan-an-app-release-locally) for local installation, version changes and removal. Older starters without release metadata still support the existing schema commands. Staging never chooses or changes an app release number.
