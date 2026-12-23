---
name: For developers
title: What is *inside*, | and how to *talk to it*
lead: One server with *an open HTTP API*, MCP for assistants, and parts that you can *replace*.
thing: server
about: The parts, the license and the way to dev.tupa.one
---

## The parts {#parts}

![Apps stand on the server. The server stands on a database, files and an AI model that you choose](draw:floors)

| Part         | What it does                                    | Can be                                       |
| ------------ | ----------------------------------------------- | -------------------------------------------- |
| Server       | Accounts, records, sync, files, search, sharing | Node.js, Docker or Cloudflare Workers        |
| Database     | Records and their history                       | SQLite or Cloudflare D1                      |
| File storage | Photos and other files, unchanged               | A disk, Cloudflare R2 or S3                  |
| AI           | Only if you turn it on                          | Anthropic, OpenAI, DeepSeek or a local model |
| Apps         | Files in the browser, or an iPhone app          | Any program that speaks the API              |

They are separate choices, so a server on your computer can keep its files in S3.

## The site for developers {#site}

[dev.tupa.one](https://dev.tupa.one) has the details, with examples that run in the page:

- [Start](https://dev.tupa.one/start), from nothing to your first record
- [HTTP API](https://dev.tupa.one/api), every request, most of them to try right there
- [Tools for AI](https://dev.tupa.one/tools), what an assistant can call over MCP
- [Record types](https://dev.tupa.one/types), the shape of what is kept
- [Guides](https://dev.tupa.one/guides), such as how to sync, work offline, replace a part or test a server of your own

## Work on Tupa itself {#contribute}

- [Find your way around the repository](repo:docs/build/repository.md)
- [Contribute a change](repo:CONTRIBUTING.md)
- [Report a weakness](repo:SECURITY.md) in private

## License {#license}

Tupa is under the [GNU AGPL 3.0](repo:LICENSE). If you change it and let others use it over a network, share your changes with them. An app made with `pnpm new-app` uses the shared parts of Tupa, so the same is true for it.

The SDK, the record types, the tests for other servers and the examples are under the MIT license. An app that uses only those, or only the API, can have any license.
