# Inspect and copy private projection annotations

Use the owner's [ProjectionAnnotations companion](personal-views.md) and the owner's regular Personal SQLite replica. Only process the selected account on its trusted host. Synchronize that replica first if possible. An inspection includes local pending changes and only knows about remote Personal changes already pulled. It never syncs, deletes notes or repairs associations automatically.

```ts
const checks = await notes.health();
const detached = checks.filter((row) => row.state === 'detached');
const previous = await notes.health(previousGrant.scope);
```

Each status contains a Personal note ID, local update clock, pending flag, opaque scope and one of these states. Keep even this metadata private.

| State          | Meaning                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| attached       | The authorized entry and its revision still match.                                                                                              |
| changed        | The key still exists. Use the existing inspect and reaffirm flow after reviewing the changed source.                                            |
| detached       | The current verified snapshot lacks the key. A source may have been withdrawn, deleted or replaced.                                             |
| previous-scope | The owner supplied a previous scope for this same host, account, Personal zone, application and purpose. The old grant's visibility is unknown. |

Inspection requires a freshly authorized destination. An unavailable grant or network failure throws. Never treat an unavailable snapshot as evidence that every note is detached. A previous scope narrows the owner's local note search. It cannot retrieve old projection data. Legacy unscoped notes, deleted notes and other namespaces are excluded. The helper cannot discover previous scopes by label or inspect another host's Personal zone.

## Review one copy

The user chooses one detached or previous-scope note from the report and a specific entry from the current authorized view. The client should display the selected private note in its own Personal editor and the selected destination before requesting approval. Avoid guessing from a date, title or amount.

```ts
const preview = await notes.previewCopy(selectedNote, selectedDestination);
// Only inside the explicit user approval handler for this preview
const result = await notes.copy(preview, { confirm: true, fingerprint: preview.fingerprint });
```

The preview omits annotation values. Confirmation refreshes the destination, rechecks the source snapshot and enqueues a new Personal note with the selected current revision. Retrying the same approved preview on this replica returns the same ID and `created: false`. The local transaction keeps the original and any pending edits intact. A changed source, destination revision or grant requires a new review. A same-scope source that reappears blocks the copy. A previous-scope copy does not establish that the old source was removed.

Sync normally after review. A separate device can have changes the local replica has not seen. Coordinate edits and inspect sync conflicts. The service only receives ordinary private Personal records. No cross-host transfer, export of private text or automatic rebinding is provided.
