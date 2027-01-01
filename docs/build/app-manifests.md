# Discover app capabilities

Use a trusted account client to call `GET /v1/me/app-manifests`. A login session is required. The response describes the built-in capabilities shipped in the release and contains no account data. It is independent of the selected zone, installed clients and current grants.

```ts
const catalog = await client.appManifests();
const money = catalog.items.find((item) => item.appId === 'tupa.money');
const activity = money?.requests.find(
  (request) => request.kind === 'projection' && request.purpose === 'finance.activity.v1',
);
```

Both the catalog and each entry have `version: 1`. In an entry, `recordTypes` lists record formats the app understands within a zone it already has permission to use. A zone credential can expose the whole zone. Record types are descriptive and cannot restrict a credential. `requests` lists optional, separately authorized cross-app reads. The order of either array is immaterial.

| App ID        | Local use                                       | Optional cross-app request             |
| ------------- | ----------------------------------------------- | -------------------------------------- |
| `tupa.trip`   | Trip, itinerary, tasks, visits and shared bills | Place names only, with MCP off         |
| `tupa.home`   | Tasks and shared bills                          | None                                   |
| `tupa.money`  | Private projection annotations                  | Participant's own financial activity   |
| `tupa.places` | Places and visits                               | Participant's selected visits          |
| `tupa.books`  | Books and highlights                            | None                                   |
| `tupa.notes`  | Notes                                           | Participant's selected book highlights |

These declarations describe data compatibility, including uses that may have no installed client. Shared bills use participants, purchases, repayments and repayment reversals. Adding a local type to a manifest never creates a database schema or authorizes a sync.

To install an app with its own record types, use a [version 2 declaration](app-data.md) instead.

## Review access

Discovery does not issue tokens or change grants. For an evidence request, show the exact field, record types, source zone, expiration and MCP setting. Preview the results and follow [app grants](../access/app-grants.md). For a projection request, review the purpose, participant binding, source policy and expiration in [personal views](../access/personal-views.md). Obtain separate consent for each grant. Never hand an app the account session. Review current authority in [authorizations](../access/authorizations.md) and revoke it separately.

An app ID identifies the intended recipient. It cannot authenticate a publisher, a binary or a bearer. Reusing a built-in ID cannot unlock a projection or bypass an existing grant check. The catalog does not constrain the owner's separate manual grants to other clients. Existing credentials retain their original access until revocation or expiry.

## Validate a third-party declaration offline

```ts
import { validateAppManifest } from '@tupa/sdk';

const declaration = validateAppManifest({
  version: 1,
  appId: 'example.calendar',
  recordTypes: ['example.appointment'],
  requests: [
    {
      kind: 'evidence',
      policy: { kind: 'event.time', recordTypes: ['tupa.booking'] },
      allowMcp: false,
    },
  ],
});
```

`validateAppManifest` checks the format of untrusted JSON. The equivalent Zod schema is `appManifest` from `@tupa/schemas/app-manifests`. Use a namespaced app ID and unique record types. Reserved Tupa record types must already be supported. Declare at least one record type or request. Evidence requests require an existing field policy and an explicit MCP flag. Projection requests require a supported purpose such as `{ kind: 'projection', purpose: 'finance.activity.v1' }`. Combine eligible record types under one evidence policy. Duplicate purposes, duplicate policies, wildcards, arbitrary field paths, endpoints, scripts, secrets and undeclared properties are invalid.

`validateBuiltinAppManifest` additionally requires an exact match to a declaration bundled with the SDK. `client.appManifests()` checks every returned item against the same trusted set and rejects unknown IDs, changed requests, duplicate IDs and incompatible versions. A server may advertise a subset. If verification fails, check release compatibility and review the proposed changes before upgrading. A copied declaration still proves nothing about its sender.

There is no remote registration, plugin download, code execution or automatic grant path. To extend the built-in catalog, review the static declarations in [the schema package](../../packages/typescript/schemas/src/app-manifests.ts), update the [wire expectations](../../conformance/v1/test_app_manifests.py) and ship compatible SDK and server versions.

## Plan an app release locally

Application release numbers change independently of manifest and HTTP protocol versions. The [app starter](app-kit.md) writes a companion `release.json` beside `manifest.json`. For an older starter, add the companion file yourself with your actual app ID, release and supported API range. Keep existing v1 manifests unchanged.

```json
{
  "version": 1,
  "appId": "example.calendar",
  "release": "1.10.0",
  "api": { "min": 1, "max": 1 }
}
```

Use three decimal integers without leading zeros for a stable release. Each component accepts at most nine digits. API bounds are positive integers and inclusive. Both documents must identify the same app. The planner reads local JSON only. It cannot run publisher code, register a client, contact a server, grant access or uninstall anything.

```sh
node scripts/tupa.mjs app lifecycle install ../candidate
node scripts/tupa.mjs app lifecycle compare ../installed ../candidate
node scripts/tupa.mjs app lifecycle remove ../installed
```

The SDK equivalent is `planAppLifecycle(previous, candidate)` from `@tupa/sdk`. Supply `{ metadata, manifest }` for each release. Pass `null` for the previous release on installation or the candidate on removal. The result describes the intended transition using numeric version ordering, including downgrades. The API compatibility check uses this release's protocol version 1. An incompatible candidate or a changed declaration under an unchanged release number produces `status: "blocked"` and CLI exit 2. Malformed input or mismatched app IDs exit 1. Other results exit 0 and report `review` or `unchanged`.

For an upgrade, compare the record types and access changes. Field requests are compared by field and record type. Each MCP request is listed separately from direct evidence access. New access requires an explicit user choice. For removed requests and uninstall plans, inspect [current grants and revocation impact](../access/authorizations.md). Removing a declaration never revokes an existing token. Preserve local and unsynced data before changing readers or removing an app. A downgrade needs explicit data compatibility review.

Run `app plan` separately to compare payload schemas and examples. The lifecycle planner cannot verify source code, the publisher, a remote host or compatibility with every stored record. Even an unchanged declaration requires a trusted distribution channel.

## Keep a reviewed local installation history

A trusted owner application can register the selected release on this device. This records a manifest and release metadata only. It never installs executable code, fetches resources declared by an app, changes cloud permissions or deletes app data. Use a private [SQLite driver](../sync/offline.md) and the owner's existing session.

```ts
import { AppRegistry } from '@tupa/sdk/app-registry';

const registry = await AppRegistry.open(driver, owner);
const review = await registry.preview('example.calendar', { manifest, metadata });
```

Opening checks the signed-in account online. Local state is separate per origin and account. Reopen after a login or credential rotation. Call `registry.installed()` for current entries and `registry.history(appId)` for up to 30 decisions, newest first. Pass the last revision as the second argument for the next history page. The registry contains release documents, timestamps, revision numbers and decision fingerprints. Keep it private. It stores neither credentials nor the grant inventory.

Preview checks the proposed release, compares it with the installed release and retrieves current grants under the exact app ID from the owner account. Inspect `review.previous`, `review.next`, the lifecycle `plan` and every entry in `review.grants`. The report is private. An unrelated personal token with a matching label cannot be attributed to the app.

- `declared` means a projection purpose or ongoing evidence policy is covered by the declaration, including the record types and any MCP access. A match does not prove who holds a token or establish consent for its zone.
- `outside_declaration` flags access beyond the candidate's requests. `not_described` covers individual selections and proposal credentials. Inspect these separately.
- For uninstallation, pass `null` as the candidate. All remaining app grants are marked `retained_after_removal`. Decide separately whether to [revoke](../access/authorizations.md) any of them.

Only proceed on a `review` plan after the owner accepts that exact preview. Keep the displayed fingerprint separately.

```ts
const receipt = await registry.confirm(review, {
  confirm: true,
  fingerprint: displayedFingerprint,
});
```

Confirmation rechecks live named grants and the local revision. A changed preview, changed grants or a concurrent local update requires a new review. A repeated confirmation of the latest saved decision returns the same receipt. A declaration cannot reuse an earlier release number with changed permissions, types or API range, even after uninstallation. A blocked or unchanged plan creates no entry. For reserved `tupa.*` IDs the candidate must match a built-in declaration in this SDK.

Approval changes only the local registry. A cloud grant can change immediately after a preview or confirmation. The registry provides no authorization decisions to API routes. Review the [privacy report](../access/privacy-review.md) before explicitly issuing or retiring credentials. Preserve pending edits and check data compatibility separately before changing or removing an application.
