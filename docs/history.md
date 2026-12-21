# Historical timeline

Use `GET /v1/timeline/history` with an owner session and one selected zone. Apps can reuse the pure [timeline schema and field mapping](../packages/schemas/src/timeline.ts). This endpoint projects one entry per live record at its latest revision. Use `GET /v1/records/{id}/history` to inspect older versions and tombstones. The original `GET /v1/timeline` remains available for full record payloads.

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
