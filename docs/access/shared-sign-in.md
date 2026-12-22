# Sign in once

A person signs in to one Tupa app, and the other Tupa apps on that device are signed in too. Signing out in one signs out all of them. There is no central Tupa account: the sign-in belongs to the person's own server.

## Which server

| Platform | How the app finds the server                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Web      | The server hosts the web apps, so the page's own address is the server. Nothing to enter.                                                     |
| iOS      | The first app asks for the address, such as `my.example.com`. The other apps read it with the sign-in. Someone without a server gets a guide. |

Web apps are served from one address, each under its own path, such as `/trip/`. Apps on separate subdomains cannot share this sign-in.

The server serves everything in `dist/web`: `dist/web/trip/index.html` answers `/trip/` and every path below it that is not a file, and `dist/web/index.html` answers the rest. An app must be built as static files for its own path. Files under `assets/` are cached forever, so their names need a content hash. The API keeps `/v1`, `/mcp`, `/oauth`, `/download`, `/.well-known`, `/health` and `/openapi.json`.

## Web apps

```ts
import { createAccount } from '@tupa/account';

const account = createAccount({ label: 'Safari on Mac' });
account.subscribe(() => render(account.state));

await account.signIn({ email, password }); // Asks for the passkey if the account requires it
await account.signInWithPasskey();
await account.recover({ email, code }); // Signs in once with a recovery code
await account.client.create('tupa.note', { title: 'Hello', content: '' }); // A TupaClient that renews its access
await account.signOut(); // Ends the sign-in for every app in this browser
```

`account.state.status` is `loading`, `signed-out` or `signed-in`. When the server cannot be reached, a person who signed in before stays `signed-in` with `offline: true`, so the app can open its offline copy.

- The device key is in an `HttpOnly`, `SameSite=Strict` cookie that is sent only to `/v1/auth`. Scripts cannot read it, and the cookie alone gives no access to data. The page holds only a 15-minute access token in memory.
- `localStorage` keeps the name, email and Personal zone of the person for offline starts. It holds no credential.
- If another app signs in as someone else, requests in progress fail with `account_changed` instead of being sent as the new person. Keep each person's offline data under their own account ID.

In React, put `AccountProvider` around the app's `Stage`, show `SignInScreen` while `useAccount().state.status` is `signed-out`, and add `AccountSection`, `PreferencesSection`, `ServerSection` and `AccountDetails` to the settings. `ServerSection` says in plain words where the data is, with the address of the server after them. `AccountDetails` has one line for each thing that people need once in a while, and signs out this device. Its ways to sign in add passkeys and make recovery codes. Its devices list where the person is signed in and sign out a lost one. Its data part downloads everything as one ZIP file, in the [archive format](../operate/cloud-archive.md), and deletes the account. Deleting erases the person's zones from the server, also for others who share them, and then what every app kept in this browser. The server never opens its setup again, so its owner reads that it has to be installed anew. The one who runs the server also finds [everyone with an account](zone-members.md#see-and-remove-the-people-on-a-server) there, and can remove someone. `AccountAvatar` is the button at the top right of an app. It shows the face that the person chose, else their photo, else a face that follows from their account, the same one everywhere. `SignInScreen` takes the shared `Brand` and `PageFooter` as `header` and `footer`. They come from `@tupa/account/react`, need `@tupa/account/styles.css`, and speak English unless `language` is Chinese.

### Photo and preferences

`user.photo` holds the picture itself, so it shows offline and from the first frame. It is `null` without one, and missing when the server is too old to keep photos.

What a person chooses in `PreferencesSection` applies to every app and reaches their other devices: language, colors, temperature, 12 or 24 hours, the first day of the week and the currency. `preferences` in `@tupa/account/preferences` keeps a copy in the browser, so a choice works before signing in and without a connection, and it is sent later. The server wins over a choice made before the first sign-in, and a choice never moves to another person who signs in on the same device.

- `useRegion(language)` returns a language tag that carries the clock, the week and the degrees, such as `en-US-u-fw-mon-hc-h23`. Give it to `Intl` and to the date and time controls. Do not read `navigator.language` for these.
- `homeCurrency()` is the currency that a new amount starts in.
- `useSavedScheme()` applies the colors. Call it once near the root.

In development, forward `/v1` from the app's development server to the Tupa server so both have the same origin.

## The home app

[`apps/home`](../../apps/home) answers at the root of every server:

| Path     | Page                                                                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/setup` | The first visit. Opened with a one-time link, it creates the owner with a passkey or a password, shows recovery codes for an account without a password, and shows a QR code |
| `/`      | The installed apps, a QR code that signs in a phone, and the account                                                                                                         |
| `/join`  | Where an invitation leads. It says who invites to what, creates an account or signs in, joins, and opens `/<app>/?join=<zoneId>`. The secret leaves the address at once      |
| `/pair`  | Where the QR code leads a phone's own camera app. It says to scan inside a Tupa app                                                                                          |
| `/data`  | Everything the person keeps, with who can open it. See [Your data](../data/inventory.md)                                                                                     |

`pnpm build:web` builds it and every other app under `apps/` into `dist/web`. An app sets its path and name in its `package.json` with `"tupa": { "path": "trip", "name": "Trip" }` and brings an `icon.svg`. Then the home page lists it.

## iOS apps

[`packages/account-apple`](../../packages/account-apple/README.md) holds the sign-in state, the sign-in screen and the account rows for settings. The device key is in a Keychain group that only apps from the same developer team can read. It stays on the device and out of backups. Signing out works offline: the key is erased from the device, and the server is told if it can be reached.

## Protocol

[Account API](cloud-auth.md#one-sign-in-for-every-app-on-a-device) describes the two requests behind this. A client in another language can use them directly.
