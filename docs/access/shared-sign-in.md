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
await account.client.create('tupa.note', { title: 'Hello', content: '' }); // A TupaClient that renews its access
await account.signOut(); // Ends the sign-in for every app in this browser
```

`account.state.status` is `loading`, `signed-out` or `signed-in`. When the server cannot be reached, a person who signed in before stays `signed-in` with `offline: true`, so the app can open its offline copy.

- The device key is in an `HttpOnly`, `SameSite=Strict` cookie that is sent only to `/v1/auth`. Scripts cannot read it, and the cookie alone gives no access to data. The page holds only a 15-minute access token in memory.
- `localStorage` keeps the name, email and Personal zone of the person for offline starts. It holds no credential.
- If another app signs in as someone else, requests in progress fail with `account_changed` instead of being sent as the new person. Keep each person's offline data under their own account ID.

In development, forward `/v1` from the app's development server to the Tupa server so both have the same origin.

## iOS apps

[`packages/account-apple`](../../packages/account-apple/README.md) holds the sign-in state, the sign-in screen and the account rows for settings. The device key is in a Keychain group that only apps from the same developer team can read. It stays on the device and out of backups. Signing out works offline: the key is erased from the device, and the server is told if it can be reached.

## Protocol

[Account API](cloud-auth.md#one-sign-in-for-every-app-on-a-device) describes the two requests behind this. A client in another language can use them directly.
