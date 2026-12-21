# Start a backend integration

Use the repository checkout with Node and pnpm. This tool generates local source files only. It never contacts a host, registers a client or grants access.

```sh
pnpm build
node scripts/tupa.mjs app init ../library example.library tupa.book tupa.note example.library.review
node scripts/tupa.mjs app check ../library
```

Choose a fresh output directory with an existing parent and an app ID in your own namespace. The generator refuses an existing destination. The first version supports [collections](collections.md), books, bookmarks, notes, tasks, places, people, organizations, contacts, events, reminders, reservations and trips. Extension types must start with the app ID followed by a dot. Attachments, financial records and relations need their own prerequisite fixtures.

- Review `manifest.json` with the [manifest guide](app-manifests.md). The initial request list is empty. The manifest cannot restrict the power of an existing credential.
- `schemas.json` describes the wire payloads at generation time. Extension payloads are open JSON objects until you supply domain validation. The check compares the snapshot with the installed catalog and validates the local examples. It does not execute generated code.
- `domain.ts` is a typed adapter for an existing SQLite [OfflineReplica](offline.md). Consume it in a TypeScript workspace with `@tupa/sdk` and `@tupa/schemas`. Initialize the replica with the user's selected zone, storage and sync provider. Keep app-specific logic in your code.
- Add synthetic domain examples in `examples.json` and independent assertions in `test_app.py`. Keep the generated Python test and `wire.py` together. Regenerate into a separate directory to review changes when upgrading.

## Run the portable test

Use a new disposable installation with closed registration and no real delivery or inference. Inject the unused bootstrap secret privately as `TUPA_TEST_BOOTSTRAP`. This consumes setup, creates two accounts and writes synthetic data. Destroy the disposable instance afterwards.

```sh
cd ../library
TUPA_DISPOSABLE=1 TUPA_TEST_URL=http://127.0.0.1:8787 python3 -I -B test_app.py
```

The test uses only Python's standard library and the public HTTP protocol. It checks each example through creation, read, denial to the second account and deletion. Run it alongside the [frozen backend contract](../conformance/v1/README.md) on separate fresh targets.
