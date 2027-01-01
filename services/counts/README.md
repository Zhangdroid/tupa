# counts.tupa.one

Tells the owner of tupa.one and demo.tupa.one how many people come in a day and which buttons they press, without knowing who they are. No server of anyone else has any of this.

| What is kept | For example                                         |
| ------------ | --------------------------------------------------- |
| The site     | `tupa.one` or `demo.tupa.one`                       |
| A name       | `demo`, `copy:cloudflare`, `save:tupa.place`        |
| The page     | `/install`, or `/trip` without the ID of a trip     |
| The language | `en`                                                |
| The source   | `newsletter`, `google.com` or `direct`              |
| The hour     | not the minute                                      |
| How often    | a sum, so the presses of two people can't be parted |

Never kept: IP addresses, the browser, what someone typed. No cookies are set.

To count a visitor once a day, the IP address and the name of the browser are mixed with a random number of that day, and only the result is kept. An alarm deletes the number and all results when the day ends, so nobody can be known again on another day. The day begins at 8:00 UTC. Two people behind one network with the same browser count as one, and someone who changes the network counts twice.

Programs that name themselves in the browser name, browsers that a program drives, such as those of our own checks, and browsers of the owner are left out. A program that hides and runs the page can't be told apart.

Cloudflare holds the IP address for a minute to stop someone who sends too much. A browser that asks not to be tracked (Do Not Track or Global Privacy Control) sends nothing.

## Why it works this way

- **The owner wants to** see whether people who come from a post try the demo and copy the letter to their AI.
- **Ways:** (A) Google Analytics. Ready to use, but it recognizes people, needs a banner to ask for consent, and speaks against what Tupa stands for. (B) Only the visits that Cloudflare counts. They say nothing about buttons. (C) Sums of our own for visitors and buttons, with visits from Cloudflare beside them.
- **Chosen:** C. The path of one person through the pages can't be seen, and that is the point.

## How it works

- [client.ts](src/client.ts) runs in the page. Links are named after where they lead. Other buttons call `count` with a name. It remembers what was pressed, each name once for each page, and sends all of it when someone leaves the site. Until then it goes from page to page in the memory of the tab. A visit itself sends once in each tab, when the page is first seen. More is not sent: each request counts, and all sites of the account share what a day allows.
- If the Worker does not answer or the day is used up, the page never notices.
- It only runs on the two addresses in `SITES`, so a copy of the demo elsewhere stays silent.
- In the demo, the server in the browser of the visitor names what was used, see [features.ts](../demo/src/features.ts). A new app is counted by itself.
- [worker.ts](src/worker.ts) accepts only what such a page can send. One address may send 30 times a minute, and a day has a limit of its own.
- [store.ts](src/store.ts) adds up, in the database of a Durable Object. That is apart from the databases of the servers in the account.
- [own-servers.test.ts](src/own-servers.test.ts) fails when an app, a package or the server gets any of this, or lets Cloudflare add its script. Cloudflare adds that to every page of a domain, so our server answers with `no-transform`.

The page for import links sends nothing and runs no script from elsewhere, because its address holds a trip.

## Where people come from

Many apps don't say where a link was opened. Add `utm_source` to a link that you post, with any name: `https://tupa.one/?utm_source=newsletter`. Without it, the site that the browser names counts, such as `google.com`. The page takes everything that begins with `utm_` out of the address, so it isn't passed on with a copied link, and hands the source to the other site as `from`. Links from before `utm_source` say `from` too and keep counting. The tab forgets it when it is closed.

No site is written into the code. The page shows the names as the links say them, so a new place needs no change, and a link with another spelling is another source.

## The page

https://counts.tupa.one shows the sums to the owner. A private link opens it once in a browser, which then keeps a cookie for that address only. The presses of such a browser are not counted. The repository holds only the hash of the key, in [owner.ts](src/owner.ts), which also says how to make another link.

A page of our own is needed because the dashboards of Cloudflare can't show how many different people came in a day without programs, or from which site the presses came. To leave out another browser of the owner, open the private link there once.

## Release

It [goes out by itself](../../docs/operate/release.md). `pnpm --filter @tupa/counts build && node scripts/deploy/counts.mjs start` runs it on this computer.

When something new is counted, change [the privacy page](../site/src/pages/privacy.tsx) in the same release if the table above no longer covers it.
