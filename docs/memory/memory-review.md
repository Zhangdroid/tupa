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

## Versioned private claim documents

An owner can explicitly obtain a private document for a visible claim. Use the strict `memoryDocument` and `memoryProvenance` schemas from `@tupa/schemas/memory-document` to validate the v1 JSON shape. The SDK never writes or uploads the document.

```ts
const document = await review.document(id);
const later = await MemoryReview.open(owner, evidenceReader, document.provenance.scope);
const proposedId = await later.restage(document);
```

Use only a previously trusted scope to choose the host and clients. Never connect to an origin supplied by an imported document. The scope binds a canonical HTTPS origin (HTTP on loopback only), account, zone, app and fixed grant. Each source pins the full v1 evidence reference, including the record, revision, projection kind, anchor, extraction method and digest. Timestamps are Unix milliseconds. Lineage identifies the original inference, the claim a correction targeted, or the previous document ID on restaging.

Documents contain sensitive claim text and identifiers. They omit raw evidence values, credentials, conflicts and approval state. Protect any explicit private copies separately. Withdrawing a claim cannot recall a copy. Treat every imported field, including dates, lineage and claim text, as untrusted. Restaging checks current access and all pinned sources, then creates a new pending inference. It never applies a correction or restores an earlier decision automatically. An expired grant or changed record requires a fresh selection and proposal.

## Separate evidence from decisions

`await review.layers()` builds a fresh private v1 view. Use the `MemoryLayers` type from `@tupa/sdk/memory-review` and the `memoryLayers` schema from `@tupa/schemas/memory-layers`. Do not accept an externally supplied view as proof of confirmation.

- `facts` lists the actual source values used by visible claims once per digest. Each carries its full reference. The `basis` distinguishes direct fields from extractions. Text parsing, metadata, OCR, vision and transcription can be incomplete or inaccurate. A source value establishes what was returned at a pinned revision, without guaranteeing real-world truth.
- `confirmed` holds the user's explicitly reviewed interpretations. Only entries marked `eligible` are conflict-free at the time of inspection.
- `pending` holds inferences and proposed corrections still awaiting approval. An entry with `disposition: 'conflict'` lists competing IDs. Conflicts block both pending and confirmed claims from use until resolved.
- `hidden` contains only IDs and withholding reasons. A source is omitted unless at least one visible interpretation cites it.

Join each interpretation's ordered `sources` to `facts` by `ref.digest`. Use `inspect()` for the current approval fingerprint. Recheck live access for every use.

## Ask about explicitly selected decisions

The trusted owner chooses a question and 1–20 distinct local review IDs. `answer()` returns those confirmed statements verbatim in the requested order. It performs no semantic matching, inference or model call. The question stays local. The owner must judge whether the statements answer it.

```ts
const request = {
  question: 'What did I choose for the garden?',
  ids: [referenceId, plantingId],
};
const packet = await review.answer(request);
if (packet.state === 'answered') {
  const valid = await review.verifyAnswer(request, packet);
  const digest = packet.statements[0]!.citations[0]!;
  const citation = await review.resolveCitation(request, packet, digest);
  // Render only while valid. Discard the whole answer on failed verification.
}
```

Each statement includes its review fingerprint and ordered citation digests. Shared evidence appears once, with full reference and live projected value. A missing selection, pending decision, conflict, unavailable source or changed review withholds the entire answer. An abstention contains only a version, state and reason. The selection must belong to one owner review, zone and fixed grant.

Keep the original request independently in trusted client state. Never derive it from the answer being checked. `verifyAnswer()` strictly parses the candidate and compares it in full with a fresh answer for that request. `resolveCitation()` repeats this check and returns only the matching fresh evidence, or `undefined`. Even a previously valid citation becomes unavailable if another selected source goes stale. A review edit changes fingerprints, including edits to other proposals. Rebuild the answer after any change. Validation checks exact correspondence and current access. It cannot establish the truth of an interpretation or authorize sharing. The v1 schemas are in `@tupa/schemas/memory-answer`.
