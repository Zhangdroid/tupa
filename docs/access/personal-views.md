# One shared fact, different personal views

A trip can track purchases, splits and repayments without a ledger app. An independent ledger can read each consenting member's own activity. The cloud stores a shared fact once. A **projection** is the part a specific recipient may see, computed on the service. Keep annotations in the user's personal zone.

Apply [0009_personal_views.sql](../../server/storage/migrations/0009_personal_views.sql) after the earlier migrations. Node applies these at startup. Apply the migration to D1 before upgrading a Worker. A [zone archive](../operate/cloud-archive.md) includes participant records and shared facts. Restore participants before purchases, then repayments and relations. Re-establish identity, consent and private associations on the destination. The portable archive omits bindings, credentials and projection namespaces. Protect [full installation backups](../operate/recovery.md) as live credentials.

## Record the shared facts

Use one zone per shared activity. The zone owner creates `tupa.participant` records with a name. A participant ID represents a position in this group, separate from an address book entry or login. Unregistered people can participate. Never reuse someone's participant ID for a different person. A participant referenced by a live purchase cannot be deleted. Remove a departing person's access separately.

```ts
import { equalShares } from '@tupa/schemas/finance';

// trip is the owner's authenticated client with this zone selected.
const people = [];
for (const name of ['Zhuo', 'Alex', 'Sam', 'Kai']) {
  people.push((await trip.create('tupa.participant', { name })).id);
}
const purchase = {
  title: 'Dinner',
  day: '2026-12-20',
  currency: 'JPY',
  totalMinor: 12000,
  payer: people[0]!,
  shares: equalShares(12000, people),
};
const dinner = await trip.create('tupa.purchase', { purchase });

// Record a real transfer once it is confirmed.
await trip.create('tupa.repayment', {
  repayment: {
    day: '2026-12-21',
    purchaseId: dinner.id,
    currency: 'JPY',
    from: people[1]!,
    to: people[0]!,
    minor: 3000,
  },
});
```

Use positive safe integers for amounts in the currency's minor units. Supply the local accounting date and an uppercase three-letter currency code. Clients choose the currency scale. The service does no conversion. Explicit shares are nonnegative, unique per participant and must sum to the purchase total. Equal splitting assigns remaining minor units in ascending participant ID order. The payer may have no share. To split the initial payment, replace `payer` with `payers: [{participant, minor}, ...]`. Choose exactly one form. Contributions must be positive, distinct by participant and sum to the total. A participant can both pay and consume. First subtract each person's share from their contribution. A debtor can repay any net creditor of that purchase up to the smaller of the remaining debt and credit. The client chooses the recipient explicitly. The pure `positions` helper accepts only active repayments, excluding reversed transfers. The original `tupa.expense` remains readable with its original amount semantics and generates no inferred activity.

| Event from the viewer's perspective | Spending | Cash change | Balance change |
| ----------------------------------- | -------: | ----------: | -------------: |
| Zhuo pays for the group             |    3,000 |     −12,000 |         +9,000 |
| Alex participates                   |    3,000 |           0 |         −3,000 |
| Alex repays Zhuo, seen by Zhuo      |        0 |      +3,000 |         −3,000 |
| Same payment, seen by Alex          |        0 |      −3,000 |         +3,000 |

A positive balance means others owe the viewer. A negative one means the viewer owes others. A repayment is a transfer with zero spending and no income. After three repayments Zhuo's spending is 3,000, net cash is −3,000 and balance is zero. The shared purchase remains 12,000.

### Divide a bill by portions

Use `weightedShares(totalMinor, rows)` from `@tupa/schemas/finance` for portions or percentages. For 101 minor units and weights 2, 1, 1 the participant with two portions receives a share of 51 and the others 25 each. Use whole-number ratios such as 125 and 375 for 1.25 and 3.75 portions. Zero weight means zero spending. The sum of weights must be positive.

The SDK floors exact shares, then assigns the remaining units in descending order of fractional remainder. Ties use ascending participant ID. The output is sorted by ID. Show the exact allocation before saving. Store only the returned `shares` on the purchase. A future client can read the amounts without reproducing the calculation. Recalculate and review if the total changes.

### Combine a trip and a household in Money

A household can record a shared bill with the same purchase and repayment types. Give the household a separate zone, participants, policy, binding and grant. Names are never identity links. Keep a separate cache per authorized scope. A shared app ID alone never connects the sources.

For example, your share of dinner is JPY 3,000 and your share of a JPY 6,000 household bill paid by a partner is also JPY 3,000. Money can sum both authorized views to show JPY 6,000 of spending, JPY 12,000 of cash outflow and a net balance of JPY 6,000. Keep the separate JPY 9,000 trip receivable and JPY 3,000 household payable visible. Revoking the trip removes its contribution. The household remains available.

Combine only the latest authorized entries from each scope, then call `balances`. Recompute on refresh, expiry and revocation. Entries with the same day and amount can represent different facts. Do not match them by similarity or subscribe to both an old installation and its restored copy as if they were independent sources.

Use `ProjectionCache.combine` with the caches selected by a single signed-in profile and app. It reads local SQLite without network access. Refresh each source independently and recompute after every change. Do not persist combined results or keep using a previous result after sign-out, revocation or expiry.

```ts
const view = ProjectionCache.combine([tripCache, homeCache]);
const totals = view.complete ? balances(view.items) : undefined;
const details = view.sources.map(({ scope, state, items }) => ({
  scope,
  state,
  amounts: state === 'unavailable' ? undefined : balances(items),
}));
```

A stale source can still display its last complete snapshot with an offline warning. An unavailable source has no rows. An empty selection, a missing source or a stale source makes the overall result incomplete. The SDK rejects mixed purposes, duplicate scopes and duplicate entry keys. A ready result reflects successful refreshes per source, without any cross-zone atomicity guarantee.

### Preview shared balances

Call `settlementPreview(records)` from `@tupa/schemas/settlement` in a client that already has access to the full source zone. Supply all current purchases, repayments and reversals together, including all pages. Never pass this summary to a personal projection consumer. Use `balances` on that viewer's authorized entries instead.

```ts
const jpy = settlementPreview(records).get('JPY');
const mine = jpy?.members.get(people[0]!);
const openDinner = jpy?.purchases.get(dinner.id);
```

Each currency has a spending total, per-purchase open positions and per-participant receivable, payable and net totals in minor units. Totals are BigInt. A zero net balance can still include outstanding amounts on different purchases. Settle and confirm each payment against its own purchase. Previewing never writes a repayment, converts currency or changes who owes whom.

The preview ignores deleted purchases, counts identical snapshots once and rejects conflicting revisions, mixed zones, invalid references and excessive repayments. It cannot detect a missing standalone purchase or a missing payment. Use a consistent snapshot and label pending local edits before showing results.

### Writes and conflicts

Use a fresh sync operation ID for every changed selection, financial edit or deletion. Retry the original operation unchanged when its response is lost. A retry returns the historical receipt even if the source has since changed. Always reconcile with the latest feed. Reusing a guarded operation ID with a conflicting payload returns HTTP 409, including a switch from selected to unselected. Object field order may vary across clients.

- Owner sessions manage participants and confirm repayments. An active guest editor can also record and revise purchases. Guest viewers cannot edit. A generic write token cannot perform these financial writes. Keep account credentials on trusted clients.
- Use stable UUIDv7 record and operation IDs in `POST /v1/sync` for offline writes and retries. The server checks a purchase, its members and existing repayments against the current zone generation when committing each operation. A simultaneous change causes revalidation. A batch may have an accepted prefix. Retry with the same IDs.
- Purchase changes require `expected` equal to the previous record's `updatedAt`. Replace the complete nested purchase in one patch. Before any repayments, use `trip.revise(dinner, { patch: { purchase: corrected } })` or `trip.revise(dinner, { deleted: true })`. A stale or missing revision returns HTTP 409. The generic delete and history restore shortcuts do not supply this precondition.
- Repayments are immutable, partial or full, in the purchase currency from one debtor to one creditor. A repayment locks the purchase against further changes or deletion. Confirm carefully. Netting across purchases is outside v1.
- [OfflineReplica](../sync/offline.md) records each expected revision automatically. A conflict keeps pending operations and can block the queue. Compare `confirmed(id)` with `get(id)` and inspect `pending()`. Only after explicit review, call `acceptConfirmed(id, reviewedRevision, reviewedOperationIds)` with the ordered IDs for that record. This discards exactly those pending edits and accepts the reviewed cloud version. A changed queue or revision fails closed. Queue a corrected split separately if needed.

### Correct a mistaken repayment

Apply [0010](../../server/storage/migrations/0010_repayment_reversals.sql) before enabling corrections. An owner session can append a single immutable `tupa.repaymentReversal` with `{ reversal: { ...original.payload.repayment, repaymentId: original.id, day: correctionDay } }`. Reuse the same operation ID across retries. The day must be on or after the payment date. The service checks the original zone, purchase, participants, currency and exact amount. The original payment and purchase remain locked. The full amount becomes payable again. Record a replacement payment separately if needed.

The v1 personal view shows both movements as transfers with opposite cash and balance signs. Neither contributes spending or income. The linked IDs stay in the source zone. A reversal only corrects the ledger and never initiates a bank transaction.

## Connect a participant to an app

Use a single installation. A binding requires a participant and an authenticated account. The owner enables a purpose per zone. Each participant then decides whether to delegate their view to a specific app. The same policy switch applies to the owner's own view. All management routes below require a login session except for the one guest proof route.

| Action                                 | Endpoint                                                                   | SDK                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Bind self or propose a member          | POST /v1/me/bindings                                                       | `bindParticipant(zoneId, participantId, contactId?)`                              |
| Prove an approved guest contact        | POST /v1/shared/bindings/{id}/prove                                        | `guest.proveBinding(id, challenge)`                                               |
| Confirm the exact zone and participant | POST /v1/me/bindings/{id}/accept                                           | `member.acceptBinding(id, proofResponse)`                                         |
| List or remove bindings                | GET /v1/me/bindings, DELETE /v1/me/bindings/{id}                           | `bindings()`, `removeBinding(id)`                                                 |
| Enable, disable or inspect delegation  | POST or GET /v1/me/projection-policy                                       | `setProjectionPolicy(zoneId, purpose, enabled)`, `projectionPolicies()`           |
| Grant, list or revoke a personal view  | POST or GET /v1/me/projection-grants, DELETE /v1/me/projection-grants/{id} | `createProjectionGrant(input)`, `projectionGrants()`, `revokeProjectionGrant(id)` |

1. The owner binds their own participant directly. For another person, first approve a [non-temporary guest contact](cloud-sharing.md). A view-only guest qualifies. Pass the contact ID to create a pending binding. Deliver the binding ID and challenge privately to the intended contact. It expires in ten minutes.
2. The guest client exchanges the challenge on its guest origin for a single-use proof. Verify the returned zone and participant with the user before accepting on the signed-in account. The guest credential stays on the guest surface. The proof expires at the original deadline. Issuing a replacement proof invalidates the previous one. Names and email addresses confer no access.
3. Enable `finance.activity.v1` for that zone. Before asking for consent, show the recipient, group, duration and a sample of the exact fields below. Explain that future purchases, edits and repayments are included, and a payer can infer the total from cash outflow. A participant can grant only their own view.
4. Issue a grant with `{ bindingId, appId: 'example.money', purpose: 'finance.activity.v1', expiresInDays: 7 }`. Valid durations are 1–90 days, bounded by membership. The app ID labels the intended recipient. Possession of the separate bearer proves access. Pass only the token, grant ID, opaque scope, purpose and expiry through a trusted channel. Store the token privately. Never give the recipient an owner session or guest token.

### Read and refresh

Use the dedicated bearer at `GET /v1/projections` without a zone header. It cannot read records, search, sync the trip, call AI or use MCP. The participant and zone come from the binding. The response contains version, purpose, scope, expiry, an opaque snapshot identifier, items and an optional next key.

```ts
import { TupaClient } from '@tupa/sdk';
import { ProjectionCache } from '@tupa/sdk/projections';
import { financialPage } from '@tupa/schemas/projections';
import { balances } from '@tupa/schemas/finance';

const reader = new TupaClient(origin, { accessToken: token });
const cache = new ProjectionCache(
  sqliteDriverForThisUser,
  grantMetadata,
  (cursor) => reader.projectionPage(cursor),
  financialPage,
);
await cache.refresh();
const perCurrency = balances(cache.read()!.items);
```

Each item includes only `key`, `revision`, `kind`, `day`, `currency`, `spendingMinor`, `cashDeltaMinor` and `balanceDeltaMinor`. Uninvolved viewers receive no item. Neither titles, receipts, identifiers of participants and source records nor other people's splits are sent. For other purposes use the corresponding page validator and the same cache. The random namespace separates installation, zone, participant, account, app and purpose. Renewing the grant preserves the same source keys. A revision fingerprints the authorized fields. It is opaque and unordered. The helper sums once per key and returns exact BigInt totals per currency. Serialize totals as decimal strings at a JSON boundary.

The service computes a live snapshot for a bounded group on each page. Set `limit` to 1–100 and pass both `after=next` and the same `snapshot` to continue. Every page rechecks access before release. A changed snapshot or a concurrent source write can produce HTTP 409. Retry from the beginning. Very large histories will need measured indexing or an incremental feed.

The cache swaps only complete pages as a single SQLite write. Use `cache.start(onError)` for foreground polling and `await cache.stop()` before closing. When the server reports a changed snapshot, the SDK discards incomplete pages and restarts from page one once. On another conflict or network error it keeps the previous complete snapshot marked stale. Retry on the next refresh. A confirmed denial clears the cache. Leaving, unbinding, disabling the policy or revoking the grant cuts off future access. Offline devices cannot discover revocation immediately. Reads enforce expiry. Call `cache.clear()` on sign-out and clear any derived indexes. Protect local storage. Previously exported bytes cannot be recalled.

Private classification is independent. A trusted account client can store `tupa.projectionNote` with `key` and optional `note`, `category` or `accountId` in Personal only. A projection token has no private zone access. Keep annotations detached while the source is unavailable. Do not silently turn a live view into permanent personal transactions. Broader Personal credentials still have their ordinary permissions.

### Refresh just the changed entries

The existing four-argument cache keeps using full pages. To opt into deltas on a compatible server, supply a fifth argument. Use the same pattern with `visitPage` or `highlightPage` for the other purposes.

```ts
const cache = new ProjectionCache(
  sqliteDriverForThisUser,
  grantMetadata,
  (cursor) => reader.projectionPage(cursor),
  financialPage,
  (input) => reader.projectionDelta(input),
);
await cache.refresh();
```

The first refresh can start empty or use the last complete snapshot for this grant. An unchanged refresh sends the visible snapshot and at most one opaque key and revision pair. The response contains no item bodies then. On changes the SDK compares bounded slices of metadata, combines replacements and withdrawals in memory and swaps the local snapshot only after the last page. It orders the resulting entries by opaque key. Sort by the released dates in the app for chronological display.

Use `POST /v1/projections/delta` with the dedicated projection bearer, JSON and no zone header or query parameters. Each response uses the same version, scope, purpose, expiry and visible snapshot as the full view, plus `items` for additions or replacements and `removed` for withdrawn keys.

1. Supply the grant's `scope`. For an initial download with no local data, this is the only required field. Otherwise include the last complete `since` snapshot on the first request.
2. Supply `known` as the next strictly increasing slice of up to 100 local `{key, revision}` pairs in ascending opaque key order. Set `more` to true whenever more local pairs remain. Use only the original complete snapshot for this comparison. Never send private fields, annotations, record identifiers or item contents.
3. The server compares up to `limit` keys from the ordered union of local and current entries, including unchanged keys. The default and maximum are 100. Comparison stops before an unsupplied local key can be mistaken for an addition. A matching `since` ends the entire refresh immediately.
4. Follow `next` even if both result arrays are empty. Pass it as `after` with the response's `snapshot`, drop `since`, and supply the next local slice strictly after that key. A cursor may point to an unchanged or removed key. Publish the new snapshot only when `next` is absent.
5. On HTTP 409 `snapshot_changed`, discard the partial refresh and retry from the previous complete snapshot. The SDK retries once. A network error or second conflict leaves the prior snapshot stale. HTTP 401 or 403 clears cached data. Revocation takes effect on the next online check. Offline clients still enforce expiry.

The server authenticates and audits each page, including unchanged polls. The [private projection index](../../server/storage/migrations/0014_projection_index.sql) keeps a grant-specific checkpoint and a mapping from local source IDs to opaque keys and revisions. It stores no projected contents or bearer secrets. Revoke the grant to remove its index. The index lives inside installation backups and never enters a zone archive.

On a cold read the server checks the durable checkpoint. It reprojects only facts changed since that checkpoint, including facts whose linked place or book changed. The checkpoint and updated mappings commit together. The selected response page is rendered from current sources and checked against the index before release. An unchanged poll needs no source payloads. The existing full-page GET remains an independent complete read.

A host may reuse the ordered index metadata for up to 30 seconds or until credential expiry. The cache is partitioned by database and grant and holds at most 16 grants and one million serialized UTF-16 code units. Cold or oversized views reread index metadata and calculate the visible snapshot. Source activity counts and zone cursors never appear in this protocol. To discard a damaged derived index on a stopped host, clear both index tables together, then restart. The next delta request rebuilds it from the live sources.

## Visits shared with a places app

The registered purpose `places.visits.v1` returns the current place name and the calendar day of each selected visit for the bound participant. Use `visitPage` from `@tupa/schemas/projections` with the same cache. A finance credential cannot read visits. Each purpose has its own policy, consent and credential, even for the same app.

```ts
const place = await trip.create('tupa.place', { name: 'Old Town' });
await trip.create('tupa.visit', {
  visit: { participantId, placeId: place.id, day: '2026-12-20', selected: true },
});
```

Only the owner session can write the visit. Selection is off when omitted. Show the exact place name before consent. Names can be sensitive and can change later. The projection excludes coordinates, addresses, attachments, participant lists and unrelated visits. The source zone still exposes its records to ordinary zone readers. A visit is explicit. No location is inferred from photos or itineraries. Removing the linked place hides the visit while it is deleted. Restoring the place restores eligibility.

Use `revise` with the complete nested visit and current revision for selection changes or deletion. Setting `selected` to false removes the item after refresh. An older offline edit cannot re-enable it after a newer revision.

## Highlights shared with a notes app

The registered purpose `books.highlights.v1` releases the current book title, a selected excerpt of up to 1,200 characters and an optional positive page number. Choose `highlightPage` for validation. The linked book, participant and highlight must belong to the same zone. For private reading, keep them in Personal. Other readers of a shared zone can read its original records even when a projection excludes them.

```ts
const book = await library.create('tupa.book', { title: 'Voyage' });
const passage = await library.create('tupa.highlight', {
  highlight: { participantId, bookId: book.id, page: 18, excerpt: 'A small boat.' },
});
// After reviewing both the passage and the current title.
await library.revise(passage, {
  patch: {
    highlight: {
      participantId,
      bookId: book.id,
      page: 18,
      excerpt: 'A small boat.',
      selected: true,
    },
  },
});
```

Selection defaults to off. Replacing the complete nested highlight without `selected` withdraws it. Keep commentary in the personal zone, keyed by the opaque entry key. Do not include private notes in the excerpt. Existing grants cover future selections and later edits to selected fields. Restoring a deleted book can make its selected highlights visible again. No book files, free-form book metadata, other highlights or note access are granted.

## Adding a different use case

Reuse bindings, policies, opaque keys, paging and cache invalidation. Keep business calculations in a separate pure module like [finance](../../packages/typescript/schemas/src/finance.ts). Register a reviewed purpose, allowed input types, a subject-specific function and a strict result schema in the [catalog](../../server/projections/catalog.ts). Define a matching page validator and portable tests. The caller cannot choose arbitrary fields. A [reading progress test](../../server/projections/projections.test.ts) checks that a private note stays hidden and cannot change the public revision. The optional linked record is resolved in the same zone. The catalog chooses the linked type and one label field. The end user cannot supply SQL paths or choose extra fields.

Run [independent HTTP cases](../../conformance/v1/test_finance.py) on both hosts with `pnpm test:contract`. SDK and service tests also cover local failures, interrupted reads and revocation during processing.

## Reconcile a shared purchase

On an authorized client, use the complete local snapshot of a single zone. `suggestRepayments(records, day)` from `@tupa/schemas/reconciliation` returns deterministic drafts by currency, purchase and participant ID. It honors earlier repayments and reversals. It does not move money, combine unrelated debts or promise the fewest transfers. Show the recipients and amounts for review. Only record an actual transfer once the owner confirms it. Refresh and recompute after a change.

Use `previewRefund(records, draft)` for a cumulative, hypothetical merchant refund against the original purchase. Specify the purchase ID, currency, total minor units, the actual cash recipients among the original payers and the spending reductions for the original consumers.

```ts
const preview = previewRefund(records, {
  purchaseId,
  currency: 'JPY',
  minor: 4000,
  returnedTo: [{ participant: payer, minor: 4000 }],
  reductions: equalShares(4000, guestsIncludingPayer),
});
```

Both sides must sum exactly to the refund. Omit zero rows. Each person is bounded by their own original payment or share. The preview preserves prior transfers, so someone already repaid may now owe money. Balances use BigInt and the same positive-receivable sign as the settlement preview. Discard the preview on any snapshot change. This calculation is local and has no posting API. Never convert it to an income record, a reversal of an actual payment, or an edit to the original purchase.

## Keep annotations private across grant renewals

Use `@tupa/sdk/projection-annotations` in a trusted account client. Keep its owner session and Personal database away from the recipient app. Ordinary credentials with access to Personal can still read these notes. The namespace prevents accidental joins across contexts. It does not encrypt private content.

```ts
import { ProjectionAnnotations } from '@tupa/sdk/projection-annotations';

const annotations = await ProjectionAnnotations.open(sqlite, owner, cache, {
  origin,
  accountId: account.id,
  appId: 'example.money',
  grantId: grant.id,
});
await annotations.sync();
const entries = await annotations.view();
if (entries[0]) {
  const noteId = annotations.create(entries[0], { category: 'Meals' });
  await annotations.sync();
}
```

Use the same SQLite connection as your existing Personal replica and coordinate its sync loop. `sync()` reconciles **all** Personal changes with the owner account. Local writes queue immediately. Reopening after a restart or replacing a grant keeps pending work in the same outbox. On session rotation reopen the helper. Never send annotation values, note IDs or review state through projection requests.

- `view()` refreshes the projection and checks the account's live grants before returning entry keys, revisions, attached notes and pending flags. It does not copy source fields into Personal. Discard previous views on refresh, session changes, expiry, withdrawal or any error. Offline display of joined notes is deliberately unavailable. A previously returned object cannot be retracted.
- Each new `tupa.projectionNote` stores the opaque `key` and a single `annotationV1` field containing `namespace`, `revision` and `values`. The namespace binds the host, account, Personal zone, app, purpose and grant scope. Renewal with the same scope preserves attachment. Older unscoped notes remain readable through ordinary Personal records and are never attached automatically.
- A changed revision appears under `entry.review` without note contents. Show the previous private values separately via `await annotations.inspect(entry, review)`. After explicit user review, call `await annotations.reaffirm(entry, { ...review, confirm: true })`. A missing entry stays detached. Reauthorization never fabricates a match by label or amount.
- `replace(entry, note, values)` replaces the selected note's full classification. `remove(entry, note)` tombstones only the selected Personal note. Use a fresh returned note with its current `updatedAt`. An annotation can contain `note`, `category` and the user's own ledger `accountId`. The complete revision and classification sync together under the ordinary field-level conflict rule.

## Reconcile a purchase and plan corrections

Use `@tupa/schemas/reconciliation` locally on a complete, current, authorized
zone snapshot. `reconcilePurchases(records)` validates the snapshot through
the settlement rules. Its purchase map preserves each participant's original
payment and share, active transfers sent and received, signed cash change,
spending and outstanding balance. The review also lists active repayment
IDs and maps voided repayment IDs to their reversal IDs. Repeated identical
records count once. Conflicting revisions or mixed zones invalidate the
calculation.

For multiple proposed merchant returns pass one `RefundLine` per incremental
amount, including any previously reviewed amounts once. Use a distinct stable
key per return across this snapshot. The example assumes one payer and one
consumer for a JPY purchase with room for both reductions.

```ts
import { reconcilePurchases } from '@tupa/schemas/reconciliation';

const lines = [500, 200].map((minor, index) => ({
  key: returnKeys[index],
  zoneId: purchase.zoneId,
  originalRevision: purchase.updatedAt,
  refund: {
    purchaseId: purchase.id,
    currency: 'JPY',
    minor,
    returnedTo: [{ participant: payerId, minor }],
    reductions: [{ participant: consumerId, minor }],
  },
}));
const review = reconcilePurchases(records, lines);
const purchaseReview = review.purchases.get(purchase.id);
const totals = review.currencies.get('JPY');
```

A repeated key with the same allocations counts once, including reordered
participants. Reusing a key for a different return fails. Each return must
balance independently. Cumulative amounts cannot exceed any participant's
payment or original share, even when the purchase still has a positive
remainder. Previous repayments remain effective until explicitly reversed in
the source snapshot. Each currency has its own spending and refund totals.

Amounts in the reconciliation report use BigInt minor units. Positive
`cashDeltaMinor` means cash received. Positive `balanceMinor` means money
still due to the participant. `spendingMinor` is the original consumption
share less approved draft reductions for this preview. No rates or implicit
cross-purchase transfers are applied.

To review an incorrect recorded repayment, call
`previewRepaymentCorrection(records, { zoneId, repaymentId, originalRevision,
reversalDay, replacement })`. Use the repayment's revision and a calendar day
on or after the original transfer. Omit `replacement` to preview only a reversal.
A replacement must identify the same purchase and currency and fit the
outstanding balances after removing the original transfer. The helper returns
the matching reversal draft, optional replacement and participant balances
before, immediately after reversal and after correction. These single-purchase
balances use safe integer minor units like `settlementPreview`.

All previews are hypothetical. They never change stored facts, post entries
or move money. Rebuild the preview on any relevant sync change. A merchant
return does not imply that an earlier transfer was recorded incorrectly.

## Let another app read selected custom records

Use this when a new app needs to release a few scalar values to a single participant. For example, a community garden can send a member's harvest to a cooking app. The garden's private notes and the other members' harvests stay out of the view. No server plugin is required.

The zone owner installs a version 2 declaration. List up to eight typed top-level fields in `projects`. Text, numbers, integers, booleans, dates and datetimes are supported. UUIDs, nested objects, inferred defaults and paths are excluded. This is independent of `shares`, which would make fields available for a separate zone-wide approval. Keep personal fields out of `shares`. Review actual text content before releasing it. Text can contain names or identifiers.

```ts
import { appProjectionPurpose } from '@tupa/schemas/app-projections';
import { appProjectionPage } from '@tupa/schemas/projections';

const type = 'example.garden.harvest';
const declaration = {
  fields: { crop: { type: 'text' as const }, count: { type: 'integer' as const } },
  projects: ['crop', 'count'],
};
await owner.installApp({
  version: 2,
  appId: 'example.garden',
  types: { [type]: declaration },
});
const purpose = appProjectionPurpose(type, declaration);
// app.selected.v1:example.garden.harvest:count=integer,crop=text
await owner.setProjectionPolicy(zoneId, purpose, true);
const personalSelectionV1 = { participantId, purpose, selected: true };
const harvest = await garden.create(type, {
  crop: 'Peas',
  count: 3,
  privateNote: 'Only for the garden',
  personalSelectionV1,
});

// The participant chooses the receiving app after accepting their binding.
const grant = await member.createProjectionGrant({ bindingId, appId: 'example.cook', purpose });
// Give the reader only the view bearer. Keep login credentials in the trusted host.
const page = appProjectionPage.parse(await reader.projectionPage());
// page.items[0].values is { count: 3, crop: 'Peas' }
```

The purpose is the literal prefix `app.selected.v1:`, the custom type, a colon, and the comma-separated `name=type` pairs sorted by ASCII field name. Both the policy and selection must match exactly. Fields must all be present and valid to release an entry. A selection covers subsequent edits to the public fields. Save the whole selection as one field. The server checks the participant against the live binding. No selection grants access by itself. Keep all writers to this shared zone trusted to select appropriate recipients.

Use `garden.revise(harvest, { patch: { personalSelectionV1: { ...personalSelectionV1, selected: false } } })` to withdraw. Send the expected revision on every edit, deletion or restoration of a selected record, including edits to the selection itself. The offline replica supplies it automatically. Resolve conflicts before retrying. Deleting or withdrawing produces an opaque removal on the next delta. Reuse `ProjectionCache` with `appProjectionPage` for offline reads.

Changing the projected fields or their types, removing the role or uninstalling the publisher revokes the old policies and grants. Returning to a previous declaration requires fresh policy and grant approval. Previously selected records matching that exact purpose can then be visible again. Disable the policy to revoke all grants in one zone. Audit events store the fixed category `app.selected.v1`.
