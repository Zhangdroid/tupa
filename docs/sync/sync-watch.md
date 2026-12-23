# Watch one zone for changes

Use `GET /v1/sync/watch?cursor=0&waitMs=15000` to wake a connected client when its selected zone has committed changes. A watch is a single JSON response. The server returns `{"changed":true}` when the durable feed has an entry after the supplied cursor. It returns `{"changed":false}` when the wait ends with no new entry. It sends no record, source identifier, sequence number, activity count or next cursor.

Use the same authentication and zone selection as [ordinary sync](../data/protocol.md#sync-and-storage-lifecycle). An account session can watch an owned zone. Scoped read and write credentials stay within their grants. Guests must specify an authorized shared zone, including temporary read-only shares. Use the separate guest listener when configured. App evidence, proposal and personal projection credentials cannot watch. The server checks permission again before every response, including timeout responses. Expiry or revocation during a wait causes denial on the next wake or timeout.

The server also rechecks app credentials and personal tokens before returning record, search, timeline and sync pages.

App credentials receive a hint only for changes to types they can read as whole records, including deletions. Field-only grants do not open the sync feed. A zero-wait app check reads the zone cursor and tests visibility in one indexed query without fetching record contents.

## Client loop

1. Run ordinary sync at startup and after reconnecting. Persist the resulting cursor only after committing each page locally. Keep pending edits until acknowledged.
2. While online, send one watch per active zone using its last committed cursor. Use a nonnegative safe integer, default 0. `waitMs` is an integer from 0 to 25000, default 15000. Zero requests an immediate check. Use a request and proxy timeout longer than the wait plus network time.
3. On `changed: true`, resume normal sync from the saved cursor and pull until caught up. On `changed: false`, renew the watch with the same cursor. A watch never acknowledges a change. Repeating one is safe.
4. Cancel with an abort signal when the app goes offline, switches zones or signs out. A closed connection can deliver no response. On transport failure back off with jitter, then resume ordinary sync. On 401 refresh credentials only when authorized. Stop on unresolved authentication failure, 403 or a missing zone. Never retry with a broader credential or another zone.

```ts
const controller = new AbortController();
const hint = await client.watchSync(lastCommittedCursor, 15000, controller.signal);
if (hint.changed) await replica.sync();
```

## Host behavior

Successful local writes can wake a watch immediately. A partially committed batch also prompts a fresh feed check. A wake is only a hint. Each request reads the selected zone's indexed change sequence on entry and checks again at its deadline. While waiting, devices on the same host share periodic checks per active zone to detect commits from other processes or worker instances. The fallback interval is two seconds. No polling is scheduled for an idle zone.

The in-process notifier retains no credentials or records and has no durable state. Each request owns its timer and cancels its subscription on disconnect or completion. Hosts can replace the `ChangeHints` implementation in [sync-watch.ts](../../server/records/sync-watch.ts) while keeping HTTP behavior and authorization checks intact. Clients that cannot hold a long poll can continue using ordinary sync.
