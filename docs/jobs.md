# Durable background work

Self-hosted Node and Workers use the same [queue](../server/jobs/queue.ts) and SQLite or D1 transactions. No external broker is required. Trusted server code registers handlers by kind. Clients may request a narrow operation. They cannot choose a handler, script, SQL, destination, input records or execution credentials.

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
- `queued` includes delayed retries and intermediate checkpoints. `running` identifies an outstanding lease. `succeeded` means dispatch finished. Check `GET /v1/memory/status` for remaining record work and indexing failures. Its pending count includes active dispatch jobs. A scan ending in `failed` or `cancelled` may have dispatched only part of the zone. After fixing the cause, submit a new key for a fresh pass.
- Node's index loop and the Workers scheduled handler advance the queue. Hosts without a timer can call `POST /v1/memory/process` with `{"limit":2}` to advance one scan step in the selected zone and process up to two records. The returned counters count record indexing only. The original `POST /v1/memory/reindex` remains available for immediate whole-zone scheduling.

## Implement a trusted handler

Use `queue(db, kind)` with a fixed internal kind. Submit a stable key scoped to that kind and zone. Setting the singleton flag limits the zone to one active singleton of that kind. Summary and idempotency rows persist until zone deletion. Keys and cursors should be opaque identifiers without personal content.

Call `run(handler, zone?)` once per bounded step. An omitted zone lets the host process any eligible zone. Each claim has a 60-second lease based on database time. Renew before expiry during long reads and stop if renewal fails. Prepare a bounded batch of database writes and an optional next cursor. Every write must include the supplied SQL condition and its parameters, as in [the reindex handler](../server/jobs/reindex.ts). The transaction validates the lease before applying effects and progress. Expired or cancelled workers lose write authority. Exceptions roll back the batch. Retries wait 30, 60 and 120 seconds. A fourth failed attempt leaves the job failed. A crashed worker consumes an attempt and becomes recoverable after its lease expires.

Processing is at least once. An external service cannot participate in the database transaction. Handlers with external effects must use destination-side idempotency and independent cancellation checks. The built-in dispatcher has only guarded local database effects.

## SDK and diagnostics

Call `client.scheduleReindex(key)`, `client.reindexStatus(id)` and `client.cancelReindex(id)` with the same owner session and zone. The SDK validates the returned job. Keep the original UUIDv7 key until submission is acknowledged.

On a stopped local copy, `node scripts/tupa.mjs doctor --data /private/stopped` reports aggregate dispatcher counts under `jobs` separately from the memory record `queue`. Failed job history is reported as `failed_background_jobs` even after a new dispatch succeeds. Job keys and cursor values are omitted.
