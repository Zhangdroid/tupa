# Review a new record suggested by AI

Use a trusted owner client for this workflow. Keep all account credentials and confirmation controls outside the model. A new draft exists only in the client before approval. The proposal credential for [edits to existing records](proposals.md) still cannot create records.

## Preview and decide

Set the owner client's selected zone. Supply only `type` and `payload` from the model. The SDK reads the authenticated account identity, validates the suggestion and prepares a preview with fresh UUIDv7 record and operation IDs. It writes nothing. This initial version accepts notes, tasks, and scheduled Trip events or bookings. It rejects unknown fields, financial actions, arbitrary relationships, source identifiers, attachments and incomplete or inverted schedules.

```ts
const plan = await owner.previewDraft({
  type: 'tupa.event',
  payload: {
    title: 'Visit the museum',
    start: '2027-01-02T11:00:00+09:00',
    itineraryV1: { kind: 'visit', timeZone: 'Asia/Tokyo' },
  },
});
```

Show the owner the host, account, destination zone, its audience and every field in `plan.draft`. Content written to a shared zone can reach every member and be retained in history. The client must render suggestions as untrusted text. To reject, discard the preview. If anything changes, prepare and review a fresh preview.

Only after the user explicitly approves creation, pass the fingerprint from the displayed preview.

```ts
const record = await owner.approveDraft(plan, {
  confirm: true,
  action: 'create',
  fingerprint: plan.fingerprint,
});
```

The fingerprint detects accidental changes. It does not authenticate a client or replace the confirmation UI. The SDK rechecks the account and selected zone and uses the normal create-only records endpoint. A trusted application with an owner session already has ordinary write access. This workflow grants no such access to an agent. It never contacts a vendor or creates an external reservation.

## Link a private source separately

For a created event, the owner can select one existing [evidence grant](../access/app-grants.md) and a specific approved source from another owned zone. Only the event type supports this link among the accepted draft types. The source cannot specify its own destination. Use the already reviewed creation plan.

```ts
import { previewDraftSource } from '@tupa/sdk';

const link = await previewDraftSource(plan, { grantId, ref });
```

Show the source, grant, revision and destination. After the owner separately confirms the link, call the following method.

```ts
const pointer = await owner.approveDraftSource(link, {
  confirm: true,
  action: 'link',
  fingerprint: link.fingerprint,
});
```

This uses `POST /v1/me/entity-references` with the optional `expectedTargetOp` set to the creation operation. The server checks it at insertion alongside the existing source revision, live grant, owner and target. A changed destination or source blocks linking. No new grant is issued. The source pointer and evidence stay outside the shared record and change feed. Review the draft text itself for unintended disclosure. Linking is a separate action. A failed link leaves the previously approved record intact. To remove just the link after confirmation, call `owner.removeEntityReference(pointer.id)`.

## Retry or undo

Keep the exact preview and approved decision privately until acknowledged. If a response is lost, repeat that action with the same preview. Regenerating a preview creates different IDs. A conflicting revision requires inspection. Never retry an old approval after a later explicit unlink or reversal.

After confirming reversal, use `owner.undoDraft(plan, { confirm: true, action: 'undo', fingerprint: plan.fingerprint })`. The SDK requires the original operation and uses a separate stable undo operation. An intervening edit blocks deletion. Undo writes a tombstone and invalidates attached private references. It preserves record history and cannot recall distributed copies. The SDK checks the live record after creation and undo so a replay cannot report a stale result after an intervening change. All three actions require an online owner session.
