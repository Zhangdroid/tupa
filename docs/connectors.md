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

Call once on demand or from a scheduled job. Use one scheduler per source. Concurrent calls on the same runner share a promise. A second process racing a checkpoint update can receive `connector_busy`. Retry after the other process finishes. Recreate the runner when switching sessions. Use an owner account, never a guest, app or AI token.

## What changes

- Each run validates the snapshot before sending operations. The ICS adapter accepts UTF-8 VCALENDAR with one stable UID per event, summary and UTC or date-only start. It reads optional end, description, status, sequence and UTC timestamp. It unfolds continuation lines and ignores nested alarms. Date-only values map to midnight UTC. It rejects duplicate UIDs, floating dates, TZID conversion, duration-based ends and recurrence rules or exceptions. Export individual occurrences with unique UIDs when needed.
- A changed event keeps its record ID. A higher SEQUENCE wins first, then DTSTAMP. An older revision is stale. Two payloads claiming the same nonempty revision are ambiguous. If neither marker exists, snapshots are applied in the order supplied. Choose a trustworthy export order in this case.
- An omitted event stays in Tupa. A cancellation with a complete event sets the supplied status. The runner never deletes or restores records. Omitting an optional field on a newer event clears that connector-managed field.
- Checkpoints are isolated by host, owner, zone, source ID, adapter kind and record type. The immutable record source includes a digest of this identity and the external key. The imported payload still contains the event UID and personal content. Protect both the source file and the checkpoint database, including its journals.
- Changes use one operation per item. SQLite saves the exact operation before sending it. A failed request stops the run. Rerun with the same database to replay pending operations before processing the next valid snapshot, even if the previously submitted event was omitted. Replaying a committed operation returns the original receipt. Unchanged snapshots need no record requests.

## Review the result

`run()` returns created, updated, unchanged and stale counts plus a conflicts array. `status()` counts confirmed items, pending operations and blocked items. An item previously confirmed can also have a pending update or a block.

Updates include both the last confirmed revision and operation ID. A different current operation blocks the update even when a lower field clock left the revision unchanged. Upgrade the host before using conditional updates. Never retry without the preconditions.

An `edited` conflict means the destination changed. A `duplicate` conflict can result from losing the checkpoint while the host still has the original record. The runner blocks further writes for that source item. Other items continue syncing. Use the reported source string with the records API's source filter, including a separate query for tombstones, to review it. Preserve the user's edits and reconcile manually. Automatic adoption and unblocking are outside this version. An `ambiguous` conflict can be resolved by exporting a newer source revision. Do not log payloads or raw error responses.

## Write another adapter

Implement `Connector` with a stable versioned `kind`, target record `type`, the full set of managed top-level `fields` and an async `read()` returning items with `key`, `revision` and `payload`. Use stable external IDs and lexically sortable revisions, or the empty string for unversioned snapshots. Keep the adapter's fields fixed and include every optional field it can manage. The adapter owns reading and parsing. The runner owns the cloud session, checkpoints and writes. Give adapters only the source access selected by the user. This interface does not sandbox untrusted code.

The loopback HTTP tests in `packages/sdk/src/connector.test.ts` cover real calendar files, persistent restart, interrupted transport, user edits, duplicate sources, account isolation and malformed input.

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
```

Select only trusted, stationary UTF-8 files. The calendar and contact adapters read a single file with stable UIDs. The email and Markdown adapters accept one file or a flat directory of visible .eml or .md files. They reject file links, ignore subdirectories, and require each source file to be at most 16 MiB. The server's record size limit still applies. Markdown keeps the full text as one note per filename, including front matter. A rename creates a new source item. Email uses Message-ID. A changed message with the same ID is a conflict. Only the parsed message fields and supported calendar invitation data are synchronized. Attachments and the original message stay at the source. Keep original files and private checkpoints backed up.

The CLI prints counts only. Exit codes are 0 for success, 2 for conflicts requiring review and 1 for a failure. Writes are individually acknowledged. An interrupted run may have committed a prefix. Rerun with the same settings and state. No missing item causes a cloud deletion. Different users and source collections need distinct state scopes. Use the SDK to examine individual conflicts.
