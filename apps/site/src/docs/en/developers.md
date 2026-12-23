---
name: For developers
title: What is *inside*, | and how to *talk to it*
lead: One server with *an open HTTP API*, MCP for assistants, and parts that you can *replace*.
thing: server
about: The API, MCP, the parts and all technical guides
---

## The parts {#parts}

This page is the short version. [dev.tupa.one](https://dev.tupa.one) is the site for developers.

![Apps stand on the server. The server stands on a database, files and an AI model that you choose](draw:floors)

| Part         | What it does                                    | Can be                                       |
| ------------ | ----------------------------------------------- | -------------------------------------------- |
| Server       | Accounts, records, sync, files, search, sharing | Node.js, Docker or Cloudflare Workers        |
| Database     | Records and their history                       | SQLite or Cloudflare D1                      |
| File storage | Photos and other files, unchanged               | A disk, Cloudflare R2 or S3                  |
| AI           | Only if you turn it on                          | Anthropic, OpenAI, DeepSeek or a local model |
| Apps         | Files in the browser, or an iPhone app          | Any program that speaks the API              |

They are separate choices, so a server on your computer can keep its files in S3.

## Records and zones {#records}

Everything you keep is a record with a type, such as `tupa.note`, and lives in a zone. A zone is the border for syncing and sharing: a trip is one, and your personal things are another. A record can point to files, which are named by their SHA-256 hash.

Every change is kept in order. A client asks for what is new since its last visit, and sends its own changes when it can.

## The HTTP API {#api}

[dev.tupa.one](https://dev.tupa.one/api) lists every request with an example. Most can be sent right there. Your own server describes them at `/openapi.json`. A program signs in with a personal token, which you make with `POST /v1/me/tokens`:

```sh
curl 'https://tupa.example.com/v1/records?type=tupa.note' \
  -H "Authorization: Bearer $TUPA_TOKEN"
```

`@tupa/sdk` in the repository is the client for TypeScript. It includes the offline copy.

- [Data and sync](repo:docs/data/protocol.md)
- [Accounts and tokens](repo:docs/access/cloud-auth.md)
- [Work offline](repo:docs/sync/offline.md)

## MCP {#mcp}

Assistants connect at `/mcp` over Streamable HTTP, and sign in with OAuth or a token. They can search and read what the owner allowed, and propose changes to apps that offer it.

- [Connect an agent](repo:docs/memory/cloud-mcp.md)
- [Let an assistant write in an app](repo:docs/memory/assistant-tools.md)

## Replace a part {#extend}

- [Write an adapter](repo:docs/build/extensions.md) for another store, model or source of photos
- [Mix hosts, storage and models](repo:docs/operate/portability.md)
- [Test your own server](repo:conformance/README.md) against ours, in any language

## Work on Tupa itself {#contribute}

- [Find your way around the repository](repo:docs/build/repository.md)
- [All technical guides](repo:docs/README.md)
- [Contribute a change](repo:CONTRIBUTING.md)
- [Report a weakness](repo:SECURITY.md) in private

## License {#license}

Tupa is under the [GNU AGPL 3.0](repo:LICENSE). If you change it and let others use it over a network, share your changes with them. An app made with `pnpm new-app` uses the shared parts of Tupa, so the same is true for it.

The SDK, the record types, the tests for other servers and the examples are under the MIT license. An app that uses only those, or only the API, can have any license.
