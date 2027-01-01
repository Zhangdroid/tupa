# Cloud account API

Send JSON with `Content-Type: application/json`. Protected account endpoints use `Authorization: Bearer <accessToken>`. Errors return `{"error":"code"}`.

## Sign-in and registration

| Method and path                | Request                                                   | Success                                    |
| ------------------------------ | --------------------------------------------------------- | ------------------------------------------ |
| `POST /v1/auth/register`       | `{email,password,name?,device?,invite?,bootstrap?,join?}` | `201`, `{accessToken,refreshToken,zoneId}` |
| `POST /v1/auth/login`          | `{email,password,device?}`                                | `200`, `{accessToken,refreshToken,zoneId}` |
| `POST /v1/auth/refresh`        | `{refreshToken}`                                          | `200`, `{accessToken,refreshToken,zoneId}` |
| `POST /v1/auth/logout`         | Session bearer                                            | `204`, the device’s sessions are revoked   |
| `POST /v1/auth/device`         | Session bearer and `{cookie?,label?}`                     | `201`, `{deviceKey?,expiresAt}`            |
| `POST /v1/auth/device/session` | `{deviceKey?}` or the device cookie                       | `200`, `{accessToken,zoneId,expiresAt}`    |
| `POST /v1/auth/device/pair`    | Session bearer                                            | `201`, `{code,expiresAt}`                  |
| `POST /v1/auth/device/preview` | `{code}`                                                  | `{name,email,expiresAt}`                   |
| `POST /v1/auth/device/claim`   | `{code,label?,cookie?}`                                   | `201`, `{deviceKey?,expiresAt}`            |
| `POST /v1/auth/recovery-codes` | Session bearer and `{password?}`                          | `201`, `{recoveryCodes}`                   |
| `POST /v1/auth/recover`        | `{email,code,device?}`                                    | `200`, `{accessToken,refreshToken,zoneId}` |
| `POST /v1/auth/invites`        | Administrator session bearer and `{email}`                | `201`, `{token}`                           |

Registration trims and lowercases the email, requires a password between 8 and 1,024 characters, and creates a Personal zone. The first account is an administrator. Open registration accepts sign-ups. Invite registration requires a single-use, email-bound invitation that expires in seven days. Use the configured bootstrap secret only to initialize an unclaimed installation. The first transaction seals setup permanently. Closed registration allows only that initial setup and explicit administrator invitations. A [link into a zone](zone-members.md#join) that the administrator sent also creates an account, never an administrator. Guest shares never do.

Run `pnpm cloud:setup` for a local installation. For a tupa-cloud-dev Worker deployed with its canonical TUPA_ORIGIN and private development secrets, run `pnpm cloud:setup --dev`. The helper asks for an email and password in the terminal, then creates the owner account. The password is not shown. For automation, pipe the email and password as two lines of standard input. The helper exchanges the operator secret for a ticket that expires after ten minutes and becomes invalid when the first registration succeeds.

## One sign-in for every app on a device

Tupa apps on one device share a sign-in, as described in [Sign in once](shared-sign-in.md). After a login, the first app calls `POST /v1/auth/device`. The returned device key replaces the login's refresh token. Any app that can read the key calls `POST /v1/auth/device/session` for its own access token.

The key does not rotate, so apps can ask at the same time without signing each other out. It ends 90 days after its last use. Signing out in any app, removing the device or its session, changing the password, or changing the sign-in policy ends the key and every access token issued from it. An access token issued from the key keeps the time of the original login, so it does not count as a recent sign-in.

### Sign in another device with a QR code

A signed-in device calls `POST /v1/auth/device/pair` and shows the server's address with the code as a QR code: `https://my.example.com/pair#pair_…`. The new device sends the code to `POST /v1/auth/device/claim` and receives its own device key. A browser sends `cookie: true` and gets the key as an HttpOnly cookie, so the camera of any phone can open the address and sign in there. If that browser was signed in before, the earlier sign-in ends. The page first asks `POST /v1/auth/device/preview` whose account it is, which leaves the code unused, and claims it only after a tap. Someone could otherwise send a link that signs a person in to a foreign account. The code works once, for three minutes, and only while the first device stays signed in. The new sign-in appears in the list of devices and never counts as a recent sign-in. Anyone who sees the code can use it, so show it only on request.

## First setup in a browser

`GET /v1/auth/setup` returns `{open,sandbox}` to anyone. `open` is true until the first account exists. The operator exchanges the setup key for a ticket with `POST /v1/auth/setup`, and gives the owner the link `https://my.example.com/setup#<ticket>`. The ticket is in the fragment, so it is not sent in the page request. Add `--link` to `node scripts/setup.mjs` to print the link. It works for ten minutes, or for a day with `--link --day`. A new one can be made until an account exists. Anyone who has the link can become the owner, so send it only to that person.

## Passkeys

The server provides the passkey API and leaves the page to a client. A browser client must run on the installation's own origin. Configure TUPA_ORIGIN as the exact HTTPS origin without a trailing slash, or http://localhost:8787 for development. Use the same RP domain across storage moves. Use a verifier from [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server). Use discoverable credentials and require user verification.

- Under /v1/auth/passkeys, GET the collection with a session to list keys. POST register/options with password after a recent sign-in. Pass options through PublicKeyCredential.parseCreationOptionsFromJSON and navigator.credentials.create. POST register/verify with transaction, response and optional label.
- To create an account without a password, POST signup/options with `{email,name?,invite?,bootstrap?,join?}`, create the credential, and POST signup/verify with the same fields, transaction, response and optional label. The rules for registration apply. The reply holds the session and six recovery codes.
- POST login/options to begin direct sign-in. For two-step accounts POST /v1/auth/login returns HTTP 202 with next, transaction and options after password verification. In either case pass options through PublicKeyCredential.parseRequestOptionsFromJSON and navigator.credentials.get. POST login/verify with transaction and response. Transactions expire after three minutes and are single use.
- POST policy with password and requireBoth after a recent sign-in. Enabling both requires at least one key. Save the six returned recovery codes offline. Policy changes invalidate sessions and personal tokens. POST remove with id and password to remove a key. The last required key cannot be removed.
- To recover a two-step account, start password login and POST recover with that transaction and one recovery code. This removes passkeys, invalidates remaining codes and sessions, and returns to password login. Enroll replacement keys immediately. Email password reset cannot disable a required second step. An installation without mail or an accessible recovery channel cannot recover a lost password automatically.

### Accounts without a password

An account created with a passkey has no password, and no password signs in to it. Where a request takes `password`, such an account leaves it out and needs a login from the last ten minutes instead. Otherwise the server answers `403 recent_login_required`, and the client signs in with the passkey again. The last passkey cannot be removed. `POST /v1/me/password` without `currentPassword` adds a password. The policy that requires both steps needs a password first.

Any account can make recovery codes with `POST /v1/auth/recovery-codes`. The six new codes replace all earlier ones and are shown once. Each code signs in once through `POST /v1/auth/recover`, which counts as a recent login, so the person can add a new passkey right away. A code cannot replace the second step of a two-step account. Passkeys belong to the server's address, so recovery codes are also the way back in after the address changes.

Clients can supply a stable device identifier of up to 128 characters to manage sessions by device. A generated identifier is used when omitted. Access tokens expire after 15 minutes. A refresh succeeds once, rotates both credentials, and preserves the device and the original 30-day session expiration. Clients should serialize refresh requests for the same session.

## Email verification and password recovery

| Method and path                | Request            | Success |
| ------------------------------ | ------------------ | ------- |
| `POST /v1/auth/verify/request` | Session bearer     | `202`   |
| `POST /v1/auth/verify`         | `{token}`          | `204`   |
| `POST /v1/auth/reset/request`  | `{email}`          | `202`   |
| `POST /v1/auth/reset`          | `{token,password}` | `204`   |

The delivery callback receives the destination email, code kind, and opaque token. Verification and reset requests require a configured delivery callback. Verification codes expire in 24 hours and reset codes expire in 30 minutes. A completed reset verifies control of the email and revokes every session and personal access token. Reset requests for unknown email addresses also return `202`.

## Account management

All account management endpoints require a session bearer.

| Method and path             | Request                                  | Success                                                                                               |
| --------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `GET /v1/me`                |                                          | `200`, `{id,email,name,verified,admin,quota,zoneId,photo}`                                            |
| `PATCH /v1/me`              | `{name}`                                 | `200`, updated profile                                                                                |
| `GET /v1/me/photo`          |                                          | `200`, the photo of the person                                                                        |
| `PUT /v1/me/photo`          | JPEG, PNG or WebP, up to 256 KiB         | `200`, `{photo}`                                                                                      |
| `DELETE /v1/me/photo`       |                                          | `204`                                                                                                 |
| `GET /v1/me/settings`       |                                          | `200`, `{settings}`                                                                                   |
| `PATCH /v1/me/settings`     | `{settings}` with only the changes       | `200`, `{settings}` with all of them                                                                  |
| `POST /v1/me/password`      | `{currentPassword,password}`             | `204`, all sessions and personal access tokens revoked                                                |
| `GET /v1/me/devices`        |                                          | `200`, `{devices}` with each device's `id`, `createdAt`, `expiresAt`, and `current`                   |
| `DELETE /v1/me/devices/:id` |                                          | `204`, sessions for that device revoked                                                               |
| `GET /v1/me/tokens`         |                                          | `200`, `{tokens}` with `id`, `label`, `scope`, `zoneId`, `createdAt`, and `expiresAt`                 |
| `POST /v1/me/tokens`        | `{label?,scope?,zoneId?,expiresInDays?}` | `201`, `{id,token,label,scope,zoneId,expiresAt}`                                                      |
| `DELETE /v1/me/tokens/:id`  |                                          | `204`, personal access token revoked                                                                  |
| `GET /v1/me/audit`          | Optional `?before=<seq>`                 | `200`, `{events}` with up to 100 entries containing `seq`, `action`, `at`, and `device`, newest first |
| `DELETE /v1/me`             | `{password}`                             | `204`, owned cloud data and account removed                                                           |

`quota` is the fixed quota of the account. An administrator [may keep more](../build/extensions.md#installation-policy), which `GET /v1/storage` tells.

`photo` is `null` or an ID that changes with every new photo, so a client knows when to load it again. Send photos cropped to a square. They take no storage quota. People in a [shared zone](zone-members.md#show-joined-zones) see each other's. The setting `face`, one of the emoji in `packages/typescript/schemas/src/faces.ts`, stands in front of the photo. The server keeps the look of a person the same everywhere. A change of either goes into the `tupa.participant` with their account ID as `member`, in every zone they may edit. A face or photo that they choose there themselves goes into the account. The latest choice counts.

Settings are texts that all apps and devices of a person share. A missing key follows the device, and `null` removes one. The shared keys are `language`, `colors` (`light`, `dark`), `temperature` (`celsius`, `fahrenheit`), `clock` (`12`, `24`), `weekStart` (`monday`, `saturday`, `sunday`), `currency` (such as `USD`) and `sights` (`hidden` stops looking up sights). An app puts its name in front of its own, such as `trip.map`. Apps must ignore a value that they do not know. The change that reaches the server last wins.

For access to a single booking time or reviewed excerpt, create an [app grant](app-grants.md). App grants use separate credentials and have their own list and revocation endpoints.

Personal access tokens default to `read` scope and 30 days. Callers can request `write` scope or an expiration between one and 90 days. A supplied zone ID binds the token to that owned zone. Other requests default to the Personal zone when the token and request leave the zone unspecified. The raw token is returned once.

Account deletion returns `409` while an active upload holds a reservation. If a storage error interrupts a purge, the account stays locked and deletion returns `503`. Retry deletion on the same device with the same token and password while the original session is within its 30-day lifetime.

The database stores SHA-256 digests of opaque credentials. Passwords use PBKDF2-HMAC-SHA-256 with independent random salts. The standalone service defaults to 600,000 iterations. The Workers service uses 100,000 iterations with an HMAC-SHA-256 verifier keyed by the required `TUPA_PEPPER` deployment secret. Set that secret before enabling password authentication, and retain it for the lifetime of the stored verifiers. Login and code requests have 15-minute rate limits.
