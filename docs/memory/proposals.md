# Owner-reviewed AI edits

Give an agent permission to suggest changes to selected fields on **one existing record**. Only an authenticated owner session can approve a proposal, reject it or undo an approval. Suggestions do not change records or appear in shared-zone sync before approval.

| Target                       | Fields the owner can select                           |
| ---------------------------- | ----------------------------------------------------- |
| `tupa.note`                  | `title`, `content`                                    |
| `tupa.task`                  | `title`, `done`                                       |
| `tupa.event`, `tupa.booking` | `title`, `start`, `end` on a scheduled itinerary item |

For any other record type, the owner can select the fields listed in `suggests` by its installed [declaration](../build/app-data.md). A suggested value is text, a number or a boolean.

An itinerary item must already have a valid [Trip schedule](../build/trip.md), including `itineraryV1` and a start time. A draft edits a local itinerary record only. It cannot contact a reservation service, change a booking with a vendor or touch payments. The zone, schedule metadata, time zone, location, private notes and all other fields remain outside the editable set.

The credential cannot read the record, create or delete anything in the zone, submit a proposal for another record or use MCP. It never grants access to financial data. Existing write tokens still allow direct edits. Revoke any broader credential previously issued to the agent if the owner expects review-only behavior.

## Grant and submit

Choose the target in a trusted account client and show the owner the app ID, fields, zone and expiry. Namespaced app IDs identify intended recipients. Anyone with the bearer token can submit proposals under that grant.

```ts
const grant = await owner.createProposalGrant({
  appId: 'example.editor',
  zoneId: note.zoneId,
  recordId: note.id,
  fields: ['content'],
  expiresInDays: 3,
});
```

Transfer only the issued token through a private channel. Keep both the owner session and the agent credential out of model prompts, logs and URLs. Decide separately what context, if any, the agent may receive.

```ts
const agent = new TupaClient(origin, { accessToken: receivedToken });
const receipt = await agent.submitProposal({
  requestId, // A new UUIDv7 per intended suggestion. Persist it for retries.
  patch: { content: 'Bring the adapter and confirm the departure time.' },
});
```

The agent sends the credential only to `POST /v1/ai/proposals`. Omit `X-Zone-Id`, even for the target zone. The grant defines the target. A patch must include at least one selected field. Titles are trimmed, nonempty and limited to 1,024 characters. Note content is limited to 8,192 characters. Task completion requires a JSON boolean. Travel times require ISO timestamps with a UTC indicator or explicit offset. When proposing both endpoints, keep the end at or after the start. When proposing one endpoint the agent receives no validation feedback about the private counterpart. The owner preview checks the combined interval and returns `canApprove: false` for an invalid result.

The server captures the target operation at submission. The agent receives only `id` and `requestId`. Retrying the same validated patch and request ID under the same active grant returns the same receipt. Changing the patch under that ID returns HTTP 409. A retry cannot move a proposal to a newer record version.

## Owner review and undo

In the trusted client, list proposals and open a specific proposal to see the prior and suggested values. Show the recipient, target and changed fields alongside the diff. Treat suggested content as untrusted data. A task's absent completion flag differs from `false`.

```ts
const proposal = await owner.proposal(receipt.id);
// Display proposal.before and proposal.patch, then wait for explicit approval.
const approved = await owner.approveProposal(proposal.id, proposal.expectedOp);
```

Rejection is a separate decision using `owner.rejectProposal(proposal.id)`. An approved proposal can be reversed, even after revoking the agent, if its exact operation remains current. After explicit confirmation call `owner.undoProposal(approved.id, approved.appliedOp!)`. Undo writes a new revision, restores the selected prior values and unsets fields that were originally absent. It cannot erase earlier revisions or copies already synchronized to other devices.

Approval and undo use the ordinary record validation, change feed and indexing path. The record update, decision and audit event commit together. The server checks the owner session, proposal state and exact record operation at commit. Approval also requires the original active grant. Repeating a completed decision in the same state is safe. A competing decision, a stale operation or an expired or revoked grant blocks approval with HTTP 409. Reload the proposal and current record. A new suggestion requires a new request ID and a fresh review.

## Review a selection together

Select one to eight proposal IDs for the same app and zone, with at most one suggestion per target record. Each agent submission uses its own record-specific grant. A proposal ID, grant ID, request ID, app ID, zone, record and source operation link each diff to its origin. These identifiers do not attest to the accuracy of a suggestion or the identity of a model.

```ts
import { prepareProposalReview } from '@tupa/sdk';

const preview = await owner.previewProposals({
  appId: 'example.itinerary',
  zoneId,
  ids: [eventSuggestion, bookingSuggestion, taskSuggestion],
});
```

Read `preview.items` in the requested order. Show the exact changes, authorizations and current eligibility. Display travel instants in the item's time zone. Await an explicit choice for each change. For example, after the owner approves the event, rejects the booking edit and skips the task, send only those two decisions.

```ts
const selection = prepareProposalReview(preview, [
  { id: eventSuggestion, action: 'approve' },
  { id: bookingSuggestion, action: 'reject' },
]);
const receipt = await owner.reviewProposals(selection);
```

The helper builds a request offline. It sends nothing and omits unselected suggestions. For an undo, fetch the approved proposal in a new preview, confirm its reversal and pass `action: 'undo'`. A rejection records a decision without changing the underlying record. It can dismiss a stale or revoked proposal. Approval and undo each require their exact reviewed operation to remain current.

A review commits all requested decisions, edits, history and audit events in a single transaction. An invalid operation, incompatible decision, missing target or raced approval guard rolls back the other changes in that request. Retrying the same selection after losing the response cannot repeat an edit. An already completed decision in the requested state is a no-op. A later conflicting action requires another review. Independent edits and decisions already committed by other clients remain in place.

## HTTP operations

| Credential     | Method and path                    | Behavior                                                                                                                                                                                                                       |
| -------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Owner session  | POST /v1/me/proposal-grants        | Issue a grant. The token is returned once. Lifetime defaults to seven days and accepts 1–90 days.                                                                                                                              |
| Owner session  | GET /v1/me/proposal-grants         | List active grants without their tokens.                                                                                                                                                                                       |
| Owner session  | DELETE /v1/me/proposal-grants/{id} | Revoke a credential. Safe to repeat.                                                                                                                                                                                           |
| Proposal token | POST /v1/ai/proposals              | Submit `requestId` and `patch`. Returns a receipt with HTTP 201.                                                                                                                                                               |
| Owner session  | GET /v1/me/proposals               | Private metadata, newest IDs first. Use `limit` from 1 to 50 (default 20) and pass `next` as `after`.                                                                                                                          |
| Owner session  | GET /v1/me/proposals/{id}          | Metadata, `before` and `patch`.                                                                                                                                                                                                |
| Owner session  | POST /v1/me/proposals/preview      | Submit `{appId, zoneId, ids}` to obtain `{version: 1, items}` containing the selected details.                                                                                                                                 |
| Owner session  | POST /v1/me/proposals/review       | Submit `{appId, zoneId, items}`. Each item contains `id`, `action` and `expectedOp`. Use the original `expectedOp` for approve or reject and `appliedOp` for undo. Returns `{version: 1, items}` containing decision metadata. |
| Owner session  | POST /v1/me/proposals/{id}/approve | Submit the proposal's `expectedOp` as `expectedOp`.                                                                                                                                                                            |
| Owner session  | POST /v1/me/proposals/{id}/reject  | Submit an empty JSON object.                                                                                                                                                                                                   |
| Owner session  | POST /v1/me/proposals/{id}/undo    | Submit the approval's `appliedOp` as `expectedOp`.                                                                                                                                                                             |

Decision responses are metadata only. `state` is `pending`, `approved`, `rejected` or `undone`. Display `grantActive`, `canApprove` and `canUndo` to distinguish a pending proposal from one the owner can still act on. The server always checks these conditions again.

## History and privacy

The account audit at `GET /v1/me/audit` records grant issuance and explicit revocation by grant ID. Submission and decision events use the proposal ID. The proposal history links these IDs to the reviewed and resulting operations. Audit events contain no drafts, prior values, credentials or model prompts.

The metadata database stores the submitted fields and obtains prior values from existing change snapshots. Revocation, password reset and sign-in policy resets invalidate the agent credential. Reissuing a grant cannot reactivate its predecessor's pending proposals. Deleting the target revokes its proposal credentials and clears draft values. Details then have `redacted: true` and null `before` and `patch`, including after restoring the record. Existing record history and backups follow their own lifecycle. Proposal metadata stays private to the account and is excluded from zone exports.

Apply all migrations through [0017](../../server/storage/migrations/0017_trip_proposals.sql) before updating a Worker. Node applies migrations at startup. The upgrade widens the proposal type constraint introduced in [0013](../../server/storage/migrations/0013_proposals.sql), preserves existing proposals and retains their original audit events. Back up and [rehearse the upgrade](../operate/upgrade-rehearsal.md) first.
