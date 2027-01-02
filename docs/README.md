# Tupa guides

These guides are for people who run or change Tupa. To learn how to use it, read the [docs on tupa.one](https://tupa.one/docs).

New here? Read [Run Tupa](operate/setup.md), then [Data and sync](data/protocol.md).

- [Work by priority](build/priorities.md)
- [Shared Rust core and duplication inventory](build/rust-core.md)
- [Remaining P0 engineering work](build/p0-handoff.md)
- [UI discussion handoff](build/ui-handoff.md)

## Run and maintain: [operate](operate)

- [Run Tupa](operate/setup.md) on a computer, NAS or Cloudflare
- [Run Tupa on AWS](operate/aws.md) for a fixed monthly price
- [Let an AI agent set it up](operate/agent-setup.md)
- [Choose hosts, storage and models independently](operate/portability.md)
- [Keep files at another service](operate/file-stores.md), such as Backblaze B2
- [Show a public demo](operate/demo.md)
- [Release the websites](operate/release.md), which a push to `main` does by itself
- [Release an iPhone app](operate/release-iphone.md) with a tag
- [Release an Android app](operate/release-android.md) as a download
- [Reach a home NAS remotely](operate/cloud-nas.md)
- [Keep selected records in another place](operate/record-copies.md), including Google Drive and iCloud Drive
- [Back up, restore and upgrade](operate/recovery.md)
- [Rehearse an upgrade and monitor a host](operate/upgrade-rehearsal.md)
- [See how the server is doing](operate/server-status.md) on the home page
- [Find out what went wrong](operate/problems.md) in an app or the server, and what the App Store and Google Play tell
- [Diagnose a problem](operate/agent-diagnostics.md)
- [Inspect local storage](operate/storage-report.md)
- [Export a space or move it to another host](operate/cloud-archive.md)
- [Check an archive before restoring it](operate/zone-integrity.md)

## Records, files and imports: [data](data)

- [Data and sync protocol](data/protocol.md)
- [See everything you keep](data/inventory.md)
- [Add photos and files](data/uploads.md)
- [People, places and links between records](data/entities.md)
- [Collections](data/collections.md)
- [History and timelines](data/history.md)
- [Reminders](data/reminders.md)
- [Links between purchases, bookings and evidence](data/business-links.md)
- [Private files](data/cloud-assets.md) and [thumbnails](data/thumbnails.md)
- [Import mail, contacts, notes and tables](data/connectors.md)
- [Import calendars](data/connector-calendar.md)
- [Background jobs](data/jobs.md)

## Offline clients: [sync](sync)

- [Edit records offline](sync/offline.md)
- [Upload files offline](sync/offline-assets.md)
- [Sync in the background](sync/background-sync.md)
- [Watch for changes](sync/sync-watch.md)
- [Lock a device after access is lost](sync/replica-revocation.md)

## Accounts, sharing and permissions: [access](access)

- [Accounts and sign-in](access/cloud-auth.md)
- [Sign in once for every app](access/shared-sign-in.md)
- [Invite people into a zone](access/zone-members.md), such as a trip, and see who is on the server
- [Share a space](access/cloud-sharing.md) with someone on another server
- [Give an app access to selected data](access/app-grants.md)
- [Review and revoke app access](access/authorizations.md)
- [Access history](access/access-audit.md)
- [Privacy review](access/privacy-review.md)
- [Personal views of shared facts](access/personal-views.md)
- [Register a personal view](access/projection-registration.md)
- [Move private notes attached to a view](access/annotation-migration.md)

## Search and AI: [memory](memory)

- [Search](memory/search.md) and [search by region](memory/regions.md)
- [Give an assistant the right context](memory/context.md)
- [The assistant inside the apps](memory/assistant.md)
- [Connect a model](memory/cloud-ai.md)
- [Connect an AI agent through MCP](memory/cloud-mcp.md)
- [Let ChatGPT or Claude sign in](memory/connect-ai.md)
- [Let an assistant write in an app](memory/assistant-tools.md), such as a trip
- [Review what the memory claims](memory/memory-review.md)
- [Approve or reject AI edits](memory/proposals.md) and [new drafts](memory/reviewed-drafts.md)
- [Local automation rules](memory/local-automation.md)

## Build on Tupa: [build](build)

- [Find your way around this repository](build/repository.md), test and release it
- [Make a new app](build/new-app.md) for the web and iPhone
- [Say why before you build](build/reasons.md) a feature, and let someone doubt it
- [Put an app in the App Store](build/app-store.md), with one look for the pictures of every app
- [Work on the Android apps](build/android.md)
- [Choose a backend integration and test it](build/app-readiness.md)
- [Start an app](build/app-kit.md)
- [Give an app its own record types](build/app-data.md)
- [Declare what an app needs](build/app-manifests.md)
- [Example: a Trip client](build/trip.md)
- [Design a screen](../packages/shared/design/language.md): how Tupa looks, moves and speaks
- [Write an extension or adapter](build/extensions.md)

## Test compatibility: [testing](testing)

- [Conformance suites](../conformance/README.md)
- [Compare releases](testing/compatibility-matrix.md)
- [Simulate long syncs](testing/sync-simulation.md)
- [Generate synthetic data and measure performance](testing/synthetic-data.md)
- [Play a feature and film it](testing/flows.md)
- [What a flow plays](testing/covered.md)
- [Keep up with the screen](testing/speed.md): how fast every page has to be, and how to measure it
- [Let someone else find the faults](testing/critic.md) of an app or page before the owner sees it
- [The developer site](testing/dev-site.md), dev.tupa.one: the API to try, and the tests on film
- [Measure memory quality](testing/memory-quality.md)
