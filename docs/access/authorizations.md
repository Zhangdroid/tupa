# Review and revoke an app's access

Use a trusted account client with a login session. `GET /v1/me/authorizations` returns one snapshot of currently active credentials for that account. The response includes `version: 1`, named `apps` ordered by app ID and a separate `personalTokens` list.

```ts
const inventory = await client.authorizations();
const app = inventory.apps.find((entry) => entry.appId === 'example.reader');
```

Each named group contains `grants` with an ID, expiry and scope. Look at every grant before revoking access.

| Kind       | Scope in the inventory                                                                                                                                                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Evidence   | Zone, MCP choice, and either a policy or the number of approved items                                                                                                                                                                                 |
| Projection | Private binding ID and purpose. Only the issuing participant sees the grant.                                                                                                                                                                          |
| Proposal   | Zone, record, record type and fields the app can propose changing                                                                                                                                                                                     |
| App        | Zone, own record types, approved attachment types (`assetTypes`), [other access](../build/app-data.md), memory and MCP choices. A [connected AI client](../memory/connect-ai.md) also shows its claimed name and the host that received the approval. |

The inventory contains no bearer credentials, record contents, source references, draft text or token labels. An app ID is an owner-assigned name. It does not authenticate a publisher. Review [access history](access-audit.md) to inspect credential use.

## Revoke a named group

After confirmation, call `client.revokeApplication(appId)` or send `POST /v1/me/authorizations/revoke` with exactly `{"appId":"example.reader"}`. The server returns HTTP 204. This action revokes all matching evidence, projection, proposal and app credentials across zones for the signed-in issuer. It does not remove participant bindings, zone policies, records or grants belonging to someone else. A zone owner cannot inspect or revoke another participant's private credentials through this endpoint.

The server commits all deletions and account audit events together. Concurrent repeated requests produce one revocation event per removed credential. A new authorization issued after the transaction stays active. A subsequent group revocation includes it. Revocation blocks approval of pending [proposals](../memory/proposals.md) under those credentials. It cannot erase a copy an app has already downloaded.

For a narrower action, use the individual grant endpoints or the [evidence-only app and zone action](app-grants.md).

## Review personal access tokens separately

Personal tokens have no app ID. A label matching an app ID does not associate the token with that app. These tokens keep their read or write scope until separately revoked or expired. A null zone means the token has no single-zone restriction.

Match the token ID with `GET /v1/me/tokens` in a trusted client if the label helps identify it. Revoke that exact ID using `client.revokePersonalToken(id)` or `DELETE /v1/me/tokens/{id}`. Check login sessions and sharing links separately. Neither appears in the app inventory.

## Review the effects of revocation

Call `client.authorizationImpact(appId)` or send `POST /v1/me/authorizations/impact` with exactly `{"appId":"example.reader"}`. This read-only snapshot uses the same account and exact app match as group revocation. The response includes the app ID and version 1.

- `credentials` counts stored evidence, proposal and projection credentials by kind, including expired rows that would be removed. An `app` count appears when the group holds app credentials.
- `privateReferences` counts private pointers that would be deleted with those grants. Their underlying records survive.
- `pendingProposals` counts pending drafts attached to those credentials. Revocation disables approval and retains review history. A stale draft may already be ineligible.

No personal tokens, account logins or other recipients' grants are included. A preview does not lock the group. Revocation covers matching grants present when it commits. Refresh the inventory after the operation.

## Inspect and revoke one login

Apply [migration 0018](../../server/storage/migrations/0018_login_sessions.sql) before updating Workers. Node migrates automatically. Each login, including a pre-existing one, receives a random public identifier independent of its credentials. Refresh rotation preserves this identifier.

With a signed-in session call `client.loginSessions()` or `GET /v1/me/sessions`. The version 1 response has an `items` array. Each row contains `id`, `device`, `current`, `createdAt`, `accessExpiresAt`, `expiresAt` and `deviceSessions`. Times are Unix milliseconds. The final expiry covers the refresh window. An expired access token can still have a live login. Device strings come from clients and may collide. Render them as untrusted text. The count groups live logins by this string. Only the exact caller has `current: true`.

After confirmation call `client.revokeSession(id)` or `DELETE /v1/me/sessions/{id}`. HTTP 204 means no matching login remains for the caller at the time of the operation. Retries and foreign IDs have the same response. The matching access and refresh credentials stop working, including those on the current client if selected. Clear local credentials on self-revocation. The account audit identifies the revoked session by its public ID. This operation cannot remove downloaded copies or revoke app grants, personal tokens, guest invitations or passkeys.

The existing `/v1/me/devices` interface groups logins by device string. Deleting a device or using device-wide logout can end multiple logins with the same string. Use the sessions interface for one login.
