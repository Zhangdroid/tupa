---
name: Claude and ChatGPT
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

On a computer or NAS put them into the file `.env` and restart Tupa. If you installed on Cloudflare with [our steps](docs:install#cloudflare), it is on already.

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

![Your own server asks what Claude may do. Each kind of data has a box for reading, and Trip also has one for editing](beside:connect)

Every kind of data has its own line. At first no box is checked, and what is checked is allowed.

- **Read** and **Edit** are separate. For now an assistant can edit only Trip.
- **Everything** at the top checks or clears a whole column at once.
- **For how long:** 30 days, 90 days, a year or no end.

Look at the address that gets the access. The name comes from the assistant, and nobody has checked it.

## Ask it {#prompts}

Start a new chat and say Tupa by name. This works in Claude and in ChatGPT:

> Put the San Diego trip we just discussed into Tupa.

> Where are we staying in Kyoto, and when can we check in?

> We had dinner for ¥12,000 and I paid for all four of us. Add it to the Japan trip.

In ChatGPT you can also type @ and choose Tupa from the list that opens. Typing the name after @ without choosing it does nothing, and the choice counts for that one message. When Tupa is not in the list, or nothing happens, ask in words: “Use Tupa to …”.

The assistant is told to show you a list and ask before it saves. Your server can’t check whether it asked. Everything that it saved in one go can be undone in one go: just ask it to.

## Change it or end it {#end}

![The connected assistants in the settings. Change and Hold to end are marked](beside:connected)

In the settings, open **Connected assistants**. **Change** gives it more or takes something back, without connecting again. Hold **Hold to end** and it stops at once. What the assistant has read before stays in its chats, so delete those there.

## Other assistants {#others}

Claude Code and other programs that speak MCP can use the same address. The [guide for MCP](repo:docs/memory/cloud-mcp.md) has the tools and the ways to sign in.
