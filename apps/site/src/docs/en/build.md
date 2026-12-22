---
name: Make your own app
short: Make an app
title: Your app, | on *the same foundation*
lead: Sign-in, sync, offline, settings and design *are done*. You bring *the idea*.
thing: computer
about: One command makes an app that already works
---

## Start with one command {#start}

![The new app with its first list, before anything is changed](beside:new-app)

In the folder of Tupa, after [installing it](docs:install#computer):

```sh
pnpm new-app reading --name Reading
pnpm install
pnpm --filter @tupa/reading dev
```

You get a small app that works at once, for the web and for iPhone. Change its subject, its words and its screens.

## Or let your AI build it {#ai}

The repository is written so that a coding agent can work in it. Open it in the folder of Tupa and say what you want:

> Make a new Tupa app for the books I read, with a list, a rating and notes. Follow docs/build/new-app.md, and show me the screens before you go on.

## What you don’t have to build {#included}

- **Accounts.** One sign-in for all apps, with passkeys and QR codes.
- **Records.** They work offline, sync between devices and are searched.
- **Sharing.** One link brings people in.
- **AI.** The assistant can read the records of a new app, if you name the fields.
- **Settings.** Language, colors, currency and the rest are shared.
- **Design.** Controls, icons, motion and pictures that fit the family.

## Your own kinds of records {#records}

An app describes its records in a small file. The server needs no change and no code of yours. Take a kind that exists, such as a note or a place, if it fits, so that other apps can use it too.

## Put it on your server {#install}

Apps in the folder `apps` are part of your Tupa. The next time you start or [update](docs:backup#update) the server, the app is on its start page.

## Go on {#more}

- [Make a new app](repo:docs/build/new-app.md), all ten steps
- [Give an app its own record types](repo:docs/build/app-data.md)
- [How Tupa looks, moves and speaks](repo:design/language.md)
- [For developers](docs:developers), the parts below the apps
