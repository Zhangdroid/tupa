# Tupa v1 conformance

Copy this directory to test an implementation in any language. The runner uses Python 3.9+ and its standard library. It sends HTTP and MCP requests over the network. It does not import server code, use the Tupa SDK, inspect storage, generate expectations from the candidate's OpenAPI document or require Node.js.

Read the [portable v1 protocol](PROTOCOL.md) for cross-language implementation rules and a replayable sync example.

## Test a replacement

1. Take one copy of this directory from the baseline revision. Keep it outside the implementation being rewritten. Use that same copy for both runs.
2. Start a fresh, disposable instance with closed registration, an unused bootstrap secret, no remote inference and the v1 HTTP and MCP endpoints enabled. Set its origin for passkey ceremonies. If it supports OAuth for AI clients, enable it with any approval page address. The suite never opens the page. Do not point this suite at an existing installation. It permanently consumes initial setup and writes synthetic accounts, credentials, files and change history. Use isolated storage, disable real email delivery and destroy the instance after the run.
3. Inject the server's disposable bootstrap secret privately into the runner as `TUPA_TEST_BOOTSTRAP`. The runner never reads a project environment file. Set `TUPA_TEST_URL` to an HTTPS origin or a loopback HTTP origin. Confirm the disposable target with `TUPA_DISPOSABLE=1`. The runner does not follow redirects.
4. Run the baseline, then start a separate fresh candidate and replace both the origin and bootstrap secret. Keep progress on stderr and save the single JSON report from stdout. The example uses a POSIX shell. On Windows use `python` in place of `python3` if necessary.

```sh
export TUPA_DISPOSABLE=1
export TUPA_TEST_URL=http://127.0.0.1:8787
python3 -I -B run.py > baseline.json

# After changing the injected secret to the candidate's bootstrap secret
export TUPA_TEST_URL=http://127.0.0.1:9797
python3 -I -B run.py > candidate.json
python3 -I -B compare.py baseline.json candidate.json
```

Use the process exit code in automation. Setup errors can terminate the run before a report is available. A failed, skipped or missing baseline case fails compatibility. The comparator checks the protocol, test and fixture fingerprint, and scale before comparing case IDs. Keep the baseline report and the exact suite revision together. The fingerprint detects different inputs. It does not authenticate an untrusted report.

## Exercise a family of apps

Run `python3 -I -B app_family.py` on its own fresh disposable service with
the same environment as above. It installs 100 declarations under one owner,
issues 30 separate credentials, replays edits and checks isolation and
uninstall. It runs separately to keep rate limits and inventories independent
of the baseline. To include a restart in a host harness, call `populate` then
`verify` with the returned state in memory. Never serialize that state into
a report because it includes disposable credentials.

## Freeze a verified release

From the repository root, choose a new output path outside the checkout in an existing directory. Run the following once on the reference release.

```sh
TUPA_CONTRACT_BUNDLE=../tupa-v1.zip pnpm test:contract
```

Both disposable hosts must pass and agree. The ZIP contains the independent Python suite, fixtures, this guide, the portable protocol and a matching `baseline.json` with case IDs and the suite fingerprint. It excludes timing metrics and credentials. Existing bundles are never overwritten. Keep a trusted copy alongside each release.

For a future rewrite, extract the ZIP outside both projects. Start a fresh candidate as described above and inject its unused bootstrap secret and URL. From the extracted `v1` directory, run only the candidate commands.

```sh
TUPA_DISPOSABLE=1 python3 -I -B run.py > candidate.json
python3 -I -B compare.py baseline.json candidate.json
```

This checks observable behavior. Some capabilities depend on the adapter. A host may explicitly reject large transfers and still pass the portable contract. Check required capability flags separately before moving existing data.

## Check older clients

`pnpm verify --backend` tests the current suite on both hosts, then replays pinned historical suites against separate, empty standalone instances of the candidate. The [history runner](../../scripts/verify/contract-history.py) verifies each suite fingerprint before execution and checks every original case passed. A full Git history is required for this repository check. From the repository root, run `pnpm build` followed by `python3 -I -B scripts/verify/contract-history.py`. Add a baseline only after verifying a release, and keep earlier pins.

Keep the portable ZIP from [Freeze a verified release](#freeze-a-verified-release) with each release. A replacement implementation needs only the extracted suite, a Python interpreter and a disposable instance.

## Coverage

| File                                            | Observable behavior                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Portable protocol](test_wire_profile.py)       | Exact record and feed examples, Unicode, explicit null, nested replacement, device tie-breaking, equal clocks, stale fields and unsets                                                                                                                                                                        |
| [Permission matrix](test_permission_matrix.py)  | Nine credential contexts across records, sync, watches, files, owner inventory, evidence, projections, MCP and proposal submission. Identical labels cannot combine permissions. Guest and app revocation have independent effects.                                                                           |
| [Access](test_access.py)                        | Closed registration, refresh rotation, sign-out, account and zone boundaries, token scopes, credential reset, invitation approval and replay, guest downgrade, temporary links, revocation, MCP tools, model visibility and API discovery                                                                     |
| [Large assets](test_large_assets.py)            | Storage capabilities, part integrity, authenticated ranges, resuming uploads over 32 MiB or explicit rejection on bounded adapters                                                                                                                                                                            |
| [Change sets](test_change_sets.py)              | Proposals that change nothing, saving once and as a whole, undo that never overwrites a later edit, isolation between credentials and accounts, dismissal, places completed before saving                                                                                                                     |
| [Data](test_data.py)                            | Record envelopes, validation, imports, Unicode search, relations, history, restore, field clocks, tombstones, concurrent retries, partial batch replay, sync cursors, timeline boundaries, immutable source IDs, resumable assets and download invalidation                                                   |
| [Date selection](test_relative.py)              | Explicit and relative calendar dates, multiple dates and override precedence                                                                                                                                                                                                                                  |
| [Memory](test_memory.py)                        | Calendar ambiguity, English email revisions and cancellations, bilingual retrieval, supporting excerpts, GPS radius, stale indexes, time-only grants, changed evidence, MCP opt-in, independent revocation and denied reads                                                                                   |
| [Duplicate review](test_duplicates.py)          | Name and alias candidates, revision checks, consent, withdrawal, history, isolation and restore                                                                                                                                                                                                               |
| [Private references](test_references.py)        | Cross-zone evidence, stale sources, session boundaries, idempotency and revocation                                                                                                                                                                                                                            |
| [Conditional edits](test_expected.py)           | Optional clock and exact operation checks, tombstones and replay                                                                                                                                                                                                                                              |
| [Entity graph](test_entity_graph.py)            | Direct identity assertions, provenance, filtered timelines and paging boundaries                                                                                                                                                                                                                              |
| [Access audit](test_access_audit.py)            | Account-private app and MCP access metadata, filtering, denied calls and isolation                                                                                                                                                                                                                            |
| [Projection deltas](test_projection_delta.py)   | Authorized differences, withdrawals, privacy of unrelated edits, page boundaries and revoked grants                                                                                                                                                                                                           |
| [Regions](test_regions.py)                      | Multilingual place aliases, exact polygons, ambiguity, location changes and private zone visibility                                                                                                                                                                                                           |
| [AI proposals](test_proposals.py)               | Isolated proposal credentials, owner-only decisions, stale revisions and conditional undo                                                                                                                                                                                                                     |
| [Change notifications](test_sync_watch.py)      | Scoped waiting, timeout, guest and token revocation, reconnect and no implicit cursor advancement                                                                                                                                                                                                             |
| [Entities](test_entities.py)                    | Profile compatibility and search, typed link direction, AI attribution, denied cross-zone links                                                                                                                                                                                                               |
| [Field grants](test_field_grants.py)            | Policy discovery, preview, fixed and ongoing fields, app and zone revocation, HTTP and MCP isolation                                                                                                                                                                                                          |
| [Ongoing grants](test_policies.py)              | Field-only projections, live edits, excluded records, HTTP and MCP pagination, revocation, rejection of broader policies                                                                                                                                                                                      |
| [Trip](test_trip.py)                            | Account directory isolation and paging, local travel days, budgets, scheduled bookings, time zones, day plans, checklists, shared editing, guest purchases and settlement after reconnect                                                                                                                     |
| [Shared purchases](test_finance.py)             | Two authenticated views, independent home and trip grants, partial and concurrent reimbursements, stable keys, stale snapshots, identity proof, member exit, private annotations and guarded import and restore                                                                                               |
| [Personal views](test_views.py)                 | Explicit visits and selected book highlights, label changes, deletion, stale selection, conflicting sync retries and exclusion of coordinates and companions                                                                                                                                                  |
| [Installed apps](test_apps.py)                  | Declarations as inert data, record-type limits on every route, live field sharing and withdrawal, declared dates, reviewed suggestions for custom types, opt-in memory search and MCP limited to approved types and fields, OAuth discovery, approval, exchange, rotation and reuse where the host enables it |
| [Authorizations](test_authorizations.py)        | Group access and revocation by issuer across credential families                                                                                                                                                                                                                                              |
| [Inventory](test_inventory.py)                  | Everything that an owner keeps over all zones, its counts, filters, paging and people, closed to tokens and other accounts                                                                                                                                                                                    |
| [App revisions](test_app_revisions.py)          | Monotonic revisions, typed defaults, compatibility, confirmed backfill, replay and zone boundaries                                                                                                                                                                                                            |
| [App attachments](test_app_assets.py)           | Owner-approved uploads, deduplication, proof of possession, live references, type scope and withdrawal                                                                                                                                                                                                        |
| [App manifests](test_app_manifests.py)          | Owner-only catalog and explicit consent                                                                                                                                                                                                                                                                       |
| [Connector review](test_connector_target.py)    | Scoped source lookup, current operation and tombstones                                                                                                                                                                                                                                                        |
| [Sync interruptions](test_sync_faults.py)       | Lost responses, concurrent replay and partial batch recovery                                                                                                                                                                                                                                                  |
| [Durable projections](test_projection_index.py) | Linked label changes, deletion, restoration and grant rotation                                                                                                                                                                                                                                                |
| [Documents](test_documents.py)                  | Long text, PDF pages, partial coverage and evidence isolation                                                                                                                                                                                                                                                 |
| [Recovery](test_rehearsal.py)                   | Original bytes, tombstones, history and feed resumption                                                                                                                                                                                                                                                       |
| [Index jobs](test_jobs.py)                      | Owner-only dispatch, retry, cancellation and terminal state                                                                                                                                                                                                                                                   |
| [Duplicate previews](test_duplicate_preview.py) | Cross-page pairs, bounded inputs and review freshness                                                                                                                                                                                                                                                         |
| [Time evidence](test_history_timeline.py)       | Recorded and scheduled times, calendar days, scope and stale cursors                                                                                                                                                                                                                                          |
| [Reminders](test_reminders.py)                  | Snooze, closure and withdrawal of time evidence                                                                                                                                                                                                                                                               |
| [Batch review](test_proposal_batch.py)          | Trip fields, atomic approval and undo, stale and mixed selections                                                                                                                                                                                                                                             |
| [Collections](test_collections.py)              | Membership scope, ordering, validation and restore                                                                                                                                                                                                                                                            |
| [Sessions](test_session_inventory.py)           | Refresh-stable login identities, same-device revocation isolation and credential impact counts.                                                                                                                                                                                                               |
| [Shared sign-in](test_device_sign_in.py)        | One device key for several apps, separate access tokens, sign-out and password change ending all of them, and rejection of delegated tokens.                                                                                                                                                                  |
| [Zone members](test_members.py)                 | Accounts made through a link, one visible zone, view and edit roles, no access through tokens, removal that ends every link, bounded links                                                                                                                                                                    |
| [People](test_people.py)                        | Who has an account, for the administrator only, without what they keep, and a removal that erases the account, ends its links and leaves what it added elsewhere                                                                                                                                              |
| [Server status](test_server_status.py)          | Space, storage and services, for the administrator only, without what anyone keeps                                                                                                                                                                                                                            |
| [Photo and settings](test_profile.py)           | One photo for each account, its formats and size, settings that change one by one, and no access for other people or delegated tokens                                                                                                                                                                         |
| [Job management](test_job_management.py)        | Owner-only filtering, redacted diagnostics and version-checked retry boundaries.                                                                                                                                                                                                                              |
| [New drafts](test_reviewed_drafts.py)           | Reviewed creation, version-pinned evidence and target changes.                                                                                                                                                                                                                                                |
| [Selected search](test_selected_search.py)      | Explicit owner selection, omitted zones, disabled broadening and token denial.                                                                                                                                                                                                                                |
| [Business links](test_business.py)              | Typed relationships and grant-scoped private pointers across business records.                                                                                                                                                                                                                                |
| [Entity keys](test_entity_keys.py)              | Duplicate candidate parity, alias deduplication, changes, removals and restores.                                                                                                                                                                                                                              |
| [Private notes](test_projection_notes.py)       | Private annotation schema, personal-only scope and rejection of unrecognized fields.                                                                                                                                                                                                                          |
| [Zone history](test_multi_zone_history.py)      | Explicit owner scope, cross-zone ordering, mixed time precision and cursor invalidation                                                                                                                                                                                                                       |
| [AI plan](test_inference_plan.py)               | Owner-only planning, input validation and separate inference approval                                                                                                                                                                                                                                         |
| [Assistant](test_assistant.py)                  | Off by default, input validation, own addresses only for the server owner, no access for program tokens                                                                                                                                                                                                       |
| [All purposes](test_projection_contracts.py)    | Exact projection fields, isolation and withdrawal across all registered purposes                                                                                                                                                                                                                              |
| [Client versions](test_mixed_clients.py)        | Historical queued operations, guarded edits, unknown payload fields and tombstone replay                                                                                                                                                                                                                      |
| [Index diagnostics](test_index_diagnostics.py)  | Record-level status, partial results and retry restrictions                                                                                                                                                                                                                                                   |
| [Entity clusters](test_entity_cluster.py)       | Confirmed identity paths and stale or missing evidence                                                                                                                                                                                                                                                        |
| [Knowledge graph](test_knowledge_graph.py)      | Bounded traversal, inferred links, zone boundaries and current access                                                                                                                                                                                                                                         |
| [Subtitles](test_subtitles.py)                  | Time-anchored WebVTT and SubRip text, invalid input and evidence permissions                                                                                                                                                                                                                                  |
| [Private memory](test_personal_memories.py)     | Explicit source and model selection, account isolation and token rejection                                                                                                                                                                                                                                    |
| [Cross-zone people](test_person_graph.py)       | Selected owner zones, contact and name matching, isolation and changed sources                                                                                                                                                                                                                                |
| [Problems](test_problems.py)                    | What apps report as broken, counted together, without words or addresses, read by the administrator only                                                                                                                                                                                                      |
| [Snapshot](snapshot.json)                       | A static version 1 record with unknown extension fields, Unicode, field clocks and source identity. The destination must preserve it when remapping the zone.                                                                                                                                                 |

Each case gets its own zone. The runner checks service behavior through requests and uses public memory status and processing endpoints to wait for indexing. It accepts JSON and event-stream MCP responses. Generated IDs, storage layout, internal queue mechanics and ranking implementations may differ. The snapshot and expected outcomes are maintained independently of the implementation.

For a longer replay with delayed writes, interrupted batches and retries, see the
[portable sync simulation](../../docs/testing/sync-simulation.md). It runs separately
from the full suite against a new test instance.

## Identity and graph quality

The regular report includes [three synthetic evaluations](test_entity_quality.py)
in `metrics`. Each computes precision, recall and F1 from pooled counts. Missing
matches count as false negatives, and extra or repeated matches count as false
positives. `correctEmpty` counts empty answers on cases expecting no matches.
The protocol checks require exact results on two workloads.

- `automaticIdentity` scores the additional (zone, person) pairs returned by
  the owner view. It tests normalization, conflicting or withdrawn evidence,
  omitted zones and isolation. The requested person earns no points.
- `knowledgeGraph` scores relation IDs, parent and neighbor IDs, direction,
  depth and assessment together. Cases cover parallel edges, explicit AI
  inclusion, stale reviews and deleted intermediate records.

`syntheticPeople` measures a separate question. How often does grouping agree
with the identities assigned to twelve fictional pairs? The diagnostic lists
mismatched scenario names. A nickname or changed email may miss a match,
and namesakes may share a household inbox. A host can follow the grouping
policy exactly and still make both kinds of mistake. These errors do not set a
compatibility threshold. This small challenge set does not estimate accuracy
on a user's data. Keep identities reversible and separate from authorization.

## Optional scale comparison

Add `--scale 1000` to **both** invocations of `run.py` for a repeatable city search workload. Larger values such as 10000 and 100000 add more distractors. The seed is 42. Results include time to write and index distractors and p95 wall time over 40 warm sequential HTTP searches including connection setup. The city metrics measure recall over four labeled items and precision among up to ten returned hits. Three text matches are required. A fourth GPS-only match is welcome. Radius search is checked separately.

Timings are diagnostic. Compare on equivalent hardware with the same network and model settings. Conformance cannot establish operational equivalence on its own. Before switching a real installation, rehearse migration from a backup, restart and recovery, compare records and file hashes, test old clients, and measure representative workloads. Keep a rollback path.

## Maintaining v1

Add a case for each externally visible behavior or regression. Use public requests, fixed inputs and independently reviewed expectations. Include denial, retry and stale-state cases where applicable. Avoid prescribing internal algorithms or reproducing known bugs as required behavior. Fix ambiguous fixtures explicitly. Keep incompatible semantics in a separate version. During a rewrite, run the frozen baseline before accepting changes to expectations.
