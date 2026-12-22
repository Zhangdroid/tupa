# Backend readiness for a family of apps

A new app can use the existing server when its records have a stable namespace,
its sharing boundary is a zone and an edit can be resolved one field at a time.
Start with one complete user task. Write down who can see the original,
who can edit it offline, and what another app may learn.

## Choose the smallest integration

| Need                                           | Existing path                                                                                                                                                | When to add domain code                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| A personal list, log or tracker                | [Generated app](new-app.md), one directory record, typed [declarations](app-data.md), offline replica                                                        | A parent must exist, records must balance, or edits depend on other records                                |
| A view into another app                        | Request specific top-level fields, use the shared endpoint and check current approval                                                                        | A value is computed per participant, aggregates private fields, or needs an independent sync history       |
| A shared original with private interpretations | Use a [selected view](../access/personal-views.md#let-another-app-read-selected-custom-records) with explicit participant approval                           | The view must calculate a result or join several records                                                   |
| Search with titles and dates                   | Declare title and timestamp roles, wait for indexing                                                                                                         | Media, nonstandard event interpretation or alternate ranking needs an adapter                              |
| An automatically saved inference               | Declare one text field and enable a [local rule](../memory/memory-review.md#automatic-personal-memory) separately                                            | Multiple inputs, remote capture or conclusions affecting another person's records need a separate decision |
| An assistant that creates or edits items       | List fields for [creation](app-data.md#let-the-assistant-propose-a-new-record) and [batch edits](../memory/assistant-tools.md#batch-edits-in-a-personal-app) | A change spans lists, affects shared finances or requires an external assistant to act across zones        |
| Photos, voice notes or documents               | [Direct upload](app-data.md#attach-a-photo-recording-or-document) with a type-scoped credential and a live record                                            | The app needs chunked uploads, file links for guests or automatic file analysis                            |
| A task suggested by another app                | [Review a rule](../memory/local-automation.md#suggest-a-personal-task-from-another-app) on one authorized entry                                              | The action must run unattended, contact someone, move money or change another person's records             |

Do not use a generic scalar rule to enforce cross-record invariants. For
example, a travel payment and a participant's cost have different meanings.
Use the expense and settlement APIs for those computations. A shared top-level
object includes its entire value. Publish a dedicated scalar or projection if
the rest of the object is private.

## Boundaries checked in the backend

- **Declarations and access.** An owner installs data, never executable code.
  A session for a first-party app has broad account authority. Give external
  integrations a zone-scoped credential. Use field-only grants for a narrow
  view. An app's ability to search memory, access MCP and ask for proposals
  are separate decisions. A cross-app field read rechecks the publisher after
  the audit write. Reassigned search roles invalidate the old index in the
  same transaction. Search can return fewer hits until indexing catches up.
- **Write consistency.** Online edits, sync and accepted drafts pass through
  the record writer. A concurrent declaration change causes a recheck.
  Use [revisioned declarations](app-data.md#upgrade-a-declaration) to
  protect shared contracts from older clients. On unversioned installations
  an older client removing a memory field will revoke its rules.
- **AI.** The signed-in assistant and automatic capture are distinct. The
  assistant can read across the owner's library through its tools. Review the
  chosen provider before using it. An automatic rule is local and bound to
  one zone, type, text field and model. It covers matching writes by other
  contributors too. Inferences can be wrong. Never treat them as authority.
- **Portability.** A new field contract needs no per-app database migration.
  Server upgrades still require a migration rehearsal. Back up the installation
  before applying migrations, including the app memory rule migration.
  A portable record export cannot replace a full installation backup.

## Combine capabilities without expanding access

For example, a garden app can share a harvest with a cooking app. Keep the
harvest, private comment and photo in the garden zone. Declare only the crop
and count in `projects`. Choose a participant on that harvest, enable the
zone policy and let the participant grant the cooking app its own view.
Check the response using only the receiving credential. It should contain
the two values and opaque entry identifiers. A separate personal rule can
suggest a task for review. The task persists as the recipient's own record
once confirmed. Revoking the view before confirmation must block the action.

When adding an internal status later, publish a higher declaration revision.
Review and backfill that field without changing the participant's view.
Adding a projected field requires fresh consent. Exercise both paths with the
[projection contract](../../conformance/v1/test_projection_contracts.py).
Run the [identity evaluations](../../conformance/v1/README.md#identity-and-graph-quality)
separately. A matched name or contact can never replace a participant binding.

## Before shipping each app

1. Use [test-types](app-kit.md#check-a-generated-app-against-a-disposable-server)
   and the app's model tests. Include one invalid example per required field
   and a prior version's record. Verify the actual web and mobile writers
   use the same keys and date formats.
2. Create offline on two devices, reopen each, reconnect in reverse order,
   replay a push and compare the result. Test a rejected operation and the
   user's correction. Confirm that no unsent edits disappeared.
3. Use a second account and a separate app credential. Check the feed,
   field sharing, search and AI after a source edit, withdrawal, delete and
   uninstall. Review the audit without storing private text in diagnostics.
4. Check an empty app, a first assistant proposal and a concurrent change
   before approval. Confirm that dismissing saves nothing, repeated approval
   has one effect, and undo never overwrites a later edit.
5. Rehearse backup, restore and upgrade on the intended host. Exercise a
   real local model on synthetic examples before enabling automatic capture.

## Reproduce the many-app checks

From a built checkout, run the following on disposable data.

```sh
pnpm build
python3 -I -B scripts/verify/recovery-smoke.py Recovery.test_many_apps_after_restart
pnpm exec vp test server/apps/agent.test.ts
```

The [HTTP scenario](../../conformance/v1/app_family.py) installs 100 synthetic
apps on one account, issues 30 app credentials, creates and edits one record
per app, repeats each operation, and checks isolation and uninstall after a
restart. It also runs [against other implementations](../../conformance/v1/README.md#exercise-a-family-of-apps).
The in-process test counts declaration queries during a memory search with 32
own and 32 shared types. The lookup and final recheck each take one query.
These tests measure behavior and query count. They give no throughput,
latency or storage guarantee for large datasets or concurrent users.

Measure a single large zone separately with the
[SQLite workload](../testing/synthetic-data.md#sqlite-storage-search-and-sync-at-scale).
It exercises 100 interleaved types and records local storage and HTTP timings.
