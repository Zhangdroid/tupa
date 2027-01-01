# Build a Trip client

Use one dedicated zone per trip and one live `tupa.trip` record in it. The zone ID is the sync and access boundary. The record ID identifies the itinerary header. The zone name must be unique in the account. Display the trip title, which can repeat. Do not share Personal or reuse a past trip's zone for a new audience. Zone readers can see the full history and attachments, even after a record is deleted.

The [shared weekend case](../../conformance/v1/test_trip.py) exercises the complete guest flow with synthetic accounts. The [SDK integration test](../../server/records/trip.test.ts) covers offline creation, multiple pages, the international date line, currency separation, partial repayment, over-budget display and conflict recovery. Use disposable servers only when running these tests.

## Home screen

Call `client.ownedRecords('tupa.trip', { limit: 30 })` with an account session. This maps to `GET /v1/me/records?type=tupa.trip&limit=30`. The type is required. Pass the returned `next` as `after` until it is null. The server lists live records in owned zones, including Personal, ordered by zone ID then record ID. The account directory ignores any selected zone. A restricted app token or guest cannot use it. Filter archived headers locally. Sort dates for display after collecting the pages.

Use `(origin, account, zoneId, id)` as the identity. Equal titles or IDs in separate zones can represent different trips. Keep the local list while offline. Do not erase pending trips on a partial list or refresh. Reconcile each open zone through sync. The directory is for discovery and can change between pages.

To bring companions in with one link, use [zone members](../access/zone-members.md). For received guest invitations, open a [guest replica](../sync/offline.md#open-an-invited-zone) for offline use. For discovery, call `remote.shared()` and use `remote.zoneRecords(zoneId, { type: 'tupa.trip' })` on each authorized zone. This calls `GET /v1/records` with an explicit zone and returns a numeric offset in `next`. Use `offset: String(next)` for subsequent pages. The same method works on an owner client. The owner can inspect `client.shares()` and match its rows by zone ID. Distinguish invitation state and grant expiry from actual purchase participants.

## Create offline or online

For offline-first creation, use [OfflineReplica.newZone](../sync/offline.md#start-a-new-zone-offline) and merge the local zone list with the account directory by zone ID. On a web client with an API proxy, allow authenticated JSON `PUT /v1/zones/{uuidv7}` with the same origin checks as other writes. Allow only the intended paths and types. The account session has access to every owned zone. A proxy forwarding an account credential must itself be trusted and must never issue that credential to untrusted apps.

The following example uses online zone creation. After the zone exists, edits can be made offline.

Use a signed-in `TupaClient` from `@tupa/sdk`. Store credentials in secure storage, including rotated credentials. The TypeScript sources live in `packages/typescript/sdk` and `packages/typescript/schemas`. Other languages can use JSON at `/v1` with a bearer token and `X-Zone-Id` for zone requests. Inspect `GET /openapi.json` and `GET /v1/schemas/{type}`. See the [independent examples](../../conformance/v1/test_trip.py).

```ts
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { equalShares } from '@tupa/schemas/finance';

// Supply a signed-in client, its origin and a private SQLite database.
// Save the scope for reopening. Only allocate a zone for a new trip.
const { id: accountId } = await client.account();
const { id: zoneId } = await client.createZone('Kyoto · March 2027');
const replica = new OfflineReplica(sqliteDriver(db), { origin, accountId, zoneId }, client);

const trip = replica.create('tupa.trip', {
  title: 'Kyoto',
  tripV1: {
    destination: 'Kyoto, Japan',
    startDay: '2027-03-12',
    endDay: '2027-03-14',
    timeZone: 'Asia/Tokyo',
    currency: 'JPY',
    budgetMinor: 80000,
  },
});
replica.create('tupa.booking', {
  title: 'Hotel',
  start: '2027-03-12T15:00:00+09:00',
  end: '2027-03-14T11:00:00+09:00',
  itineraryV1: { kind: 'stay', timeZone: 'Asia/Tokyo', place: 'Kyoto Station' },
});
replica.create('tupa.event', {
  title: 'Lunch',
  start: '2027-03-13T12:30:00+09:00',
  itineraryV1: { kind: 'meal', timeZone: 'Asia/Tokyo' },
});
const task = replica.create('tupa.task', { title: 'Pack adapters', done: false });
replica.update(task.id, { done: true });
const people = ['Lee', 'Kai'].map((name) => replica.create('tupa.participant', { name }).id);
replica.create('tupa.purchase', {
  purchase: {
    day: '2027-03-13',
    currency: 'JPY',
    totalMinor: 3200,
    payer: people[0]!,
    shares: equalShares(3200, people),
  },
});
await replica.sync();
```

Read from SQLite immediately and refresh on reconnect. Keep one replica per scope. Call `await replica.stop()` before closing. See [offline records](../sync/offline.md) for pending edits, pause and retry, background errors, attachments and driver requirements.

## Screen contracts

| Screen            | Records and rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview          | `tupa.trip` requires only `title`. All fields inside `tripV1` are optional. Dates are inclusive local ISO days. End needs start. Budget needs a three-letter uppercase currency and uses integer minor units. `destinations` lists every place in order, each with a name and what is known about it. Keep `destination` as the first one in words for older readers. `photo` beside `title` is the chosen background with its photographer. Set `archived: true` to hide a trip from the active list. Archiving never revokes access.                                                                                                                                                                                                                                                                                          |
| Day plan          | Use `tupa.event` for activities and `tupa.booking` for reservations. With `itineraryV1`, provide a top-level ISO instant `start` with offset or Z and optional `end`. Compare instants and group starts with `localDay(start, timeZone)` from `@tupa/schemas/trip`. Display arrivals in `endTimeZone` when supplied. Handle an unscheduled title-only booking separately.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Details           | `itineraryV1` requires a nonempty `kind` and IANA `timeZone`. Suggested kinds include `flight`, `train`, `stay`, `meal` and `activity`. Optional fields are `endTimeZone`, `place`, `address`, `latitude`, `longitude`, `status`, `confirmation`, `link`, `number`, `seat`, `people` and `notes`. No status means planned, and no people means everyone. A confirmation number is visible to everyone who can read the trip. A plan without a day is a `tupa.place`. Its optional `planV1` holds the `itineraryV1` fields of a booking and the local `time` and `endTime`, until it gets a day again. When `notes` differs from the place and notes in `planV1`, another app changed it, and `notes` wins. Use `tupa.place` for a reusable destination, and a [relation](../data/entities.md) to connect an event to its venue. |
| Packing and notes | Use `tupa.task` with `title` and `done`, so that a to-do app can show the same items, or `tupa.note` with `title` and `content`. A trip note is shared. Keep private notes and sensitive booking credentials outside the trip.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Expenses          | Create participants before purchases. Choose equal shares, [weighted portions](../access/personal-views.md#divide-a-bill-by-portions) or explicit amounts. Use [purchases, repayments and reversals](../access/personal-views.md). Call `settlementPreview` with the complete local zone snapshot. Sum each currency separately. A participant name does not grant access.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Sharing           | [Send a link](../access/zone-members.md) to companions, or [approve a guest](../access/cloud-sharing.md) from another server. A viewer can read. A companion who can edit may change everything, including participants, files and repayments, but not delete the trip. A guest editor changes itinerary records and purchases only. The owner manages access. Money and Places require [separate consent](../access/personal-views.md).                                                                                                                                                                                                                                                                                                                                                                                        |

To read the whole local snapshot, page `replica.list({after, limit})` using the last ID until the result is empty. Replace nested fields like `tripV1` in full and preserve unknown keys. A trip header tombstone does not delete the other records or the zone. Never present it as erasing the trip. Keep shared data out of logs, crash reports and AI calls without permission.

## Read one trip for display

```ts
import { readTrip, tripBalances } from '@tupa/sdk/trip';

const snapshot = readTrip(replica);
const { header, details, stops, unscheduled, participants, tasks, pending, paused } = snapshot;
const { totals, budget } = tripBalances(snapshot);
```

`readTrip` walks all active records, including pending changes. Run it on the SQLite worker after opening a local trip or finishing sync. It requires exactly one live trip header. A missing header means an empty, deleted or incomplete trip. Multiple headers need review. Stops are ordered by instant with separate local departure and arrival days. Records without a complete travel schedule, including legacy calendar events, stay in `unscheduled` for review.

`tripBalances` returns a map by currency and an optional budget. The budget compares whole-trip spending in the selected currency with its limit. Negative remaining amounts indicate overspending. Show `excludedCurrencies` separately. Local money totals use BigInt. Use decimal strings when serializing totals to JSON. Treat a nonzero pending count as provisional. If balances fail because of conflicting edits, keep the itinerary visible and show a review state for expenses. Never replace a failed total with zero. For a stale split, support [reviewing and replacing the pending edit](../sync/offline.md#keep-a-reviewed-correction).

## Optional integrations

- Check [capability declarations](app-manifests.md) separately from the user's [current grants](../access/authorizations.md). A Trip login does not automatically grant access to Money, Places or an AI agent.
- Use [repayment suggestions and refund previews](../access/personal-views.md#reconcile-a-shared-purchase) on the full local snapshot after resolving conflicts. A preview never posts money.
- Store private [reminders](../data/reminders.md) and documents in a personal zone. [File-backed offline uploads](../sync/offline-assets.md) require a durable file reader. A shared trip exposes its contents to its members.
- Review proposed itinerary edits with [batch decisions](../memory/proposals.md). Updating a Trip entry cannot change the original booking at an airline or hotel.
- Use the [historical timeline](../data/history.md) to distinguish planned dates from reported activity. A booking alone cannot establish that a traveler attended.

## End-to-end checks for a Trip integration

Use two disposable accounts and a fresh trip zone. Sign in as each participant
separately. Keep all personal credentials outside the shared replica.

1. Record a JPY 12,000 dinner with one payer and four equal shares. Let a
   verified invited member authorize their Money view. The payer sees 3,000
   spent, −12,000 cash and 9,000 receivable. The invited nonpayer sees
   3,000 spent, zero cash and 3,000 payable. A JPY 3,000 repayment clears
   that member's payable without increasing anyone's income. Check the
   [shared reconciliation](../access/personal-views.md#reconcile-a-purchase-and-plan-corrections)
   only with a complete, authorized snapshot.
2. Add a [private annotation](../access/personal-views.md#keep-annotations-private-across-grant-renewals).
   Neither the shared feed nor the recipient's view may include it. Review
   [revocation impact](../access/authorizations.md#review-the-effects-of-revocation)
   and revoke Money for the invited member. Confirm the payer still has
   access and the old member credential fails even after a new grant.
3. Keep a confirmation email in Personal. Use a [private reference](../data/business-links.md)
   for the exact approved evidence. Share only reviewed itinerary fields.
   A [new draft](../memory/reviewed-drafts.md) requires separate confirmation for
   creation and source linking. Never place the original in the shared zone
   to work around a missing permission.
4. [Catch up](../sync/offline.md#recover-a-long-offline-replica) after an interruption.
   Preserve unsent operations while inspecting conflicts. Recompute
   [device reminders](../data/reminders.md#coordinate-device-scheduling) after changes
   and cancel pending alerts after lost access. Keep downloads and
   [thumbnails](../data/thumbnails.md) private to their source scope.
