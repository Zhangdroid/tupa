# Private memory review

Use `@tupa/sdk/memory-review` in the trusted owner's client to review a small set of proposed claims against evidence they selected. A claim such as “Use Irises for the garden reference” is an interpretation. A book title alone cannot prove the user's preference. Confirmation records their decision for this review.

## Start from an existing grant

The owner must already have chosen a fixed selection of 1–20 evidence references in one zone. Supply a separate `TupaClient` holding that grant's original bearer. Keep the token and the owner session in trusted storage. Never accept either from a model, or give the owner client to a recipient app.

```ts
import { MemoryReview } from '@tupa/sdk/memory-review';

const review = await MemoryReview.open(owner, evidenceReader, {
  origin,
  accountId,
  zoneId,
  appId,
  grantId,
});
const id = review.propose({
  topic: 'garden.reference',
  claim: 'Use Irises for the garden reference',
  sources: [selectedBookTitle.ref],
  // Optionally supply expiresAt in Unix milliseconds.
});
const item = (await review.inspect()).find((row) => row.id === id);
```

The trusted client chooses the topic, references, and optional expiration. Model-generated text can supply a claim only. Use one stable topic per mutually exclusive decision. Distinct trimmed claims with the same exact topic count as potential conflicts. There is no semantic matching or inference of incompatible facts across topics.

The helper checks the origin of both clients, the owner's account and the selected grant ID, app ID and zone. It requires the same sessions throughout. An app ID conveys no authority. The evidence API does not return a grant ID, so pair the reader credential with its issuance receipt in trusted client code. Each live review checks both the owner's active fixed selection and what the reader can actually retrieve. The reader's response must fit that selection and every cited reference must match in full, including revision, anchor, method and digest. The helper also verifies the digest against the evidence value. It never requests a grant or follows a replacement grant.

## Confirm, correct and withdraw

Present the claim next to its verified evidence, origin, expiration and conflicts. Only inside an explicit user approval action, submit the ID and fingerprint they actually reviewed.

```ts
if (item?.state === 'pending') {
  await review.confirm({
    id: item.id,
    action: item.origin === 'correction' ? 'correct' : 'confirm',
    confirm: true,
    fingerprint: item.fingerprint,
  });
}
```

- `inspect()` shows pending inferences and corrections separately from confirmed decisions. Confirmation rechecks the evidence. A changed review invalidates the fingerprint. Inspect again before asking for approval.
- `withdraw(id)` hides a proposal or decision. `reconsider(id)` returns a withdrawn item to pending review. It needs fresh confirmation. Neither operation changes the source.
- `correct(id, newClaim)` stages a separate correction with the same topic, exact references and expiry. Review its new ID. Only explicit confirmation supersedes the original. To revise an outstanding correction, withdraw it and stage another against the original.
- `usable()` checks the sources again and returns only confirmed, conflict-free claims. A pending conflicting claim also blocks use. Withdraw unwanted alternatives before confirmation. A correction can replace the one original it explicitly identifies.

## Availability and lifetime

When any cited source disappears from an active selection, the item becomes `stale`. Even an edit that preserves the projected text changes the revision. Select the new sources and review a fresh proposal. Expiration, withdrawal, supersession, network failure, revoked grants and session changes also withhold the claim, topic and evidence. Hidden entries contain only the review ID and state. If the review changes during verification, discard the page and retry.

Results are point-in-time views. Clear displayed evidence before refreshing, after access loss and at expiration. Never rely on a previous response for offline use. Discard the review on sign-out. This session has no persistence, retention schedule, background inference, automatic saving, model calls or sharing. Closing it loses pending drafts and decisions. Verification uses existing authenticated reads, including the server's normal evidence access audit. A confirmed decision gives no additional authorization to share, store or submit anything to AI.
