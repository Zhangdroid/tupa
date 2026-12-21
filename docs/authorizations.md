# Review and revoke an app's access

Use a trusted account client with a login session. `GET /v1/me/authorizations` returns one snapshot of currently active credentials for that account. The response includes `version: 1`, named `apps` ordered by app ID and a separate `personalTokens` list.

```ts
const inventory = await client.authorizations();
const app = inventory.apps.find((entry) => entry.appId === 'example.reader');
```

Each named group contains `grants` with an ID, expiry and scope. Look at every grant before revoking access.

| Kind       | Scope in the inventory                                                       |
| ---------- | ---------------------------------------------------------------------------- |
| Evidence   | Zone, MCP choice, and either a policy or the number of approved items        |
| Projection | Private binding ID and purpose. Only the issuing participant sees the grant. |
| Proposal   | Zone, record, record type and fields the app can propose changing            |

The inventory contains no bearer credentials, record contents, source references, draft text or token labels. An app ID is an owner-assigned name. It does not authenticate a publisher. Review [access history](access-audit.md) to inspect credential use.

## Revoke a named group

After confirmation, call `client.revokeApplication(appId)` or send `POST /v1/me/authorizations/revoke` with exactly `{"appId":"example.reader"}`. The server returns HTTP 204. This action revokes all matching evidence, projection and proposal credentials across zones for the signed-in issuer. It does not remove participant bindings, zone policies, records or grants belonging to someone else. A zone owner cannot inspect or revoke another participant's private credentials through this endpoint.

The server commits all deletions and account audit events together. Concurrent repeated requests produce one revocation event per removed credential. A new authorization issued after the transaction stays active. A subsequent group revocation includes it. Revocation blocks approval of pending [proposals](proposals.md) under those credentials. It cannot erase a copy an app has already downloaded.

For a narrower action, use the individual grant endpoints or the [evidence-only app and zone action](app-grants.md).

## Review personal access tokens separately

Personal tokens have no app ID. A label matching an app ID does not associate the token with that app. These tokens keep their read or write scope until separately revoked or expired. A null zone means the token has no single-zone restriction.

Match the token ID with `GET /v1/me/tokens` in a trusted client if the label helps identify it. Revoke that exact ID using `client.revokePersonalToken(id)` or `DELETE /v1/me/tokens/{id}`. Check login sessions and sharing links separately. Neither appears in the app inventory.
