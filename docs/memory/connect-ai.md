# Let ChatGPT or Claude sign in

The ChatGPT and Claude apps connect to an [MCP server](cloud-mcp.md) through OAuth. The owner enters the server's address in the app, approves what it may do on a page, and never copies a token. The page is `/connect` of the web apps that `node scripts/build-web.mjs` builds.

## Turn it on

OAuth is off until you name the approval page. `scripts/deploy/sandbox.mjs` names it for you. `scripts/deploy.mjs` takes it from the environment.

```sh
TUPA_ORIGIN=https://tupa.example.com
TUPA_CONNECT_PAGE=https://tupa.example.com/connect
```

`TUPA_CONNECT_PAGE` must be an HTTPS address without a query, or an HTTP address on `localhost`. `TUPA_ORIGIN` must be the public address. ChatGPT and Claude connect from their own servers, so they cannot reach a server that is only on a home network. In the app, add a custom connector with the address `https://tupa.example.com/mcp`.

## Through the ChatGPT directory

A plugin in the directory of ChatGPT has one fixed address for everyone. For it there is a [relay](../../services/relay/README.md) at `mcp.tupa.one/my`: it asks for the address of the person's server and leads to the same approval page. The server needs nothing for it. There, `redirectHost` is `mcp.tupa.one` and the ID is `ai-client.one.tupa.mcp`. A server that is added directly never uses the relay.

## Build another approval page

The source of `/connect` is `apps/home/web/routes/connect.tsx`. You can replace it with your own page. The app opens the page with the OAuth request in its query. The page needs the owner's login session.

```ts
const request = Object.fromEntries(new URLSearchParams(location.search)) as ConnectionRequest;
const preview = await owner.previewConnection(request);
// { appId, clientName, redirectHost, local, denyUrl }

// After the owner chooses and approves:
const { redirectUrl } = await owner.approveConnection({
  request,
  zoneId,
  access: [{ type: 'tupa.note', mode: 'read' }],
  apps: [{ app: 'trip', mode: 'write' }],
  allowMemory: true,
  expiresInDays: 30,
});
location.assign(redirectUrl);
```

If the owner refuses, send the browser to `denyUrl`. If `previewConnection` fails, show an error and do not redirect, because the request may be forged.

The page must:

- Sign the owner in first and keep the query through that step.
- Show `redirectHost` prominently. It is the address that receives access. `clientName` is what the client calls itself, and nobody has checked it.
- Warn the owner when `local` is true. Any program on that device could be asking. Continue only if the owner just started the connection.
- List each app, record type, field, zone and expiry, and start with nothing selected. Say plainly when an assistant may write. `allowMemory` needs its own choice.
- Refuse to load inside a frame, so another site cannot disguise the approve button. Send `Content-Security-Policy: frame-ancestors 'none'`.

`access` takes the same entries as an [app credential](../build/app-data.md#issue-a-credential), except that `mode` must be `read`. `apps` gives the assistant the [tools of an app](assistant-tools.md), to read or to propose and save changes. They cover every space of that app, not only `zoneId`. One of the two lists must have an entry. No declaration is needed. The owner's choice is the whole grant, and the requested `scope` does not change it.

## Change what it may do

The owner can give more or take something back at any time, without connecting again. In Tupa: Settings, Connected assistants, Change. The page is `/connect?change=<appId>`.

```ts
await owner.changeConnection('ai-client.com.chatgpt', {
  access: [{ type: 'tupa.task', mode: 'read' }],
  apps: [{ app: 'trip', mode: 'read' }],
});
```

`PUT /v1/me/connections/{appId}` replaces the whole choice, with the rules above. It needs the owner's login session, so an assistant cannot give itself more. It applies from the next call on, to every connection of that client, and keeps their end. An assistant may remember its list of tools. When it does not find a new one, start a new chat or refresh the connector there.

## What the client receives

| Item                 | Lifetime                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------- |
| Approval code        | Two minutes, one use                                                                     |
| Access token         | One hour. Works only at `POST /mcp`                                                      |
| Refresh token        | Replaced on every use                                                                    |
| The whole connection | `expiresInDays`, from 1 to 366, default 30. With `null` it lasts until the owner ends it |

After that the owner approves again. The page offers 30 days, 90 days, a year, or no end. The connection appears in the [authorization inventory](../access/authorizations.md) as an app credential with an ID such as `ai-client.com.chatgpt`, derived from `redirectHost`. Revoke it with `client.revokeApplication(appId)`. A password change, a removed passkey or a sign-out in the client also ends it. Tool calls appear in the [access history](../access/access-audit.md).

If an approval code is used twice, or an old refresh token is used again after a minute, the server ends the connection, because someone else may hold a copy.

## Protocol support

The server follows the [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization):

- `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server` describe the endpoints. An unauthenticated request to `/mcp` points to them.
- `POST /oauth/register` accepts dynamic registration. The returned client ID contains the client's name and addresses, so the server stores nothing. Registration grants no access.
- `POST /oauth/token` exchanges codes with PKCE (S256) and refresh tokens. `POST /oauth/revoke` ends a connection.
- Clients are public and have no secret. Redirects go to HTTPS addresses, or to HTTP on the owner's own device.

Client ID metadata documents are not supported, because they would make the server fetch an address chosen by a stranger. Clients that offer them can register instead. Custom URL schemes such as `myapp://` are not accepted.
