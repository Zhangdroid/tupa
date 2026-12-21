# Reminders across apps

Use the existing `tupa.reminder` record in a personal or shared zone. Anyone with access to that zone sees these reminders and edits to them. Keep private reminders in a personal zone. The optional `reminderV1` field stores the original time, a series UUIDv7, a zero-based occurrence and its current state. Simple records with only a title and due instant remain valid.

```ts
import { planReminders, reminderChange, dueReminders } from '@tupa/schemas/reminders';

const drafts = planReminders({
  seriesId,
  title: 'Read a chapter',
  timeZone: 'America/New_York',
  localStart: '2026-03-01T09:00:00',
  repeat: { frequency: 'weekly', interval: 1, count: 3 },
});
for (const draft of drafts) {
  replica.create(draft.type, draft.payload, draft.source);
}
const due = dueReminders(currentSnapshot);
```

Omit `repeat` for a single occurrence. Choose daily or weekly intervals for up to 128 occurrences per plan. The whole plan is validated before returning drafts. An ambiguous or missing local time at a daylight saving transition requires an explicit change. Each occurrence has its own source identity and absolute UTC due instant. Keep one stable series ID across retries. Reconcile by source before replaying a partially created plan. Use the replica's normal outbox to retry individual writes.

Use `reminderChange(record.payload, { snoozeUntil: laterInstant })` as a patch to postpone one scheduled occurrence. Use `'completed'` or `'cancelled'` instead to close it. The SDK helper refuses to snooze a closed occurrence. An authorized editor can revise or reopen a record through ordinary record APIs. Use revision checks and refresh after conflicts. Closing an occurrence removes it from the active time evidence shared with an app. The record and its history remain readable in the zone.

Recompute from the local snapshot on wake, sync, cancellation or access changes. Use zone ID and record ID as the local notification identity, replacing a scheduled alert when its due instant changes. No push provider is needed. The server synchronizes records without sending alerts or guaranteeing a single delivery across disconnected devices. Device scheduling is a separate client responsibility.
