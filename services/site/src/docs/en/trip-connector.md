---
name: Trip connector
title: From the chat | *into your trip*
lead: Your assistant needs *no access to your server* to hand trips, bookings and receipts to Trip. It gives you *one link*. You look at what is in it, and save it.
thing: suitcase
about: Links from Claude, ChatGPT or Gemini, without access to your server
---

## How it works {#how}

![You plan a trip in the chat, the connector makes a link, and you save it in Trip](draw:connector)

Ask your assistant to add something to Trip, and it answers with a link. Open it and look at what is in it. Nothing is saved before you agree.

- **With [Trip from the App Store](https://apps.apple.com/app/id6849414581)**, the link opens the app on your iPhone. To save what is in it, the app has to be connected to your server.
- **With Trip in a browser**, open the link there, enter the address of your server and choose **Open on my server**. You can also press [the plus](docs:trip#say) and paste the link into the first field.
- **Without either**, [this website](page:i) shows what is in the link. Everything in it stays on your device.

If you have a server, better [connect your assistant to it](docs:ai). Then it can also read your trips and change them. The connector can’t reach your server.

## Add it to Claude {#claude}

1. On claude.ai or in the desktop app, open Customize, then Connectors.
2. Choose Add custom connector.
3. Enter the name Tupa and the address `https://mcp.tupa.one/mcp`. Leave sign-in off.
4. In a chat, turn it on in the + menu under Connectors.

After that it also works in the Claude mobile apps.

## Add it to ChatGPT {#chatgpt}

1. On chatgpt.com, open Plugins, then choose + and Add custom MCP server.
2. Enter the address `https://mcp.tupa.one/mcp` and choose No authentication.
3. Accept the notice about custom servers, choose Create as a plugin, and install it.
4. In a new chat, say what you need and name Tupa, such as “Use Tupa to …”. You can also type @ and choose Tupa from the list.

ChatGPT offers this on the web, and not in every plan.

## Add it to Gemini {#gemini}

1. On gemini.google.com, open Settings, then Connected Apps, and choose Add a custom app.
2. Enter the address `https://mcp.tupa.one/mcp`, choose Next and follow the prompts. It needs no sign-in.
3. In a chat, type @ and choose Tupa.

For now, Google offers custom apps to personal accounts in the US, in English, for people 18 and over with chat history turned on. In Gemini Enterprise, an administrator can add the same address.

## Things to ask {#prompts}

> Plan four days in San Diego in February with the kids. We want whale watching and maybe the zoo. Add it to Tupa.

> Here’s the confirmation for our hotel in Kyoto. Add it to my Japan trip in Tupa.

> Add this receipt to my San Diego trip. I paid, and we split it with Riley.

> We have a week in Portugal in May but no plan yet. Put Lisbon and Sintra in as ideas.

## Its three tools {#tools}

| Tool           | What it does                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `import_trip`  | A new trip. It may be half planned, with ideas that have no day, plans marked maybe, or no dates at all.     |
| `add_to_trip`  | Bookings, plans or ideas for a trip you already have. Trip updates what it knows instead of adding it twice. |
| `add_expenses` | Expenses, for example from photos of receipts, with who paid and how it is split if you say so.              |

Each one only makes a link, so asking again does no harm. Any assistant that supports remote MCP servers over Streamable HTTP can use them.

## What it doesn’t do {#limits-of-use}

- It can’t see your trips. You choose the trip in the app before you save.
- It doesn’t save, change or delete anything. Only you can.
- It doesn’t book, buy or pay for anything, or check prices.
- It doesn’t read receipts or mail. Your assistant does, and can make mistakes, so look at the preview.

## Limits {#limits}

- A trip has up to 90 days, 600 plans and 200 ideas.
- One link adds up to 100 plans or 200 expenses.
- Times are local to the place, with time zones such as Asia/Tokyo.
- Some apps cut off links over about 6 KB. The connector says when a link is that long. Open it whole, or ask for smaller parts.
- A request can be up to 256 KB, and a link up to 200,000 characters.

## Privacy {#privacy}

The connector has no accounts, stores nothing and logs nothing that you send. The [privacy policy](page:privacy#connector) has the details, and [support](page:support) helps if something doesn’t work.
