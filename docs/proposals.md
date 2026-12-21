# Owner-reviewed AI edits

Give an agent permission to suggest changes to selected fields on **one existing record**. Only an authenticated owner session can approve a proposal, reject it or undo an approval. Suggestions do not change records or appear in shared-zone sync before approval.

| Target      | Fields the owner can select |
| ----------- | --------------------------- |
| `tupa.note` | `title`, `content`          |
| `tupa.task` | `title`, `done`             |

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

The agent sends the credential only to `POST /v1/ai/proposals`. Omit `X-Zone-Id`, even for the target zone. The grant defines the target. A patch must include at least one selected field. Titles are trimmed, nonempty and limited to 1,024 characters. Note content is limited to 8,192 characters. Task completion requires a JSON boolean.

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

## HTTP operations

| Credential     | Method and path                    | Behavior                                                                                              |
| -------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Owner session  | POST /v1/me/proposal-grants        | Issue a grant. The token is returned once. Lifetime defaults to seven days and accepts 1–90 days.     |
| Owner session  | GET /v1/me/proposal-grants         | List active grants without their tokens.                                                              |
| Owner session  | DELETE /v1/me/proposal-grants/{id} | Revoke a credential. Safe to repeat.                                                                  |
| Proposal token | POST /v1/ai/proposals              | Submit `requestId` and `patch`. Returns a receipt with HTTP 201.                                      |
| Owner session  | GET /v1/me/proposals               | Private metadata, newest IDs first. Use `limit` from 1 to 50 (default 20) and pass `next` as `after`. |
| Owner session  | GET /v1/me/proposals/{id}          | Metadata, `before` and `patch`.                                                                       |
| Owner session  | POST /v1/me/proposals/{id}/approve | Submit the proposal's `expectedOp` as `expectedOp`.                                                   |
| Owner session  | POST /v1/me/proposals/{id}/reject  | Submit an empty JSON object.                                                                          |
| Owner session  | POST /v1/me/proposals/{id}/undo    | Submit the approval's `appliedOp` as `expectedOp`.                                                    |

Decision responses are metadata only. `state` is `pending`, `approved`, `rejected` or `undone`. Display `grantActive`, `canApprove` and `canUndo` to distinguish a pending proposal from one the owner can still act on. The server always checks these conditions again.

## History and privacy

The account audit at `GET /v1/me/audit` records grant issuance and explicit revocation by grant ID. Submission and decision events use the proposal ID. The proposal history links these IDs to the reviewed and resulting operations. Audit events contain no drafts, prior values, credentials or model prompts.

The metadata database stores the submitted fields and obtains prior values from existing change snapshots. Revocation, password reset and sign-in policy resets invalidate the agent credential. Reissuing a grant cannot reactivate its predecessor's pending proposals. Deleting the target revokes its proposal credentials and clears draft values. Details then have `redacted: true` and null `before` and `patch`, including after restoring the record. Existing record history and backups follow their own lifecycle. Proposal metadata stays private to the account and is excluded from zone exports.

Apply [migration 0013](../server/storage/migrations/0013_proposals.sql) before updating a Worker. Node applies migrations at startup.
