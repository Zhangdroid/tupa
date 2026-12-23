---
name: Connect Claude or ChatGPT
short: Claude and ChatGPT
title: Your AI, | with *the keys you give it*
lead: Let *Claude or ChatGPT* read what you choose, and write into *Trip* after you agree.
thing: padlock
about: Let your assistant read, and write into Trip
---

## What you need {#need}

![Claude or ChatGPT knocks, you decide, and it gets only that part of your data](draw:ask)

- A server with a [public HTTPS address](docs:install#outside). Claude and ChatGPT connect from their own servers, so they can’t reach one that is only at home.
- The page where you approve them. Turn it on once with these two settings, with the address of your server:

```sh
TUPA_ORIGIN=https://tupa.example.com
TUPA_CONNECT_PAGE=https://tupa.example.com/connect
```

On a computer or NAS they go into the file `.env`, and count after a restart. If you installed on Cloudflare with [our steps](docs:install#cloudflare), it is on already.

## Connect Claude {#claude}

![The address of the server in a sheet, with a button that copies it](beside:home-address)

1. On claude.ai or in the desktop app, open Customize, then Connectors.
2. Choose Add custom connector.
3. Enter the name Tupa and the address of your server with `/mcp` at the end, such as `https://tupa.example.com/mcp`. **Show address** on the start page of your server copies it.
4. Choose Connect. Your own server opens and asks what Claude may do.

## Connect ChatGPT {#chatgpt}

1. On chatgpt.com, open Plugins, then choose + and Add custom MCP server.
2. Enter the same address, with `/mcp` at the end.
3. Continue to your own server and choose what ChatGPT may do.

ChatGPT offers this on the web, and not in every plan.

## Choose what it may do {#choose}

![Your own server asks what Claude may do. The windows it may look into are lit, and Trip is marked](beside:connect)

Every kind of data is a window. At first all of them are dark, and a lit one is open to the assistant.

- **In Trip** it may do nothing, read, or edit.
- **Outside Trip** it can only read: everything, or some kinds such as calendar, notes or people. Press a window to open or close it.
- **For how long:** 30 days, 90 days, a year or no end.

Look at the address that gets the access. The name comes from the assistant, and nobody has checked it.

## Things to ask {#prompts}

> Put the San Diego trip we just discussed into Tupa.

> Where are we staying in Kyoto, and when can we check in?

> We had dinner for ¥12,000 and I paid for all four of us. Add it to the Japan trip.

The assistant is told to show you a list and ask before it saves. Your server can’t check whether it asked. Everything that it saved in one go can be undone in one go: just ask it to.

## End it {#end}

![The connected assistants in the settings. Hold to end is marked](beside:connected)

In the settings, open **Connected assistants** and hold **Hold to end**. It stops at once. What the assistant has read before stays in its chats, so delete those there.

## Other assistants {#others}

Claude Code and other programs that speak MCP can use the same address. The [guide for MCP](repo:docs/memory/cloud-mcp.md) has the tools and the ways to sign in.
