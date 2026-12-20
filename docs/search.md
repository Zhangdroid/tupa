# Search across a personal library

**Design proposal.** Tupa should let an app and an agent find the same evidence under the same permissions. A search result can point to a record, a paragraph, a photo or a time range in a video. The records and original files remain authoritative. Indexes can be deleted and rebuilt.

## What works today

[Record writes](../server/records/records.ts) normalize text and numbers from the payload. [SQLite triggers](../server/storage/migrations/0004_search.sql) maintain an FTS5 index. [Queries](../server/records/query.ts) run in one zone, support type, time, tags and a coordinate radius, and sort by date. Simple Latin queries use token prefixes. Other strings including Chinese fall back to a substring check. [MCP](../server/mcp/routes.ts) calls the same HTTP API. Searching a file record does not inspect its bytes. The current photo upload resizes and re-encodes images without extracting GPS.

Everything below is a roadmap. No vector service, city database, OCR or background media inference is required or enabled today.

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

Keep the current single-zone API as the default. Add an explicit multi-zone search for owners later. Intersect requested zones with current grants and token restrictions before retrieval. Restrict each candidate source to that scope, including vector namespaces. Recheck the live source, revision and grant before returning any text, counts, thumbnails, signed URLs or agent context. A shared trip must never reveal other mail, including through snippets or ranking explanations.

Use two result modes. An exhaustive filter uses a stable cursor, time and ID tie-breakers and reports indexing coverage. Discovery combines independent candidate lists by reciprocal rank fusion, deduplicates at record level and returns the best anchors. Return the matching fields, evidence kind, record ID and zone ID with each hit. A client can open the original or jump to a video timestamp. An agent can cite the source without reading the whole account. Search works without a chat model.

## First experiment

Start with a small labeled collection containing a geotagged photo without text, an English hotel confirmation, a Chinese note, a route crossing a boundary, a bridge image without GPS, an airport receipt, an unrelated SF abbreviation and a revoked shared item. Query it in both languages. Check counts, missing sources, false positives, pagination, stale edits and zero cross-zone disclosure. Add OCR, transcripts, sampled scene changes and optional embeddings one at a time. Measure exact-filter recall, top-ten relevance, p95 latency, index size, time to catch up and cost per thousand files at increasing library sizes. Pick a vector backend only after comparing against the structured and lexical baseline.

Raw vectors alone for one million 768-dimensional float32 embeddings take about 3.07 GB, before the graph, metadata or replicas. One frame per second of a thousand hours of video produces 3.6 million frames. Start with scene changes and capped sampling. Reuse results by content hash within a privacy boundary. Remote extraction can reveal private material and incur charges even without a chat request. Require separate opt-in before processing any library remotely.

See [SQLite FTS5](https://www.sqlite.org/fts5.html), [spatial candidates](https://sqlite.org/rtree.html), [hybrid ranking](https://www.elastic.co/docs/solutions/search/hybrid-search) and [scoped vector retrieval](https://developers.cloudflare.com/vectorize/reference/metadata-filtering/). Check each host's supported SQL extensions before implementing an index.

## What public systems establish

[Google Research on Ask Photos](https://research.google/blog/google-research-at-google-io-2024/) describes a model choosing a retrieval tool, vector search alongside metadata, and multimodal analysis of selected results. [Gmail's AI Overviews](https://blog.google/products-and-platforms/products/gmail/gmail-is-entering-the-gemini-era/) demonstrate natural language questions over mail. [The Gmail API](https://developers.google.com/workspace/gmail/api/guides/filtering) also lets an authorized client search at the source. These examples motivate the design. They do not specify every product's indexing or ranking implementation.
