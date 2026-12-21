# Review who can access an account

Use the trusted SDK with an existing owner login. Keep the client, credentials and private review in the owner application. The SDK never runs a model, contacts another provider, issues a grant, changes a scope or revokes access during review.

```ts
import { reviewAccess, summarizeAccess } from '@tupa/sdk/privacy-review';

const privateReview = await reviewAccess(owner);
```

The version 1 report groups active credentials into login sessions, personal tokens and apps. It keeps expiry times in Unix milliseconds and IDs for inspecting a particular credential in [authorization management](authorizations.md). It omits device names, token labels, bearer credentials, evidence digests and record contents. App IDs and field anchors can still disclose private information. Treat them as untrusted text. Keep the report out of logs and model prompts.

## Interpret the scope

A review flag asks whether the owner still needs a capability. It provides no evidence of misuse. A credential without flags can still expose personal information.

| Entry             | What the owner can check                                                                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session           | Account login, current status, creation and both access and refresh deadlines. `other_login` identifies another session. One device may have multiple logins.                                                                                                  |
| Personal token    | Exact read or write scope and zone. `all_zones` means no single-zone restriction. `record_write` includes writes. Both read and write tokens can also use MCP within scope. Check whether a specific zone, a read token or a narrower app grant would suffice. |
| Fixed evidence    | Source record ID, revision, kind, method and anchor within one zone. A reference may have gone stale. The review does not fetch its value.                                                                                                                     |
| Ongoing evidence  | `ongoing_evidence` covers the listed field and record types within one zone, including future matches. Consider selecting individual items instead if continued access is unnecessary.                                                                         |
| Evidence over MCP | `evidence_mcp` indicates that the evidence credential additionally permits the MCP evidence tool. It does not imply that anyone used it.                                                                                                                       |
| Projection        | `ongoing_projection` identifies a participant binding, its zone and the precise purpose. A participant may authorize a view from a zone another account owns.                                                                                                  |
| App               | Zone, own record types and approved access. `cross_app_access` covers types or fields from elsewhere, `app_memory` permits memory search and extracted facts, and `app_mcp` permits MCP tools.                                                                 |
| Proposal          | A specific record, type and set of fields. This credential can submit suggestions only. Approval requires a separate owner decision.                                                                                                                           |

An app ID is a label chosen by the issuer. Personal tokens and account sessions have no app attribution. Review guest invitations, passkeys, sharing policies and actual [access history](access-audit.md) separately. Use the existing impact preview before deciding whether to revoke an app's grants. Review never initiates that action.

## Share counts only after owner consent

```ts
const counts = await summarizeAccess(owner);
```

This separate operation returns a flat object with version 1 and integer counts only. It sends nothing to an agent. Show the counts before sharing them. Even totals can reveal account activity.

- `sessions` includes the current login. `otherSessions` excludes it.
- `personalTokens` counts all personal tokens. `allZoneTokens` and `writeTokens` can overlap.
- `apps` counts distinct labels. `fixedEvidence`, `ongoingEvidence`, `projections` and `proposalOnly` count credentials. `mcpEvidence` counts the subset of evidence grants permitting MCP. These counts do not measure records, people, tool calls or approval decisions.

Both operations read `GET /v1/me/sessions` and `GET /v1/me/authorizations`. Only the private review fetches `/v1/me/app-grants` for fixed selections or `/v1/me/bindings` for projections, when needed. The ordinary SDK may refresh an expired login. A credential change during review, denied access, inconsistent joins or an invalid inventory yields `access_review_unavailable` without response text. Refresh the view with a valid session. Treat failures as unknown access. Separate reads do not form a transaction. Changes after any read may already have superseded the report.

## Compare permissions with recorded use

Use an authenticated owner session to compare the current authorization
inventory with the latest [private audit events](access-audit.md). Both SDK
operations run in the trusted host. They read only the owner's server and
never deliver a report to a model or an outside service.

```ts
import { reviewDataFlows, summarizeDataFlows } from '@tupa/sdk/privacy-review';

const review = await reviewDataFlows(owner, { maxEvents: 500 });
const countsFromSameReview = review.summary;
// For a separate count-only refresh without retaining private references:
const freshCounts = await summarizeDataFlows(owner, { maxEvents: 500 });
```

Both operations accept a budget of 1–5,000 events, default 500. They read
newest first, up to 100 per page. `summary.hasMore` means older history was
outside the budget. These calls check unfiltered page continuity, session
identity and a second authorization inventory before returning. If an input
is inconsistent or access changes, refresh after `access_review_unavailable`.
Separate reads cannot guarantee an atomic snapshot. A new event can appear
after the first page and a late authorization check can correct a result.

### Private view

Each item in `review.credentials` has an opaque grant or personal token ID,
recipient category, optional app label, state and audited event references.
Match a grant to the permission inventory using both kind and ID. App labels
alone cannot link events to credentials.

| State             | Meaning within the scanned events                                                 |
| ----------------- | --------------------------------------------------------------------------------- |
| `successObserved` | At least one authenticated operation reported success. Empty pages count.         |
| `failedOnly`      | Only denials or errors appeared. A failed write can still require reconciliation. |
| `notObserved`     | No matching audited operation appeared in this window.                            |
| `outsideAudit`    | Proposal credentials have no matching access-audit category.                      |

Session tool events appear in `review.sessions` without attribution to a
particular device. Events without a matching active credential appear in
`review.notInInventory`, including history retained after revocation.
This report never concludes that an unobserved permission was unused.
Ordinary record reads, model calls and other activity outside the audit
remain unknown. Even a successful event cannot identify who viewed a result,
how many records it contained, or where a recipient sent it afterward.

### Verify the totals privately

Each event reference contains the account-local sequence, source, recipient
and result. For a reference with sequence `seq`, call
`owner.accessAudit({ before: seq + 1, limit: 1 })` and check that the returned
sequence, credential, source, recipient and result match. Resolve mismatches
with a fresh review. Keep the event references and app labels private.

`summary.active` counts current credentials by state. These counts sum to
`summary.credentials`, excluding login sessions. The `routes` counts cover
evidence HTTP, evidence MCP, projection HTTP, app HTTP, app MCP and MCP use by read tokens,
write tokens or logins. Summing all `ok`, `denied` and `error` counters gives
`summary.events`. Events outside the active inventory are already included.
The summary contains only fixed keys, counts, the version and a coverage
flag. Even these aggregate counts can reveal activity. Review before sharing.
