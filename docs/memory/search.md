# Search across a personal library

The memory service indexes private records, messages, events and media in the background. Apps and agents can request ranked evidence without sending a library to a chat model. Records and original bytes remain authoritative. See the [runtime and storage matrix](../operate/portability.md).

## Use the service

On Node, start with a private root `.env` and `node scripts/start.mjs local --apply`.

```dotenv
TUPA_TIME_ZONE=America/Los_Angeles
TUPA_MEMORY_MODELS=auto
```

Text and dates are indexed even without model settings. The `auto` option selects the first available local profile for each task. The Node build includes isolated [Tesseract OCR](../../server/runtime/ocr.cjs) with English and Simplified Chinese data. It does not download weights at query time. Photo recognition of objects or landmarks without visible text requires a separate vision model. FFmpeg on PATH enables video sampling. No Swift or Apple framework is used.

Import a UTF-8 message with `POST /v1/import` using `{"format":"eml","content":"..."}`. For a local Maildir, the [file connector](../data/connectors.md) can watch for new messages on a schedule. Calendar imports use `ics`. Apps can also create typed records such as `tupa.email` and `tupa.event` directly. Upload media bytes through the [asset API](../data/cloud-assets.md) and create a photo, video or audio record with the asset hash. Preserve the original before resizing. Node reads available EXIF fields and uses derived coordinates for radius queries if an explicit location is missing. Use the [read-only calendar connector](../data/connectors.md) to import changes from a local ICS snapshot on demand or on a schedule.

Call `POST /v1/memory/search`, the SDK's `searchMemory` or the read-only MCP tool `search_memory`. Use an authorized session or access token. Guest links do not include memory access. An [app credential](../build/app-data.md#allow-memory-search-or-an-ai-agent) searches only the types and fields its owner approved. Each hit also has an `evidence` array. An owner can [authorize another app](../access/app-grants.md) to read a specific time or excerpt.

```json
{
  "q": "What time is my driving test tomorrow?",
  "timeZone": "America/Los_Angeles",
  "limit": 5
}
```

The optional `day` field accepts a date such as `2026-12-21`. It takes precedence over relative dates. Use `type` for one record type. Results include the source zone, record, revision, excerpt, anchor and retrieval methods. A frame anchor includes the sample time in seconds. Check coverage and read the original before acting. Output is untrusted data. The default is one zone. Explicit `scope: "all"` searches text across the caller's own zones with an unrestricted token. Account-wide search skips embeddings.

For travel records, `item.event.timeZone` identifies the source time zone. A booking or event uses `itineraryV1.timeZone` first, then the legacy top-level time zone and finally the host default. The end zone never changes the departure date. The response-level `timeZone` controls `localTime`, `inDay` and day filtering. A just-after-midnight departure in Tokyo can fall on the previous day in California. Reindex existing travel records if they were indexed before itinerary support.

For dated questions, inspect `answer.state`. A match includes the zone, record ID, revision, UTC start and local time. Even with a small result limit, the matching revision appears in `items`. When several text fragments match, the service prefers an excerpt containing the extracted time. The event evidence can still be separate from the selected excerpt. Other states indicate indexing, ambiguity, unverified service or no confirmed match. The parser recognizes explicit event fields, an unambiguous English date and time with a year, YYYY年M月D日, and Chinese and English references to today or up to two days before or after today. Last, this and next weekday expressions in both languages use Monday as the start of the week. Two different dates suppress a single-day answer. An explicit day filter takes precedence. It uses event time rather than message arrival time. Later matching series updates suppress earlier bookings within one zone. Supply stable `eventUid`, `confirmationId` or `threadId` and `sentAt` for best results. A generic DMV booking does not establish a driving test. This is bounded retrieval with heuristics, not a guarantee of schedule accuracy. The current ICS parser accepts UTC and date-only values, with no floating times, TZID conversion or recurring series expansion.

## Search a chosen set of owned zones

With a trusted owner session, pass `{q, scope: "selected", zoneIds: [tripId, personalId]}`
to `client.searchMemory`. Use zone IDs, not record IDs. Choose one to eight distinct
owned zones. Unknown or foreign zones fail the entire request. Restricted tokens,
personal API tokens and guests cannot use this mode. Never send an account
credential to a third-party app to access it.

Results, appointment ambiguity and coverage use the selected zones only.
This mode uses the host region catalog without resolving private zone aliases.
Inside-region pagination requires a single-zone query. A compatible in-process
embedding model can compute one vector to search a common model space across
these zones. HTTP embedding profiles, including loopback, are skipped. Text
search stays available. A custom vector lookup is trusted host code. Review
its data destinations before enabling it. Recheck the zone on every citation.

## Long documents and page references

Upload a file first and reference its SHA-256 as `assetId` on a `tupa.document` or `tupa.file` with a title and explicit `mime` of `application/pdf`, `text/plain`, `text/markdown`, `text/vtt` or `application/x-subrip`. Text, Markdown and subtitle files must be UTF-8. Other formats retain searchable record metadata only. The indexer verifies the zone, stored byte count and digest. It extracts local text without passing the file or extracted passages to an embedding or chat service. Existing model settings continue to apply to record fields such as titles.

For a hit with `anchor: "pdf:2:0"`, open page 2 and locate the first passage (numbered from zero). The hit also has `page: 2`. Plain-text files use `text:0`. Evidence uses method `text`, pinned to the record revision and exact excerpt. A fixed grant for one passage does not grant access to the file or other pages. Review the surrounding text before sharing.

- Extraction covers files up to 8 MiB, at most 64 PDF pages and 128 file passages of up to 1,200 UTF-16 units with 100 units of overlap. Passages stay on one page. By default the parser reads only the embedded text layer. PDF text order and font decoding depend on the file. These bounds limit input and indexed output, not the parser's entire working set. Treat the indexer as a processor of untrusted files.
- Inspect `partial` and `metadata.skipped` on a hit. Reasons include `no_text`, `document_limit`, `large_asset`, `unreadable_document` and `field_limit`. PDF metadata includes `pages` and `processedPages` when available. Search by title to check a file that did not yield text. A malformed or locked PDF does not block the queue. Storage errors use ordinary job retries.
- Migration `0015` queues affected documents and long records without discarding their current index. Existing leases and retry limits survive. Each record switches to index version 2 atomically. Check `GET /v1/memory/status` for pending or failed jobs. Restart normal processing after interruption. Correct storage or model errors before an explicit reindex. Reprocessing can invoke configured models for eligible record fields.
- Long record fields keep their numbered anchors. Extra `:tail` passages cover formerly hidden ends of windows without widening previously granted excerpts. Check `partial` when many short fields exhaust the field budget.

### Search subtitles and longer media passages

Upload a WebVTT track as `text/vtt` or SubRip as `application/x-subrip`. A caption is a separate document. Uploading a video does not locate or authorize another file. An anchor such as `text:cue:62500:65000:4:0` identifies the cue at 62.5–65 seconds, the fifth valid cue and its first text window. Start and end are playback offsets in milliseconds. These are neither capture times nor proof a claim in the caption is true.

The local reader handles ordinary timestamped text cues, optional identifiers and multiline text. It skips WebVTT header, NOTE, STYLE and REGION blocks. Treat returned text and inline markup as untrusted plain text. No markup is executed, no external resources are fetched and caption contents stay out of embedding requests. A fixed evidence grant for one window exposes only that excerpt. Review even small excerpts before sharing.

Subtitle indexing scans up to 524,288 UTF-16 units and 512 blocks within the existing byte and 128-passage budgets. `metadata.subtitleCues` counts fully indexed cues. Invalid time ranges yield `invalid_cue` while later valid cues can still be indexed. A cutoff yields `document_limit`. Unsupported timing syntax and damaged tracks can require conversion first.

When enabled, photo metadata, OCR, visual description and transcription can succeed independently. A temporary failure keeps successful passages searchable, marks `partial` and `metadata.mediaPartial`, and uses the existing retry budget. Media windows carry up to 1,200 UTF-16 units with 100 units of overlap. The first keeps its original anchor. Later windows append `:window:1`, `:window:2` and so on. The job caps visual passages at 60, spoken passages at 26, sampled frames at six and embedding requests at six. Hitting a deterministic media limit marks `metadata.skipped` as `media_limit` without retrying that limit. Each enabled model still requires its normal configuration and authorization.

Existing records keep their current index until edited or explicitly reindexed. Use the existing reindex flow for selected zones. Reprocessing may invoke enabled models for eligible fields and media.

### Optional local OCR for scanned pages

On Node, install Poppler's `pdftoppm` on a trusted PATH. Set `TUPA_PDF_OCR=1`
and select the bundled Tesseract OCR profile via `TUPA_MEMORY_MODELS=auto`
or a model map containing `"ocr":"ocr"`. The existing zone model rules
still apply. No page is submitted to a network OCR endpoint. Reindex old
documents explicitly. Test with `pnpm build` and
`node scripts/verify/memory-smoke.mjs --pdf` on a disposable local server.

The indexer tries up to six pages with no extractable text per PDF. Pages with
even a small amount of text use the text layer alone. The local renderer limits
the longer edge to 1,600 pixels. It runs in a timed child process. Restrict
its OS permissions and resources as for any untrusted file decoder. Check
`metadata.ocrAttempts`, `metadata.ocrPages`, `ocr_limit` and `ocr_unavailable`.
An anchor such as `pdf:2:ocr:0` has method `ocr`. Verify the original before
acting. Other pages remain searchable when the renderer fails.

## Replace one task at a time

[Contracts](../../server/ai/capabilities.ts) cover `embed`, `ocr`, `vision`, `transcribe` and `speak`. Speech synthesis is an explicit invocation only. The [registry](../../server/ai/service.ts) also supports chat and custom tasks. Changing a chat model leaves the rest intact.

- For an existing local model server on port 11434, set `TUPA_EMBED_MODEL` to an installed multilingual embedding model and optionally `TUPA_VISION_MODEL` to an image-capable model. Use `TUPA_MEMORY_MODELS=auto`. These shortcuts call `/api/embed` and `/v1/chat/completions` respectively. Only use local-only runtimes for private workloads.
- For other runtimes set `TUPA_AI=custom` and use [model profiles](cloud-ai.md). The `embeddings` protocol accepts the common data array or embeddings array. `vision-chat` sends an image data URL. `task-http` sends `{version,model,task,input}` and accepts the task output directly. A trusted extension may supply in-process handlers with `capabilityTask` or replace the [media reader](../../server/memory/engine.ts).
- Explicit selection uses aliases, for example `TUPA_MEMORY_MODELS='{"ocr":"ocr","embed":"text","transcribe":"speech"}'`. Only list installed profiles. Automatic model processing is restricted to the administrator's library. HTTP services outside loopback additionally require `TUPA_MEMORY_REMOTE='[{"zone":"ZONE_UUID","endpoint":"https://example.org/v1/embeddings"}]'`. Approval covers matching requests for this zone, including background reprocessing, shared edits and search queries. Review privacy and cost before opting in. Global chat credentials alone do not grant this approval.

### Read text before spending a vision call

For an inbox of tickets and screenshots, a readable number or name may be enough to find the file. To skip captioning those images, configure an installed local vision model with `TUPA_VISION_MODEL` and select both profiles explicitly on Node.

```sh
TUPA_MEMORY_MODELS='{"ocr":"ocr","vision":"local-vision","visionWhen":"ocr-empty"}'
```

This policy needs both profiles and an in-process or loopback OCR service. It runs OCR first for each photo or sampled video frame. Only a successful empty or whitespace-only result can trigger vision. A failed OCR attempt follows the normal retry path. The same zone and endpoint approvals still apply. A local endpoint must itself be trusted to keep data local. PDF pages never use this vision path.

Even a single recognized character skips the caption and tags. This can miss scenery or objects next to text. For a mixed photo library, omit `visionWhen` to run both tasks whenever enabled. The policy controls image calls only. Embedding and transcription keep their own routes. Include their aliases if you need them, since explicit selection replaces `auto`. This is not a spending cap. Reprocessing can repeat calls.

### Share model routing across apps

Every app that saves an authorized record uses the same server queue. An app cannot choose the model by writing fields to a record. Leave `TUPA_MEMORY_MODELS` unset for text indexing without inference, or keep `auto` for the first installed local profile per task. Use an explicit selection to make more expensive work conditional. For example, with installed profiles named `ocr`, `quick`, `detail` and `text` the configuration could look like this.

```sh
TUPA_MEMORY_MODELS='{"ocr":"ocr","vision":{"small":"quick","large":"detail","largeFromBytes":2000000,"onEmpty":true},"embed":"text"}'
TUPA_MEMORY_POLICY='{"privacy":"local","budget":{"maxCalls":5000,"maxMicros":2000000,"prices":{"detail":10000},"tasks":{"vision":{"maxCalls":300}}}}'
```

- OCR, vision and transcription accept either a single alias or two tiers. Use at least one of the following rules. `largeFromBytes` sends inputs at or above the threshold directly to the large model. Size is the decoded size of the actual model input, such as a sampled frame. It is a proxy for work, not a measure of meaning. `onEmpty` tries the large model after a successful small response with no usable text, tags or segments. An error never causes escalation. A disallowed large route leaves the small route in use. If the primary route is forbidden, that task stays off.
- A fixed embedding profile keeps query and stored vectors comparable. Personal memory follows the exact local chat binding in the owner's rule. PDF scans use only the primary in-process Tesseract adapter. Explicit chat, interactive assistant calls and direct `/ai/invoke` requests have separate authorization and are outside this background budget.
- In the example the server allows at most 5,000 attempts per UTC calendar month across apps, including at most 300 vision attempts. It reserves 10,000 microdollars ($0.01) per `detail` attempt against a $2 total. Local profiles cost zero unless priced. A monetary cap requires positive prices for remote profiles it covers. Set conservative per-call upper bounds. The server cannot verify providers' bills, variable token rates or other uses of the same key.
- Both global and per-task `maxCalls` and `maxMicros` are optional. Zero is a real limit. Every admitted call counts, including retries, failed calls, automatic memory extraction, embedding queries and context calibration. No refund follows a timeout. A large input can use the small route if the large reservation is denied and the fallback will not make a local input remote. A job blocked by a limit keeps its available text searchable and waits until the next UTC month without consuming a retry. Set a large enough budget for at least one call. After increasing limits, reindex to retry earlier.
- One atomic SQL write checks the source lease and reserves capacity across workers. The ledger contains only monthly counts and reservations by task. Backups carry it. Restoring an older snapshot can also rewind the ledger. Set a provider-side limit for a hard financial ceiling.

### Limit concurrent background jobs

For a small server, add `"maxConcurrentJobs":1` to the top level of `TUPA_MEMORY_POLICY`. A positive integer limits the number of live background record and personal memory jobs across zones and workers using the same database. Each claim checks capacity and acquires the lease in one write. When all slots are busy, work stays queued. Leases expire automatically after an interruption. This setting does not throttle interactive searches or change how many records a person can store. Leave it unset for the existing worker behavior.

`GET /v1/memory/status` reports budget waits in the optional `deferred` count within `pending`. These records can already have searchable text. `POST /v1/memory/process` reports newly deferred records separately from `processed` and `failed`. An absent `deferred` means zero. The record counts exclude private personal memory rules.

### Resume an unfinished record

With a budget configured, a successful inference step saves a temporary checkpoint in the server database. A retry can resume even when a record takes more calls than a single month allows. The key binds the result to one record revision, model, task and exact input. Destinations and extension policy are checked again. Search queries are never checkpointed. The database removes the steps on completion, source edit or deletion. Treat the database and its backups as private because unfinished jobs may include derived text and vectors.

A response lost before the checkpoint commits can cost a second attempt. Outputs above 1 MiB are not checkpointed. Change the model ID after replacing weights in place. To inspect a waiting record, use `client.indexRecords({recordId})`. A budget wait has `issue: "budget"` and a `retryAt` timestamp. A current event can still answer a date question while its embeddings wait. A newly received cancellation must be indexed first.

### Keep specific records local

`privacy` applies to background inference and semantic retrieval. `no-http` allows only installed adapters without an endpoint. `local` also permits loopback. The default `approved` permits remote profiles only with a matching explicit grant. Operators must trust their local runtimes and installed extensions. For local-only processing on a device, do not enable server inference for those records.

```sh
TUPA_MEMORY_POLICY='{"privacy":"approved","localOnlyTypes":["tupa.email"],"localOnlyZones":["PRIVATE_ZONE_UUID"]}'
TUPA_MEMORY_REMOTE='[{"zone":"ZONE_UUID","endpoint":"https://example.org/vision","tasks":["vision"],"types":["tupa.photo"]}]'
```

Replace the zone placeholders with real IDs. Omitting `tasks` or `types` in a grant allows every configured task or type for that endpoint in that zone. A local-only override wins. A query without a specific type cannot use remote embedding if any type is local-only or its grant requires a type. These controls never grant another app access. Restart the host after changing environment settings.

The administrator can read `GET /v1/ai/background` or call `client.backgroundUsage()` for the UTC month, next reset in Unix milliseconds, privacy mode, limits and per-task calls, remote calls, large calls and reservations. It includes no prompts, identifiers of records, endpoints or credentials. Use `GET /v1/memory/status` separately for index coverage.

## Operations and current limits

SQL triggers enqueue inserts, invalidate stale edits and remove deleted projections. The [worker](../../server/memory/jobs.ts) uses leases and revision guards to handle concurrent requests. Node polls automatically. On Workers a Cron Trigger in [wrangler.json](../../server/wrangler.json) calls the scheduled handler every minute, which indexes up to eight records. When inference checkpoints are enabled, it claims at most one record per scheduled invocation to leave room for database calls. With a configuration of your own, add that trigger or call `POST /v1/memory/process` with `{"limit":2}` from a session. Workers do not run Node binaries.

Check `GET /v1/memory/status` for pending, failed and indexed counts. Incomplete jobs retry up to four attempts. Search coverage separates `pending` from `failed` across the selected zones. Dated answers report `indexing` while work other than a budget wait on a current projection is pending. If retries are exhausted and a current email, event, booking or reminder has no projection, the answer stays `unverified` because a missing update could change the answer. A failed note or photo alone does not block a date. An indexed row can have partial evidence. `POST /v1/memory/reindex` with `{}` queues the current zone again, including older records. Run it after changing a model or extractor. Preserve the original files. Rotate the model ID when replacing weights.

The index includes up to 96 source windows and their overlap fragments and embeds up to six fragments per record. It samples up to six frames ten seconds apart and at most three minutes of video audio, for [files](../data/cloud-assets.md) up to the 32 MiB extraction limit. A transcription model is optional. It combines FTS5, Chinese bigrams, [editable query vocabulary](../../server/memory/terms.ts) and vector candidates. `TUPA_MEMORY_TERMS` adds synonym groups. Matching uses whole token sequences for configured phrases, so a single word from a multiword alias does not trigger a hit. The longest matching alias takes precedence over shorter ones at the same position. The [default vector lookup](../../server/memory/search.ts) scans up to 2,048 recent matching vectors, reports limited coverage and can be replaced by the host's `vectorLookup`. Different model profiles are kept separate. Large collections need an indexed vector driver and recall benchmarks. On Node, set [TUPA_VECTOR_INDEX_MIB](../build/extensions.md#local-vector-index) to enable the optional local vector index. [Region search](regions.md) matches coordinates against explicit host or zone polygons. No built-in geocoder or city boundary data is required.

Records with the same type and title that match the same words count as versions of one thing. The latest comes first. For events that is the next one, or the most recent one when the question says "last" or "上次". Cancelled events come after the others. Older versions stay in the results. Search cannot tell that two records with different titles are about the same thing. An app that can read only some fields gets the plain relevance order, because a date-based order could reveal a hidden date.

## Reproduce the retrieval baseline

To see how well search handles paraphrases, two languages, updated facts and questions without an answer, read [Measure memory quality](../testing/memory-quality.md). This section covers speed and one appointment scenario.

Use the [standalone contract tests](../../conformance/v1/README.md) for cross-language comparisons. Their optional scale test includes HTTP transport. The local benchmark below measures the current implementation in process.

`pnpm test` runs the [evaluation](../../server/memory/evaluation.test.ts) with 40 synthetic records and the [memory regression tests](../../server/memory/memory.test.ts). The tests use a temporary SQLite database and in-process HTTP requests through the SDK. No external models or personal data are needed. The server rechecks the caller before returning memory results, including MCP searches. Tests cover revocation during a slow lookup, subsequent reads with a revoked token and a guest losing access to a shared zone.

For the larger runs, set `TUPA_BENCH_SIZE` to 1000, 10000 or 100000. For example, in a POSIX shell run

```sh
TUPA_BENCH_SIZE=10000 pnpm test server/memory/evaluation.test.ts --reporter=verbose --silent=false
```

The JSON report uses seed 42 and a fixed Los Angeles evening. Increasing the size adds short distractor notes with overlapping vocabulary. The labeled records stay fixed.

- The two appointment questions must identify the revised email, its version, local and UTC times and a supporting body excerpt. A separate untimed holdout adds an alternative description of a second exam. Compare `holdout.actual` to `expected`. This diagnostic can fail even when the regression tests pass. The lexical engine can miss the second event and answer too confidently.
- For each city query, `recallAt10` divides relevant hits in the first ten by all four labeled records. `returnedPrecisionAt10` divides relevant hits by the number actually returned, up to ten. `supported` checks the source zone, revision and excerpt. The minimum recall is three out of four. The GPS-only photo remains a miss in the default benchmark with no supplied boundary. A separate fixture supplies an explicitly synthetic polygon and requires all four matches, including the GPS-only photo, in each language. A separate radius query must find that photo and exclude the airport.
- `p95Ms` is the nearest-rank percentile over 80 warm, sequential SDK queries, excluding network transport. Index throughput measures one local worker draining the queue. Database growth measures allocated SQLite pages after indexing minus pages after ingestion. It excludes the WAL and original files. Compare runs on the same host. These timings do not measure concurrent use, real media processing or provider costs.

## Design and next experiments

The remaining sections describe intended behavior beyond this implementation. The classic `/v1/search` remains available for chronological filtering.

## A city is three different searches

For a query about San Francisco, resolve the place once. Keep the user's words and alternate names, including the Chinese names for San Francisco. Treat short aliases such as SF as ambiguous. Distinguish the city from the larger Bay Area and the airport. A nearby point or airport code alone does not establish a city match.

| Intent            | Reliable evidence                                                               | Retrieval                                                                                              |
| ----------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Captured there    | Capture coordinates inside a versioned city boundary or a confirmed place       | Spatial candidates, then point-in-polygon and exact filters. Page through every match.                 |
| Mentions the city | A mail subject, itinerary stop, note, calendar location, OCR span or transcript | Place identifiers, multilingual aliases and full text with field weights. Return the matching passage. |
| Might be related  | A bridge in fog, visually similar frames or an indirect description             | Optional multilingual text and image search. Rank by relevance and show the reason.                    |

Keep factual and inferred hits distinguishable. A picture of a postcard of the bridge is weak evidence of location. A message about a future visit is not proof that someone was there. A video starting outside the city can have a matching GPS segment. When metadata is missing, say what the index covers. Never promise exhaustive recall from a top-K similarity query.

## How an appointment question should work

An owner asks in Chinese what time tomorrow's driving test is. The source may be an English email received weeks ago with only “DMV appointment” in the subject.

1. **On arrival**, index the subject, sender, message ID, thread and clean body. Parse calendar attachments and appointment details. Store the event interval, timezone, office, service, confirmation ID and status as derived evidence linked to a source span. Keep message delivery time separate. Do not infer a road test from the agency name alone.
2. **In the background**, embed meaningful passages with a multilingual model. Link updates using stable event or confirmation IDs. Retain a timeline of changes and resolve cancellations and reschedules. A later reminder quoting an old appointment is not an update. Keep original evidence when extraction is uncertain.
3. **At query time**, resolve tomorrow in the user's timezone and search by event time. In parallel, expand the intent to licensing agencies and driving-test phrases, search text and semantic neighbors, and consult authorized calendars. Search beyond the time filter for undated messages and changes to the event. Fetch recent changes from a connected source when indexing is behind.
4. **Before answering**, rerank a small set and read only the relevant source excerpts, including newer messages in the thread. Quote the latest confirmed local time with its timezone and a source link. When only a generic appointment is established, label it as such. Report ambiguity if two bookings fit. A cancellation or an unresolved conflict must override a confident-sounding guess.

For photos and videos, run low-cost metadata extraction immediately. Schedule OCR, landmark recognition, captions, multilingual image embeddings and keyframe or transcript analysis on idle workers. Keep observed tags, inferred associations and verified location separate. A recognized bridge can explain a city match without asserting the photographer stood in that city. Index tags for speed and use embeddings for concepts that no tag predicted. Keep new items searchable by partial evidence while deeper processing runs.

## Data contracts to add first

1. Preserve capture metadata before any thumbnail generation or transcoding. Ingest originals by content hash when the user opts to keep them. Distinguish capture time and timezone from upload time. Keep latitude, longitude, precision, source and a user correction separately. Protect precise locations and derived place names with the source permissions.
2. Add a search projection for each record type alongside its schema. Select meaningful fields rather than every JSON value. Keep exact fields for money, dates, attendees, sender, workout sets and units. Index long text by section. Use a generic fallback for new types.
3. Give a derived fragment a stable identity based on zone, record, revision, asset hash, extractor version and anchor. An anchor can be a page, text span or time interval. Store provenance, confidence and language. Preserve an exact link back to the source. Deduplicate repeated email quotes, attachments and near-identical video frames within the caller's scope.
4. Process immutable changes asynchronously. Persist a checkpoint per index, retry idempotently, discard stale work, and support a resumable backfill. Tombstones, replaced attachments and revoked grants must stop matching immediately at read time, even if cleanup lags. Budget processing by bytes, duration and compute. Do not block writes on a model.
5. Define separate capabilities for place resolution, extraction, embedding and nearest-neighbor lookup. A local deployment may keep all indexes on disk. A hosted deployment may attach a managed vector index. Neither changes the record envelope. An embedding space identifies the model, revision, preprocessing, dimensions and distance metric. Never compare incompatible spaces. Build a replacement index beside the old one before switching.

## Query and permission boundary

Keep the current single-zone API as the default. Use the explicit multi-zone selection for owner sessions. Intersect requested zones with current grants and token restrictions before retrieval. Restrict each candidate source to that scope, including vector namespaces. Recheck the live source, revision and grant before returning any text, counts, thumbnails, signed URLs or agent context. A shared trip must never reveal other mail, including through snippets or ranking explanations.

Use two result modes. An exhaustive filter uses a stable cursor, time and ID tie-breakers and reports indexing coverage. Discovery combines independent candidate lists by reciprocal rank fusion, deduplicates at record level and returns the best anchors. Return the matching fields, evidence kind, record ID and zone ID with each hit. A client can open the original or jump to a video timestamp. An agent can cite the source without reading the whole account. Search works without a chat model.

## First experiment

Start with a small labeled collection containing a geotagged photo without text, an English hotel confirmation, a Chinese note, a route crossing a boundary, a bridge image without GPS, an airport receipt, an unrelated SF abbreviation and a revoked shared item. Query it in both languages. Check counts, missing sources, false positives, pagination, stale edits and zero cross-zone disclosure. Add OCR, transcripts, sampled scene changes and optional embeddings one at a time. Measure exact-filter recall, top-ten relevance, p95 latency, index size, time to catch up and cost per thousand files at increasing library sizes. Pick a vector backend only after comparing against the structured and lexical baseline.

Raw vectors alone for one million 768-dimensional float32 embeddings take about 3.07 GB, before the graph, metadata or replicas. One frame per second of a thousand hours of video produces 3.6 million frames. Start with scene changes and capped sampling. Reuse results by content hash within a privacy boundary. Remote extraction can reveal private material and incur charges even without a chat request. Require separate opt-in before processing any library remotely.

See [SQLite FTS5](https://www.sqlite.org/fts5.html), [spatial candidates](https://sqlite.org/rtree.html), [hybrid ranking](https://www.elastic.co/docs/solutions/search/hybrid-search) and [scoped vector retrieval](https://developers.cloudflare.com/vectorize/reference/metadata-filtering/). Check each host's supported SQL extensions before implementing an index.

## What public systems establish

[Google Research on Ask Photos](https://research.google/blog/google-research-at-google-io-2024/) describes a model choosing a retrieval tool, vector search alongside metadata, and multimodal analysis of selected results. [Gmail's AI Overviews](https://blog.google/products-and-platforms/products/gmail/gmail-is-entering-the-gemini-era/) demonstrate natural language questions over mail. [The Gmail API](https://developers.google.com/workspace/gmail/api/guides/filtering) also lets an authorized client search at the source. These examples motivate the design. They do not specify every product's indexing or ranking implementation.
