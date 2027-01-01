# Read-only connectors

A connector reads a snapshot the user selected. The runner imports new or changed items into one owner zone through the existing sync API. It never writes back to the source. No mailbox access, hosted service or network calendar subscription is required.

## Read a local calendar

Use a previously authenticated owner session, an explicit destination zone and an app-private database file. Choose a stable, nonsecret source ID for this calendar. Keep it when moving the file. Assign separate IDs to distinct calendars, even if their event UIDs can overlap.

```ts
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import type { TupaClient } from '@tupa/sdk';
import { ConnectorRunner, icsConnector } from '@tupa/sdk/connector';
import { sqliteDriver } from '@tupa/sdk/offline';

async function importCalendar(
  client: TupaClient,
  origin: string,
  zoneId: string,
  calendarPath: string,
  checkpointPath: string,
) {
  const { id: accountId } = await client.account();
  const db = new DatabaseSync(checkpointPath);
  try {
    const runner = new ConnectorRunner(
      sqliteDriver(db),
      { origin, accountId, zoneId },
      client,
      'personal-calendar',
      icsConnector(() => readFile(calendarPath, 'utf8')),
    );
    const report = await runner.run();
    return { report, status: runner.status() };
  } finally {
    db.close();
  }
}
```

Call once on demand or from a scheduled job. Use one scheduler per source. Concurrent calls on the same runner share a promise and the first call’s write budget. Use `run({maxWrites: 50})` to limit remote writes per invocation. Repeat while the result has `more: true`. The source is read and validated again on each call. Checkpoints follow stable keys across row reordering. A second process racing a checkpoint update can receive `connector_busy`. Retry after the other process finishes. Recreate the runner when switching sessions. Use an owner account, never a guest, app or AI token.

## What changes

- Each run validates the snapshot before sending operations. See [calendar snapshots](connector-calendar.md) for named IANA time zones and bounded daily or weekly series. Floating times, missing or ambiguous local times and unsupported recurrence exceptions require review before import.
- A changed event keeps its record ID. A higher SEQUENCE wins first, then DTSTAMP. An older revision is stale. Two payloads claiming the same nonempty revision are ambiguous. If neither marker exists, snapshots are applied in the order supplied. Choose a trustworthy export order in this case.
- An omitted event stays in Tupa. A cancellation with a complete event sets the supplied status. The runner never deletes or restores records. Omitting an optional field on a newer event clears that connector-managed field.
- Checkpoints are isolated by host, owner, zone, source ID, adapter kind and record type. The immutable record source includes a digest of this identity and the external key. The imported payload still contains the event UID and personal content. Protect both the source file and the checkpoint database, including its journals.
- Changes use one operation per item. SQLite saves the exact operation before sending it. A failed request stops the run. Rerun with the same database to replay pending operations before processing the next valid snapshot, even if the previously submitted event was omitted. Replaying a committed operation returns the original receipt. Unchanged snapshots need no record requests.

## Review the result

`run()` returns created, updated, unchanged and stale counts plus a conflicts array. `status()` counts confirmed items, pending operations and blocked items. An item previously confirmed can also have a pending update or a block.

Updates include both the last confirmed revision and operation ID. A different current operation blocks the update even when a lower field clock left the revision unchanged. Upgrade the host before using conditional updates. Never retry without the preconditions.

An `edited` conflict means the destination changed. A `duplicate` conflict can result from losing the checkpoint while the original record remains on the host. Both block further automatic writes for that source item. Other items continue syncing. An `ambiguous` conflict means that two payloads claim one nonempty source revision. Export a newer source revision or review the conflicting item.

### Resolve a conflict

Use `report.conflicts` for the current snapshot. `runner.holds()` lists durable blocks and items the user chose to ignore. Never log the review object or use an automatic fallback choice.

```ts
const review = await runner.review(conflict.source);
// Display review.current, review.proposed and review.unset to the user.
// Preserve this exact object while waiting for their explicit selection.
const choice = await askUser(review);
await runner.resolve(review, choice);
```

- `keep-cloud` preserves the remote record and ignores further changes to this item across restarts. Review it again through `holds()` to resume.
- `use-source` applies the displayed managed fields and removes only those shown in `unset`. Other fields remain intact. If the values already match, the runner adopts the confirmed revision without a write. Deleted records must be restored separately before choosing this option.
- Resolution rechecks the selected source item, local checkpoint, destination record and operation ID. A stale review or a conflicting remote write requires a new review. A network failure after staging is recoverable with the normal retry path.
- The owner-only `GET /v1/records/connector-target` endpoint takes `type` and `source` query parameters. The source must be a `connector:v1:` prefix followed by 64 lowercase hexadecimal digits. The response contains `record` and its current `op`, including tombstones. A zone or type mismatch returns 404.

### CSV and JSON tables

Use `tableConnector('csv', readText)` or `tableConnector('json', readText)`. The default mapping creates notes from `uid`, `title`, `content` and an optional `revision`. Keys are stable nonempty strings. Quoted CSV supports commas, doubled quotes and multiline values. JSON accepts an array of objects. UTF-8 BOMs are accepted.

```csv
uid,revision,title,content
note-7,10,"Trip, day one","Visit the museum"
```

Set a mapping as the third SDK argument or in `TUPA_CONNECTOR_MAPPING` for the CLI. For example, import task names and completion flags from a CSV with columns `id,version,name,complete` using the following configuration.

```json
{
  "type": "tupa.task",
  "key": "id",
  "revision": "version",
  "fields": {
    "title": "name",
    "done": { "column": "complete", "as": "boolean", "omitEmpty": true }
  }
}
```

Only mapped fields are imported. The default conversion requires text. The alternatives are `number`, `boolean` (true or false) and `json` (a JSON-encoded cell, or a structured JSON value). Each mapped column must exist. With `omitEmpty`, an empty string or null removes that optional field on an update. Keep identifiers and large integers as text. Use a consistent revision format per source. Nonnegative integer revisions sort numerically, other strings sort lexically. Files without revisions must arrive in order. Adding or removing mapped columns changes the contract and requires a new source identity. A new source creates independent records.

## Write another adapter

Implement `Connector` with a stable versioned `kind`, target record `type`, the full set of managed top-level `fields` and an async `read()` returning items with `key`, `revision` and `payload`. Use stable external IDs and lexically sortable revisions, or the empty string for unversioned snapshots. Keep the adapter's fields fixed and include every optional field it can manage. The adapter owns reading and parsing. The runner owns the cloud session, checkpoints and writes. Give adapters only the source access selected by the user. This interface does not sandbox untrusted code.

The loopback HTTP tests in `packages/typescript/sdk/src/connector.test.ts` cover real calendar files, persistent restart, interrupted transport, user edits, duplicate sources, account isolation and malformed input.

## Run an explicit local file import

Build with `pnpm build`. Supply the following environment to the one-shot process. Use a secret store for the session credential. The CLI never loads a project environment file.

| Setting                | Value                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------- |
| TUPA_ORIGIN            | HTTPS installation origin or loopback HTTP                                         |
| TUPA_CONNECTOR_TOKEN   | A current account session access token                                             |
| TUPA_CONNECTOR_ACCOUNT | Account ID from `GET /v1/me`                                                       |
| TUPA_CONNECTOR_ZONE    | Destination zone UUID. All zone readers may see imported records and history.      |
| TUPA_CONNECTOR_SOURCE  | Stable identifier unique to the source within this account and zone                |
| TUPA_CONNECTOR_STATE   | Absolute path to an existing private directory outside the sources (0700 on POSIX) |

```sh
node dist/connect.mjs ics /private/calendar.ics
node dist/connect.mjs eml /private/mail
node dist/connect.mjs vcard /private/contacts.vcf
node dist/connect.mjs markdown /private/notes
node dist/connect.mjs csv /private/notes.csv
node dist/connect.mjs json /private/notes.json
```

Select only trusted, stationary UTF-8 files. The calendar and contact adapters read a single file with stable UIDs. The email and Markdown adapters accept one file or a flat directory of visible .eml or .md files. They reject file links, ignore subdirectories, and require each source file to be at most 16 MiB. The server's record size limit still applies. Markdown keeps the full text as one note per filename, including front matter. A rename creates a new source item. Email uses Message-ID. A changed message with the same ID is a conflict. Only the parsed message fields and supported calendar invitation data are synchronized. Attachments and the original message stay at the source. Keep original files and private checkpoints backed up.

The CLI prints counts only. Exit codes are 0 for success, 2 for conflicts requiring review and 1 for a failure. Writes are individually acknowledged. An interrupted run may have committed a prefix. Rerun with the same settings and state. No missing item causes a cloud deletion. Different users and source collections need distinct state scopes. Use the SDK to examine individual conflicts.

## Repeat local scans

Run `node dist/connect.mjs markdown /private/notes --watch 300` in the foreground to scan immediately, then wait five minutes after each pass. The interval accepts 10 to 86,400 whole seconds. The input and mapping are the same as for a single run. No schedule is installed on the host. Publish complete files by atomic rename and keep the state directory outside the watched folder. Each pass validates the full snapshot and writes only changed items. Missing files never delete records.

A watcher allows 100 writes per pass by default. Set `TUPA_CONNECTOR_MAX_WRITES` to any positive safe integer to control the budget in either mode. A single run without this setting has no configured budget. A `more` result means another pass is needed. Blocked items require review. Failures on temporary network errors, rate limits and service outages are retried up to five times with backoff. An expired credential, rejected input or exhausted retry budget stops the command. Each HTTP request times out after one minute.

Use a separate private state directory for each concurrent CLI process. A local SQLite lock prevents simultaneous CLI scans in the same directory. Stop with Ctrl+C or SIGTERM and resume with the same configuration and checkpoint directory. A pending operation can be replayed safely after a restart. Protect the state directory and inject a current session privately on restart.

## Incremental Maildir

Use the same private checkpoint settings as the other file connectors.

```sh
node dist/connect.mjs maildir /private/Maildir
node dist/connect.mjs maildir /private/Maildir --watch 120
```

The importer enumerates visible files in `cur` and `new`, reads at most 16
messages per page, and ignores `tmp`. Each pass inspects directory entries
again but only opens the selected page. Select a stationary UTF-8 Maildir
without links. Preserve its original bytes separately. The same Message-ID
identifies a message after folder or flag changes. A changed body with that ID
requires review. Use one source ID per mailbox.

A run processes one page. Repeat while `more` is true. Each page validates
before writing. The private cursor advances only after that page finishes.
A failed read, interrupted request or exhausted write budget leaves the page
available for retry. Previously acknowledged items are idempotent. After the
last page the cursor wraps to the start, so moved or newly inserted files
before the previous cursor are reconsidered. A watcher processes one page per
interval. Allow enough intervals to traverse the whole mailbox.

Custom adapters can supply `page(after)` returning `{items,next?}`. Use an
empty string for the initial cursor and strictly increasing strings for
subsequent pages. Omit `next` at the end of a pass. Keep source keys unique
and stable. Conflict review can traverse all pages.

## Preview source omissions

```sh
node dist/connect.mjs maildir /private/Maildir --preview-missing
```

This explicit scan works for all file formats. It reports counts only and
sends no record requests. In the SDK, `await runner.previewMissing({limit:50})`
returns `examined`, private `missing` entries with local checkpoint record IDs
and source digests, and an optional `next` cursor. Supply that cursor as
`after` until exhausted. Limits range from 1 to 500 confirmed checkpoints.
Pending, blocked and ignored entries are excluded. This compares against a
complete source traversal per preview page without advancing the import cursor.
A moving mailbox or incomplete export can make the preview stale. Check the
source and destination separately. No deletion, tombstone or cloud edit is
inferred from absence.

## One scheduled wake at a time

Use `--due` from a host scheduler that may start a fresh process on every
wake. The command checks its private SQLite schedule, imports at most one
pass if eligible, prints counts and exits. It installs no timers. For example,
call this command from a task that wakes once per minute.

```sh
node dist/connect.mjs markdown /private/notes --due 900
```

An eligible completed pass defers the next scan by 900 seconds. The interval
accepts 10 to 86,400 seconds. The next wake can immediately continue a
partial page or a pass with more pages. The default write budget is 100 and
`TUPA_CONNECTOR_MAX_WRITES` still applies. Scheduled Markdown directory
scans enumerate filenames but open at most 16 files per page in normalized
filename order. After the last page, the next cycle starts from the beginning.
New or renamed files that sort before the cursor wait until the next cycle.

The process lock covers both schedule and checkpoint updates. A kill before
completion leaves the pass eligible with the last acknowledged checkpoint.
Restarts honor the delay saved for the host, owner, zone, source, adapter
kind and record type. A clock earlier than the last recorded completion permits
another attempt. Never use a path, password or access token as a source ID.

A temporary network failure, unavailable file or changed source records a
retry delay and exits with code 1. Up to five retries use the same backoff
as the foreground watcher. Invalid input, lost permission or exhausted retries
pause scheduled scans. A paused invocation returns code 1 without importing.
A not-yet-due invocation returns 0 and reports `skipped` and `nextInMs`.
A completed pass with conflicts returns 2. Interrupted runs leave checkpoint
data intact. Missing items never imply deletion, including an empty directory.

After reviewing the source and fixing the failure, run once with
`--resume 900` to bypass a saved delay or pause and restart the retry count.
Use `--due 900` on subsequent wakes. Resuming retains the checkpoint,
review holds and all staged operations. A manual run or foreground watcher
ignores scheduled delays and does not clear them. Choose a single mode for
normal operation.
