# Durable background work

Self-hosted Node and Workers use the same [queue](../../server/jobs/queue.ts) and SQLite or D1 transactions. No external broker is required. Trusted server code registers handlers by kind. Clients may request a narrow operation. They cannot choose a handler, script, SQL, destination, input records or execution credentials.

## Rebuild an index in batches

With a signed-in owner session, select a zone with `X-Zone-Id`. Omitting it selects the session's default zone. Generate a UUIDv7 once per request and retain it across network retries.

```http
POST /v1/memory/reindex/jobs
Content-Type: application/json

{"key":"0195da02-8dc0-7fab-8691-9e8fd6b30f0a"}
```

The server returns HTTP 202 and the current job. A repeated key in the same zone returns the existing job, including terminal states. A different key while another scan is active returns 409. The account can submit up to three new requests in 15 minutes. Guest credentials, app grants and API tokens cannot manage jobs. Another zone sees a missing job.

- Read the job with `GET /v1/memory/reindex/jobs/{id}`. The response includes the job ID, request key, kind, state, number of records scheduled, attempts on the current batch and UTC creation and update times in milliseconds. Internal cursors, leases, errors and record data stay private.
- Cancel with `DELETE /v1/memory/reindex/jobs/{id}`. Cancellation stops future dispatches. The response is the actual final state, including a completion that won a race against cancellation. Repeated cancellation is safe. Records already queued continue normal indexing.
- The scheduler scans up to 64 live records per step. Each tick checkpoints the last ID and schedules current revisions together. Existing pending jobs retain their leases and retry timers. Edits and tombstones use the same transactional indexing triggers as usual. `scheduled` counts selected records, including work already pending.
- `queued` includes delayed retries and intermediate checkpoints. `running` identifies an outstanding lease. `succeeded` means dispatch finished. Check `GET /v1/memory/status` for remaining record work and indexing failures. Its pending count includes active dispatch jobs. A scan ending in `failed` or `cancelled` may have dispatched only part of the zone. After fixing the cause, resume a failed dispatch from its checkpoint or submit a new key for a fresh pass. Cancellation stays terminal.
- Node's index loop and the Workers scheduled handler advance the queue. Hosts without a timer can call `POST /v1/memory/process` with `{"limit":2}` to advance one scan step in the selected zone and process up to two records. The returned counters count record indexing only. The original `POST /v1/memory/reindex` remains available for immediate whole-zone scheduling.

## Diagnose and resume a failed dispatch

Use the same owner session and zone. Call `GET /v1/memory/reindex/jobs` or `client.reindexJobs({ state: 'failed', limit: 20 })`. Omit `state` for the entire history or filter by one exact state. The default limit is 20, with a range of 1 to 50. Items are ordered by descending job ID. Pass `next` as `after` with the same filters until the response omits it. A job can change state between pages.

Each version 1 response includes zone-wide `counts` by dispatch state, even on a filtered page. The separate `recordQueue` counts pending and failed record indexing operations. Dispatch completion does not guarantee that individual records indexed successfully. A subsequent scan may recover failed records. The history still includes previous failed scans.

Each item includes the job summary plus `diagnostic`, `retryAt` and `canResume`. The diagnostic describes the observable queue state. Exception strings and document content are never stored for this purpose.

| Diagnostic           | Suggested action                                                                 |
| -------------------- | -------------------------------------------------------------------------------- |
| `ready`              | Check the scheduler if dispatch does not advance.                                |
| `retry_wait`         | Wait until `retryAt` in Unix milliseconds. This field is null in other states.   |
| `running`            | Allow the current worker to finish.                                              |
| `lease_expired`      | Let the scheduler reclaim the job. Check host interruptions if this repeats.     |
| `attempts_exhausted` | Check migration status, writable database space and host health before resuming. |
| `finished`           | Review the separate record queue.                                                |
| `cancelled`          | Use a new key only if the owner wants a fresh pass.                              |

After resolving the cause and confirming the selected job, send `POST /v1/memory/reindex/jobs/{id}/resume` with only `{"expectedUpdatedAt": 1780000000000}`. Supply the actual failed job's `updatedAt`. The SDK equivalent is `client.resumeReindex(job.id, job.updatedAt)`.

HTTP 202 returns the requeued dispatch. It retains its ID, request key, completed count and private checkpoint. It resets the current batch's retry budget and clears any abandoned lease. It does not reset per-record work. Only a failed job at the reviewed timestamp can resume, with a live owner session and no active competing scan in that zone. The version advances monotonically even if the wall clock stalls. A stale, repeated or conflicting request returns HTTP 409 without scheduling duplicate work. If a response was lost, reload the status before deciding whether another action is necessary.

## Implement a trusted handler

Use `queue(db, kind)` with a fixed internal kind. Submit a stable key scoped to that kind and zone. Setting the singleton flag limits the zone to one active singleton of that kind. Summary and idempotency rows persist until zone deletion. Keys and cursors should be opaque identifiers without personal content.

Call `run(handler, zone?)` once per bounded step. An omitted zone lets the host process any eligible zone. Each claim has a 60-second lease based on database time. Renew before expiry during long reads and stop if renewal fails. Prepare a bounded batch of database writes and an optional next cursor. Every write must include the supplied SQL condition and its parameters, as in [the reindex handler](../../server/jobs/reindex.ts). The transaction validates the lease before applying effects and progress. Expired or cancelled workers lose write authority. Exceptions roll back the batch. Retries wait 30, 60 and 120 seconds. A fourth failed attempt leaves the job failed. A crashed worker consumes an attempt and becomes recoverable after its lease expires.

Processing is at least once. An external service cannot participate in the database transaction. Handlers with external effects must use destination-side idempotency and independent cancellation checks. The built-in dispatcher has only guarded local database effects.

## SDK and diagnostics

Call `client.scheduleReindex(key)`, `client.reindexStatus(id)` and `client.cancelReindex(id)` with the same owner session and zone. The SDK validates the returned job. Keep the original UUIDv7 key until submission is acknowledged.

On a stopped local copy, `node scripts/tupa.mjs doctor --data /private/stopped` reports aggregate dispatcher counts under `jobs` separately from the memory record `queue`. Failed job history is reported as `failed_background_jobs` even after a new dispatch succeeds. Job keys and cursor values are omitted.

## Review individual records

Use an owner session and select the zone. `GET /v1/memory/index/records` lists only current live records with exhausted attempts by default. Supply `state=pending` for queued and running work or `state=partial` for completed indexes with omissions. For any list, pass `limit` from 1 to 50 and use the last page's optional `next` as `after`. IDs are ascending. Pages can change as work progresses. To inspect just one record use `?recordId=<uuid>` alone. Missing, deleted and out-of-scope IDs in an authorized zone return an empty list.

Each item identifies the record and its current revision. Diagnostics never return titles, document text, file keys, provider messages, credentials or lease tokens. Keep the private IDs out of public reports.

- `pending` includes `ready`, `running`, `lease_expired` and `retry_wait`. For the last case `retryAt` is a Unix timestamp in milliseconds. Let the scheduler continue.
- `failed` means the automatic attempt budget was exhausted. An existing partial result may still be searchable. A non-null `expectedDue` is a version check for a reviewed retry. It does not promise another automatic attempt.
- `partial` without queued work indicates a content or processing limitation. Check the original format, length, page count or OCR configuration. Unsupported and unreadable files cannot be retried through this endpoint. Fix the source or configuration before requesting a new index.
- A single record can also be `indexed` or `missing` from both the queue and index. For the latter, check the installation and reindex dispatcher.
- `issue` may include `media`, `embedding`, `media_and_embedding` or a specific document skip reason. Treat it as a hint from the available index. Generic `indexing` means the precise cause is unavailable. A successful replacement clears prior failure information.

### Retry a reviewed set

```ts
const page = await client.indexRecords({ state: 'failed', limit: 20 });
const items = page.items.flatMap(({ id, revision, expectedDue }) =>
  expectedDue !== null && selectedIds.has(id) ? [{ id, revision, expectedDue }] : [],
);
if (confirmed && items.length) await client.retryIndexRecords({ zoneId: page.zoneId, items });
```

`POST /v1/memory/index/records/retry` takes the selected `zoneId` and 1 to 20 distinct `items` as above. Confirm the exact set after checking the cause. The ordinary scheduler can call the configured models again and incur costs. The operation does not change model selection, routing, consent or attempt limits.

HTTP 202 returns `{"version":1,"queued":2}` for two records. The current source revision, reviewed failure timestamp, exhausted attempts, absence of a lease and owner session must still match for the entire batch. HTTP 409 means the reviewed set can no longer be reset as requested. Refresh the page after a conflict or lost response. Never submit a fresh failure automatically. A successful reset leaves the current index available until replacement and does not wait for indexing.
