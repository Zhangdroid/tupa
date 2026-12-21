# Review a local automation

Use `@tupa/sdk/automation` to suggest a task or one reminder for a scheduled
booking or event already present in an [offline replica](../sync/offline.md). The host
application chooses the exact source, output title, reminder offset, trigger
and review UI. The SDK does no background scanning, model calls, cloud requests
or notification delivery. Only an explicitly approved local creation enters
the normal sync outbox.

## Bind access to a single source

Open one `LocalAutomation` for the active owner's replica. A trusted, synchronous
callback must check current local authorization for the rule and source each
time. Return `undefined` if authorization is missing, revoked or uncertain.
It must not perform network I/O or start SQLite transactions. Keep the callback
and approval controls outside untrusted suggestions or model output.

```ts
import { LocalAutomation, type AutomationAccess } from '@tupa/sdk/automation';

const rules = new LocalAutomation(replica, scope, (ruleId, recordId) => {
  // Look up an independently authorized, current local decision.
  return permissions.current(ruleId, recordId) as AutomationAccess | undefined;
});
const result = await rules.preview(ruleId, recordId);
```

The callback returns an exact origin, account ID, zone ID, source record ID
(`recordId`), grant UUIDv7 (`grantId`), opaque grant revision, expiration in
Unix milliseconds (`expiresAt`) and a `rule`. The caller supplies the canonical
origin without a trailing slash. Issue a fresh grant revision whenever the
permission changes, including after reauthorization. This local decision
grants no server access and does not replace host authentication. Do not
derive consent from a shared database, an account session or a record's mere
presence. Guests, cross-zone actions and arbitrary patches are unsupported.

An example rule chosen by the owner for a particular authorized booking:

```ts
const rule = {
  id: ruleId, // Stable UUIDv7
  sourceType: 'tupa.booking',
  target: 'tupa.reminder',
  title: 'Check in',
  offsetMinutes: -90,
};
```

The other supported source type is `tupa.event`. A reminder requires an explicit
integer offset in elapsed minutes relative to the source start instant.
Negative offsets are earlier. A task uses `target: 'tupa.task'` and omits the
offset. The title comes from the approved rule. Source titles, notes, addresses
and other fields are never copied to the new record. The output follows the
[reviewed task format](reviewed-drafts.md) or the single-occurrence
[reminder format](../data/reminders.md).

## Review and approve

An absent, deleted, cancelled, completed, mismatched or unscheduled source is
ineligible. Missing authorization fails before reading the source. An existing
output returns its ID. Only a `review` result contains a new draft.

```ts
if (result.state === 'review') {
  const shown = result.preview;
  // Show the host, account, zone audience, source, start, and every draft field.
  const approved = await showReview(shown);
  if (!approved || !rules.isCurrent(shown)) {
    rules.cancel(shown);
  } else {
    const receipt = rules.approve(shown, {
      action: 'create',
      confirm: true,
      fingerprint: shown.fingerprint,
    });
  }
}
```

Render values as untrusted text. Call `isCurrent` after a source change, sync
or permission change. Close invalid reviews. `approve` independently rechecks
the live authorization and full local source snapshot inside the SQLite write
transaction. A changed draft, source, grant or rule requires fresh review.
Call `clear()` on sign-out, account switch or access loss. This also invalidates
in-flight previews. Reviews live in memory only. Reopen and review again after
restart. The fingerprint identifies a displayed draft and is not a credential.

Approval never edits the source or overwrites an existing output. An opaque
source digest derived from zone, rule ID, input ID and target type reserves
one output in that zone. It is visible in the new record. Concurrent approvals
sharing one database reuse the first record, including after restart. A
tombstone still reserves its identity. To deliberately create a distinct
suggestion, first review a new rule identity. Cancelling a preview never
removes an approved record or any pending edit.

An offline device cannot detect an unseen cloud edit or revocation. Refresh
the authoritative replica and permission state first whenever required by the
host. Two disconnected devices can approve separately before either syncs.
The server's source uniqueness check can reject the second creation. If the
replica holds both the remote record and a local duplicate, previews report
`ambiguous_automation_output` instead of choosing a record. Retain
its pending edit for explicit [conflict review](../sync/offline.md). Never silently
rewrite or discard it. Existing foreground or background sync settings still
govern when queued work reaches the server.

## Save rules and test their effect

Use `LocalRuleBook` for owner-chosen rule definitions that should survive a
restart. Pass the exact SQLite driver instance opened by the replica. Rule
storage is private to this origin, account, zone and device. The host supplies
the same independent synchronous authorization check described above.

```ts
import { LocalRuleBook } from '@tupa/sdk/automation';

const book = new LocalRuleBook(driver, replica, scope, currentAccess);
const saved = book.save(rule, { expectedRevision: null, paused: false });
const simulation = await book.simulate(rule.id, saved.revision, selectedIds);
const actions = book.open(rule.id, saved.revision);
const result = await actions.preview(rule.id, recordId);
// Use the separate explicit approval flow described above.
```

`expectedRevision: null` only creates a new ID. For edits, use the revision
from the displayed `get(id)` or `list(limit, afterId?)` result. The latter
returns up to 100 definitions ordered by ID. Pass the last ID to continue.
Use `setPaused(id, revision, true)` to pause and the returned revision with
`false` to resume. Each save creates a fresh revision. A stale save or review
fails even if a second connection paused and resumed an unchanged definition.
Refresh the rule before reviewing again. Pausing leaves prior outputs and the
sync queue intact.

Simulation accepts 1–64 distinct explicitly selected input IDs. Each step is
`unavailable` without current authorization, `ineligible` with a reason,
`existing`, or `would_create` with the proposed type, title and optional due
instant. No simulation result grants approval. Rendering, source selection
and any later review remain with the host. An edit to the rule requires
independent matching permission. Saving never issues or persists grants.
No timer is installed. No simulation or rule change creates cloud records.

Persist the database securely. Rule titles can contain personal data. Keep
simulation results in memory only. On sign-out, discard results, clear open
reviews and call `book.close()` to invalidate handles opened through this
book. A standalone `LocalAutomation` has no persistent pause state. Use the
book's `open` method consistently for saved rules.
