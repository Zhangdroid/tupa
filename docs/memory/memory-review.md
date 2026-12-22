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

## Automatic personal memory

Automatic capture is an independent, persistent owner feature. The review
helper above still requires confirmation and never treats generated claims as
confirmed facts. An installation administrator can authorize one rule for a
specific owned zone, source type and installed local chat profile. The default
is off. Inspect the zone's writers before enabling it. A rule applies to all
matching writes, including guest contributions and imports. The writer of a
message might be someone other than the owner. Treat every inference as
untrusted data. Never use it to grant access or execute an action. Small models
still save passing remarks and fiction as facts.
[Measure your model](../testing/memory-quality.md) before enabling a rule.

```ts
// First show the source scope, model, destination and backfill choice to the owner.
const profile = (await owner.models()).items.find((p) => p.id === selectedProfile);
if (!profile || profile.requiresApproval || !profile.tasks.includes('chat'))
  throw Error('local_chat_required');
const { id, protocol, model, endpoint } = profile;
const rule = await owner.enablePersonalMemory({
  zoneId,
  type: 'tupa.note',
  confirm: true,
  includeExisting: false,
  model: { id, protocol, model, ...(endpoint ? { endpoint } : {}) },
});
const status = await owner.memoryRules();
const page = await owner.personalMemories({ ruleId: rule.id, limit: 20 });
```

- Run a trusted local chat model with the built-in local shortcut or an
  in-process adapter. Aliases, protocol, runtime model and endpoint must
  match exactly. A remote endpoint cannot be used. The operator is responsible
  for the behavior and logging of the local model.
- The server drops an answer that mentions a password, code or key, comes from
  a sentence with a guess or question, or comes from a note that tells the
  model to ignore its rules. It also drops an answer whose quote does not share
  a word and every number with the claim. These checks match common English and
  Chinese wording. They reduce mistakes but do not replace review.
- Only the first 12,000 characters of the selected text are submitted.
  Notes and messages use `content`. For an [installed app](../build/app-data.md),
  declare `memory: 'reflection'` on a custom type, then pass both
  `type: 'example.piano.practice'` and `field: 'reflection'` to
  `enablePersonalMemory`. Installing alone starts no processing. Missing or
  non-string values are skipped. Changing or removing this role, dropping the
  type or uninstalling the app revokes its rules and deletes their claims.
  Reinstalling requires fresh approval. Keep declarations consistent across clients. The model can abstain or return one claim with an exact
  supporting substring. Quotes do not establish truth. Neither private
  annotations nor other record types enter this queue.
- Node processes the durable queue automatically. A scheduled Worker needs a
  compatible in-process adapter. Each processing pass picks at most one
  capture in addition to ordinary indexing. After four failed attempts, use
  `owner.retryMemoryRule(rule.id)` after resolving the cause. No local model
  means processing waits. Monitor pending, failed and saved counts per rule.
- A saved inference has no time limit. It survives restarts, logout, model
  shutdown and whole-installation backup and restore. It includes a source
  revision, quote, model and save time. A source edit invalidates it and
  schedules replacement. Deleting the source removes the inference. Set
  `includeExisting` only after reviewing the scope of historical processing.
- Use `owner.forgetMemory(item.id)` to remove the text and exclude that source
  for the lifetime of the rule, including after future edits. Use
  `owner.revokeMemoryRule(rule.id)` to stop processing and remove the rule,
  queue and claims. In-flight requests cannot be recalled, but late results
  cannot repopulate revoked rules. A new rule starts a fresh selection.
  Existing independent backups remain subject to the operator's retention.
- Read pages with the returned `next` as `after`. Refresh from the start
  after changes. Only owner sessions manage rules. Claims stay out of ordinary
  records, sync and zone exports. An app with whole-source access and
  `allowMemory` can also read the claims for that source through
  `appMemories`, or through MCP with `allowMcp`. Field grants cannot read claims.
  Never forward the account session to another app.
