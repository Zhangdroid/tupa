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

## Coordinate device scheduling

`@tupa/sdk/reminder-dispatch` keeps a private SQLite outbox of scheduling and
cancellation commands. The app selects a complete set of records and devices
after checking the current user's access and device preferences. A target
can contain one, several or no devices. Use stable opaque device names made
of 1–128 ASCII letters, digits, underscores or dashes. Do not use a push token.
Provide the same routing plan to participating devices through an authorized
channel. The SDK leaves routing, timing and notification content to the app.

```ts
import { ReminderDispatch } from '@tupa/sdk/reminder-dispatch';

const dispatch = new ReminderDispatch(driver, scope, deviceId);
dispatch.refresh(replica, [
  { recordId: meetingId, devices: ['phone', 'tablet'] },
  { recordId: pickupId, devices: ['phone'] },
]);
for (const command of dispatch.pending()) {
  if (command.action === 'cancel') {
    await platform.cancel(command.key);
  } else {
    const current = dispatch.resolve(replica, command);
    if (!current) continue;
    await platform.replace(command.key, current.due, command);
  }
  dispatch.acknowledge(command);
}
```

Use the same private driver and exact replica scope. Pass a **complete** plan,
never a partial page. Omitted, retargeted, deleted, completed or cancelled
reminders generate cancellations for previous schedules. Refresh after local
edits and remote sync, including snoozes from other devices. A stable key lets
the platform replace a schedule. The command ID changes when a relevant field
clock changes. Commands and receipts carry no titles, messages or due dates.
The adapter resolves the current due instant and record ID locally.

- Serialize platform work per device and key. Use idempotent replace and cancel
  operations. `pending(limit)` returns cancellations first, with a default limit
  of 50 and maximum of 500. Failed or interrupted commands stay pending across
  restarts. A stale acknowledgement cannot dismiss a newer command.
- Before delivery, check access and call `resolve(replica, command)` again.
  Suppress stale callbacks and refresh the plan. Call
  `delivered(replica, command)` after actual delivery. It returns true only for
  the first current receipt and makes later callbacks for that version
  ineligible. A scheduling acknowledgement alone does not mark delivery.
  Device receipts remain local. A crash between a platform effect and its
  receipt requires platform idempotency.
- On sign-out or lost membership, stop the device worker, call
  `dispatch.revoke()` and drain cancellation commands. This works without
  reading the replica. It blocks existing workers and persists across restarts.
  Retry outstanding cancellations before releasing access to the private
  database. Once access is independently verified again, reopen the dispatcher,
  call `authorize()` and supply a fresh plan.
- Reconnect before relying on another device's changes. The cloud coordinates
  reminder state through ordinary record sync. A disconnected device cannot
  discover a remote cancellation or revocation early. No cross-device delivery
  receipt, lock-screen disclosure policy or automatic send is implied.
