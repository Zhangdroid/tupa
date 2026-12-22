# Tupa MCP

To let an AI assistant read selected parts of your memory, [give it an app credential](#give-an-ai-assistant-limited-access). It sees only the record types and fields you approve.

For a selected time or excerpt, or ongoing access to one approved field such as a book title or an event time, use an [app grant](../access/app-grants.md) with explicit MCP access. It exposes only `list_evidence`. Omit arguments for fixed selections. For ongoing grants, optionally pass `limit` (1–20) and use the returned `next` as `after` on the following page. The broader [personal token tools](#personal-token-tools) require a separate credential.

## Give an AI assistant limited access

Install a declaration that lists what the assistant may ask for. It needs no record types of its own. Then issue a credential with the entries you approve.

```ts
await owner.installApp({
  version: 2,
  appId: 'example.assistant',
  types: {},
  access: [
    { type: 'tupa.note', mode: 'read' },
    { type: 'example.piano.practice', fields: ['piece', 'minutes'] },
  ],
});
const grant = await owner.createAppCredential('example.assistant', {
  zoneId,
  access: [{ type: 'tupa.note', mode: 'read' }],
  allowMemory: true,
  allowMcp: true,
  expiresInDays: 30,
});
```

Both switches are off by default. `allowMcp` opens `POST /mcp`. `allowMemory` adds memory search and extracted facts, over MCP and HTTP. Give the assistant the MCP address and `grant.token`, which is shown once.

| Tool                                                   | Result                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `describe_access`                                      | The approved types, fields and expiry                                          |
| `get_context`                                          | [What to read before answering](context.md), or `none`. Needs `allowMemory`.   |
| `search_memory`                                        | [Search by meaning](search.md) with sources. Needs `allowMemory`.              |
| `list_memories`                                        | [Facts a model extracted](memory-review.md), with quotes. Needs `allowMemory`. |
| `search`, `list_records`, `get_timeline`, `get_record` | Whole records of the approved types                                            |
| `read_shared_fields`                                   | Approved fields of another app's type                                          |

All of these tools are read-only, even if the credential can write records over HTTP. An assistant that signed in through OAuth can also get the [tools of an app](assistant-tools.md), which can write. Every call except `describe_access` appears in the [access history](../access/access-audit.md) under the assistant's app ID. Call `client.revokeApplication(appId)` to stop access at once. An assistant keeps what it has already read, and its provider may store it.

When only some fields are approved, search matches only text in those fields. It leaves out the record's title and date unless those fields are approved too. Dated answers for built-in types need `mode: 'read'`. Lists and nested values inside an approved field are readable through `read_shared_fields` but are not searched. Facts appear only for types approved with `mode: 'read'`.

### Which assistants can connect

Claude Code can use the token directly:

```sh
claude mcp add --transport http tupa https://your-server.example/mcp \
  --header "Authorization: Bearer $TUPA_TOKEN"
```

The ChatGPT and Claude apps sign in through OAuth instead. See [Let ChatGPT or Claude sign in](connect-ai.md).

## Personal token tools

Use `get_context` before answering a question about the user. See [context](context.md). Use the read-only `search_memory` tool for ranked excerpts, appointment evidence and media anchors. It accepts a query, optional day, time zone, type and result limit. The default scope is the current zone. A zone-bound token cannot request all zones. See [memory search](search.md).

Tupa serves Streamable HTTP at `POST /mcp`. The public Trip connector is separate and has no access to cloud records. Use a bearer token from `POST /v1/me/tokens`. Prefer a short-lived read token bound to one zone. Clients must be able to send the Authorization header. For clients that sign in through OAuth, see [Let ChatGPT or Claude sign in](connect-ai.md).

Read tools are `search`, `list_records`, `get_record`, `get_related`, `get_timeline`, `find_people`, `find_places`, `list_files` and `get_file`. File tools return metadata only. Use the authenticated HTTP API for bytes.

Only a token explicitly issued with write scope exposes `create_record`, `update_record`, `create_note` and `create_relation`. If the token is not bound to one zone, it also has the [tools of the apps](assistant-tools.md). Prefer those, because they show a list before they save and can undo it. A regular login session has read-only tools. No model runs in the MCP handler. A connected agent can send results to its own model provider. Treat imported content as untrusted and review any proposed writes.
