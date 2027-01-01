# Historical timeline

Use `GET /v1/timeline/history` with an owner session and one selected zone. Apps can reuse the pure [timeline schema and field mapping](../../packages/typescript/schemas/src/timeline.ts). This endpoint projects one entry per live record at its latest revision. Use `GET /v1/records/{id}/history` to inspect older versions and tombstones. The original `GET /v1/timeline` remains available for full record payloads.

## Choose a clock

| Axis                 | Meaning                                                                                                                        | Range values                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| `recorded` (default) | Record creation time, including undated records                                                                                | ISO instants with `Z` or an offset |
| `occurred`           | Explicit timestamp or typed time field, including scheduled starts and deadlines. Inspect the role before claiming an outcome. | ISO instants with `Z` or an offset |
| `day`                | Local calendar facts and planned trip start dates                                                                              | `YYYY-MM-DD`                       |

For example, `GET /v1/timeline/history?axis=day&type=tupa.visit&from=2026-04-01&to=2026-05-01` finds recorded April visits without assigning a UTC midnight. `GET /v1/timeline/history?axis=recorded&type=tupa.visit` instead asks when the entries were created.

The default clock comes from the record envelope's `createdAt`. The server sets this field for new records. Restoring an archive can preserve an earlier supplied creation time. `recordedAt` does not establish when this host first received the record. Neither the field-level conflict clock nor a date parsed from prose determines occurrence.

`from` is inclusive and `to` exclusive. Exact `type` and stable record `source` filters can narrow a scan. Pass a limit between 1 and 50, default 20. Results descend by the selected time, with ascending record IDs breaking ties. Instants compare at millisecond precision in UTC. Follow `next` as `after` with the same filters and zone, including on empty pages that skipped malformed legacy dates. HTTP 409 indicates a changed view. Restart from the beginning. Each page bounds response size. Ordering extracted timestamps can still require sorting the selected zone.

## Check the evidence

Each entry supplies a `source` reference containing the zone, record ID, type, revision operation, history sequence and optional original source string. Match the sequence to the corresponding record history entry and check each evidence anchor against its exact value. History sequences and revision operations are installation-specific. A source string is supplied by a writer and does not authenticate an external system. The optional label uses the record or purchase title. Evidence contains time fields only. A reference grants no access by itself.

- `recorded` preserves the exact `createdAt`, including any original offset.
- `reported` comes from an explicit `payload.occurredAt` on any record. This takes precedence over type-specific fields. A photo's `takenAt` yields `captured`. A message or email's `sentAt` yields `sent`.
- An event or booking start yields `scheduled`. A task or reminder deadline yields `due`. Both are plans. Neither confirms attendance or completion.
- A visit, purchase, repayment or reversal day yields `calendar`. Other records can carry an explicit calendar `date`. A trip start day yields `plannedDay`. A day without a time stays separate from `occurredAt`.

The endpoint does not combine people, traverse relations, resolve private references or expand other zones. Guest links, API tokens and scoped app grants cannot read this view. Discard cached results when access ends.

The SDK exposes `client.timelineHistory({ axis: "occurred", limit: 20 })`. Pass `after` with the same filters to resume and restart the query after a snapshot change.

## Compare selected zones

To see a personal diary and a trip together, send `POST /v1/timeline/history` with JSON containing `zoneIds` and the same filters as above. This is an owner-only read. Select 1 to 16 distinct zone IDs on a single account. The request body determines the exact set. The current zone in the SDK is never added implicitly. Missing or foreign zones cause the entire request to fail with HTTP 404. The service rechecks ownership and the active session before returning.

```ts
const query = { zoneIds: [diaryId, tripId], axis: 'occurred' as const, limit: 20 };
const page = await client.multiZoneHistory(query);
for (const item of page.items) {
  // Display the selected zone's name alongside the time and evidence role.
  render(item.source.zoneId, item.source.recordId, item);
}
if (page.next) {
  const following = await client.multiZoneHistory({ ...query, after: page.next });
}
```

The page returns sorted `zoneIds` in place of `zoneId`. Each entry retains its original `source.zoneId`. Key rows by both zone and record ID even when two imports have identical IDs or source strings. Equal times sort by ascending zone ID and then record ID. One cursor covers the entire result set. Reordering the same zone selection is safe. Changing the set, changing filters, or editing any selected zone invalidates the cursor with HTTP 409. Discard partial results and restart. Activity in unselected zones does not invalidate pagination.

The service can sort records across all selected zones on each page. Narrow large views by type, source or time. This is a transient account-private view. No rows are copied, shared or linked, and guest zones and app grants cannot expand its scope.

## Offline event comparison

Use the offline SDK for a read-only comparison of explicitly selected owner
replicas in one private SQLite database. Authenticate the local user first.
Pass the exact driver instance used by each selected replica.

```ts
import { previewEventTimeline } from '@tupa/sdk/offline';

const preview = previewEventTimeline(driver, {
  origin,
  accountId,
  zones: [
    { zoneId: personalId, replica: personal },
    { zoneId: tripId, replica: trip },
  ],
  timeZone: 'America/New_York',
  fromDay: '2026-11-01',
  toDay: '2026-11-08',
});
```

This synchronous operation reads a single SQLite snapshot. Run it off the
UI thread. Select 1–16 distinct owner zones. It refuses invitations, other
accounts, different databases and locally locked scopes. It reads only live
`tupa.event` rows including pending edits. The default scan budget covers
2,048 live events across these replicas before date filtering. Set
`maxEvents` to a positive integer up to 10,000. Exceeding the budget fails
the preview without silently returning incomplete groups.

`entries` includes every event whose start in the requested IANA timezone
falls on or after `fromDay` and before `toDay`. The display time can repeat
at a daylight saving transition. Keep the exact UTC start for ordering.
Calendar imports that represented a date as UTC midnight still represent
that instant. The preview cannot infer an all-day event or prove attendance.

`candidates` groups records in at least two selected zones only when a
nonempty explicit `eventUid` and exact start instant agree. Equivalent UTC
offsets match. A title alone or the same wall time at different offsets never
identifies an occurrence. Keep both zone and record IDs for each member.

- `same_schedule` indicates matching titles, end instants and status.
- `different_details` indicates a discrepancy, including a changed cancellation state.
- `multiple_in_zone` indicates ambiguous membership within a single zone.

These are review hints. UIDs are supplied by writers and can collide.
The comparison leaves all rows visible and never merges, deletes, links
or cancels an event. Compare the original records before acting. Recompute
after edits and discard the private result when access changes.
