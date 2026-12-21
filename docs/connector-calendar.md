# Calendar snapshots

The [read-only connector](connectors.md) accepts UTF-8 iCalendar files. Use
`icsConnector(readText)` or the existing `ics` file connector. This applies to
connector snapshots only. The separate one-shot import API and embedded email
calendar parser have their own format support.

```ics
BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:lesson@example.test
SEQUENCE:1
DTSTAMP:20260215T193000Z
DTSTART;TZID=America/New_York:20260301T090000
DTEND;TZID=America/New_York:20260301T100000
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Sunday lesson
END:VEVENT
END:VCALENDAR
```

This produces three events at 09:00 in New York. Their UTC starts are March 1
at 14:00, March 8 at 13:00 and March 15 at 13:00. Each lasts one hour.

## Supported dates

- A UTC value ends in `Z`. A local date-time requires a named IANA zone in
  `TZID`. The connector resolves each endpoint independently with the runtime's
  `Intl.DateTimeFormat` data. It stores UTC instants and the explicit start
  zone as `timeZone`. Keep timezone data up to date on the importing device.
- Date-only values map to midnight UTC. Both endpoints must use the same
  value type. An optional `DTEND` must be later than the start. An optional
  `DTSTAMP` must be a UTC date-time.
- Floating times, numeric zone offsets, unknown zones, embedded `VTIMEZONE`
  definitions combined with zoned events and `DURATION` are unsupported.
  Export UTC instants or named zones without embedded rules.
- `nonexistent_calendar_time` means the requested wall time was skipped.
  `ambiguous_calendar_time` means it occurs twice. The connector rejects
  the whole snapshot before writing. Select the intended instant explicitly
  in UTC or export separate events. A runtime without the named zone reports
  `invalid_calendar_timezone`.

## Bounded repetition

A single `RRULE` accepts `FREQ=DAILY` or `FREQ=WEEKLY`, a required `COUNT` of
1–128 including the first event and optional `INTERVAL` of 1–365. Starts
advance in local calendar days. With `DTEND` the original elapsed duration is
preserved, following [RFC 5545 §3.8.5.3](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.5.3).
The local end hour may change across a daylight saving transition.

For weekly rules, select weekdays explicitly with `BYDAY`. For example,
`RRULE:FREQ=WEEKLY;COUNT=6;BYDAY=MO,WE,FR` schedules six starts on Mondays,
Wednesdays and Fridays. Weeks start on Monday. `INTERVAL=2` selects every
other week. Weekdays before `DTSTART` in the first week are skipped. The
first start must match a selected weekday. The seven two-letter weekdays
are supported without ordinals, duplicates or custom week starts.
Every occurrence is resolved in the start zone. A gap or overlap anywhere
rejects the entire import.

Use `EXDATE` on a bounded series to omit original start times. Multiple lines
and comma-separated values are supported. Existing imports of excluded events
remain available for [missing-item review](connectors.md#preview-source-omissions).
A separate complete VEVENT with the same UID and an explicit `RECURRENCE-ID`
can move or cancel one occurrence. The identifier points to the original start.
The replacement supplies its own summary, start, end and revision. Increase its
sequence to update a prior import. Overrides can precede their master. Excluding
or moving an occurrence preserves every other occurrence's original key.

Use the same DATE or DATE-TIME value type for an exception and its series.
Duplicates, unknown dates, conflicting exceptions, `RANGE` parameters and
exceptions without a bounded master reject the whole snapshot. Other rule
keys, open-ended series, `EXRULE` and `RDATE` also reject the snapshot. The connector also rejects
expansions adding over 4,096 instances or over 16,777,216 repeated property
characters. Split a large export into stable sources. For unsupported rules,
export individual events with distinct stable UIDs.

The original UID identifies the first event. Later occurrences use the reserved
`tupa-occurrence:v1:` prefix, their ordinal and that UID. For a weekly rule
with multiple selected weekdays, the original local date replaces the ordinal.
Adding another weekday therefore keeps keys for existing later dates. Moving
a single instance with `RECURRENCE-ID` preserves its original key. Changing
the set of dates or switching between a single and multiple weekdays may
create new records and leave omitted instances for review. A shorter series or
an omitted UID leaves previous records in place. An import never infers deletion.

Use the [event timeline preview](history.md#offline-event-comparison) to
compare selected local calendar copies across zones.
