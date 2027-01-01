# See how the server is doing

The home page tells the administrator how the server is doing. While all is well this is one quiet line at the end of the page, with the room that is left. When something needs attention, it stands above the greeting instead. A tap opens `/server`, a page of its own. Nobody else sees any of it. In the Tupa app for iPhone a notice stands under the headline when something needs attention, and the window **Server** in the settings opens the same page.

| It says                      | When                                                                                    | What helps                                             |
| ---------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Some files can’t be opened   | A small file failed the integrity check or could not be read within five seconds        | Connect the disk or storage service, then restart Tupa |
| The disk is almost full      | Less than 4 GB is free, or less than a tenth of a disk under 40 GB                      | Make room, or move to a larger disk                    |
| Your space is almost used up | Less than 2 GB, or a tenth of what the account may keep, is left                        | Erase files, also from the bin                         |
| The database is almost full  | The records reached 90% of what the free plan of the host covers, and are not beyond it | Change to a paid plan                                  |

The room that is left is what the administrator's account [may still keep](../build/extensions.md#installation-policy). On a machine of your own that is the free space of the disk less 2 GB, and on Cloudflare 9 GB for everyone together. Accounts of other people have a smaller fixed quota.

The page leads with the room that is left and with what storage costs, where Tupa can know it. Each grain of light in the arch is an equal share of the space, and those in the heap are the administrator's own. The slider shows how the heap would grow with more photos, counted at 3 MB each. It changes nothing.

The services section shows which providers are configured. **Set up** gives instructions for the person or agent operating the server. A configured key may have expired.

## Check storage and recovery

The routine check reads one small file and checks its length and digest. On the Server page, administrators can also start a separate check. It queries the database, writes 32 random bytes under a temporary storage key, reads and verifies them, and attempts to delete the object even on failure. It checks lengths and digests for up to eight of the newest files of at most 1 MiB each. A timeout or unreadable file counts as a failure. Zero files sampled means no file was verified. A successful sample cannot establish that all files are intact. Repeat after checking the disk, credentials or network. Use the [backup verifier](recovery.md) for the full installation. For missing or damaged objects in local storage, an operator can [build a repaired copy](recovery.md#recover-missing-files-without-rolling-back-records) using a verified archive without rolling back newer records.

The report includes the latest observed outcome of supported service requests in this server process during the last hour. Idle providers, unobserved integrations and fresh processes have an unknown outcome. The check makes no calls to AI or other third-party information providers. The copied report contains timestamps, states, counts and service identifiers. It omits request content, record names, account details, keys, paths and raw errors.

Page reads count once the response stream finishes. An unreachable page or a broken stream records a failed read. A cancellation, a missing page or a policy rejection leaves the previous observation alone. A failed read can reflect the destination site. Server model status comes from requests to understand text with the installation's model. Calls using a person's own provider, requests cancelled by the caller and attempts without consent do not change that status.

Photo and place searches, current and daily weather, exchange rates, flight searches and landmark lookups record the result of a provider call. A cache hit does not refresh that result. The assistants connection reports configuration only. An unknown result can also mean that another server process handled the request.

### Check one model on request

An administrator can select a chat profile from `compatibleModels(await client.models(), 'chat')` and call `prepareModelCheck(client, selected)` from `@tupa/sdk/models`. The preview validates the selection without calling a provider. Show the runtime model, destination and exact endpoint from `check.plan` privately. Explain that the provider can charge for a request. A check sends only “Reply with OK.” with an output budget of eight tokens.

After a separate confirmation, call `check.run({ confirmed: true }, signal)` for an in-process or loopback model. For a remote model include `approvedEndpoint` with the exact address the administrator reviewed. A changed plan requires another review. The check runs at most once with no automatic retry or fallback. Cancelling after dispatch may still incur a charge.

The SDK returns only `ok` for a valid nonempty chat response, `failed` or `cancelled`. This measures reachability for that task. It does not assess accuracy or update the passive service observations. Keep the plan, endpoint and any preview errors out of copied reports. The check does not use a person's assistant settings.

### Recovery and capacity

The backup and recovery drill each show the start time of the last successful run when known. A failed attempt preserves the previous success. A verified backup becomes stale after 36 hours, a drill after eight days and a running job after six hours. An absent receipt or unsupported host shows unknown. Invalid receipts show unreadable. [Connect the operator jobs](recovery.md#show-backup-and-drill-results-in-home) to publish these results. A personal export cannot restore the installation.

Disk space, database size and storage capacity are optional measurements. Each has a five-second timeout. A missing or invalid measurement leaves that figure unknown. If the capacity check fails, the administrator keeps the configured quota until a later check succeeds.

When an app or the server broke, the line at the end of the home page says so, and the page lists [what went wrong](problems.md).

## Name the place

A Node.js server says that it runs on a machine of your own. Set `TUPA_PLACE` to a short lowercase name, such as `aws`, to show another place. Cloudflare is recognized.

On Cloudflare the page names what the free plan covers: 500 MB for one [D1 database](https://developers.cloudflare.com/d1/platform/limits/) and 10 GB for the [R2 files](https://developers.cloudflare.com/r2/pricing/) of the whole account, checked in December 2026. Other projects in the account share the 10 GB, and Tupa cannot see them.

## For apps

`client.serverStatus()` reads `GET /v1/me/server`. It needs the administrator's own sign-in. Everyone else gets `403`. The answer holds sizes, counts, names of services and a list of `issues`, and never a name of a file or person, an address, a path or a key.

Two separate administrator endpoints keep the original response compatible. `client.recoveryStatus()` reads `GET /v1/me/server/recovery`. A user action calls `client.checkServer()` via `POST /v1/me/server/check` with an empty JSON object. Neither endpoint can start a backup or a restore.

## Manage backup targets

Use an administrator session with `client.backups()` (`GET /v1/me/server/backups`). The [operator plan](recovery.md#back-up-to-local-storage-and-cloudflare-r2) defines all destinations. Keep paths, bucket names, keys, repository and snapshot IDs, raw logs and restores outside Home.

- `unsupported`, `unconfigured` and `unreadable` distinguish a missing adapter, a missing plan and an invalid or inaccessible report. `readOnly` supports inspection. Only `managed` accepts changes. On Node set `TUPA_RECOVERY_STATUS` for inspection. Opt in to control with `TUPA_BACKUP_CONTROL=1` and write access to the private status directory. Only opt in if the administrator may schedule service pauses and provider traffic.
- Show `lastPoll`, each target's ID, kind, policy, next backup and drill, queued action, verified archive bytes and file count. Times are Unix milliseconds. Each backup, drill and check has a state, start, last success and problem category. Preserve the previous success when an attempt fails. A stopped timer can leave an action queued indefinitely. A successful check proves that the repository identity was readable.
- Backup results expire after 1.5 times the interval, drills after their interval plus one day, checks after a day and running attempts after six hours. The older recovery endpoint summarizes enabled targets using the oldest common success and surfaces any failed copy. Without a plan the original receipt rules still apply.
- `client.manageBackups(command)` sends `POST /v1/me/server/backups` and returns the updated report. Send the current revision. On HTTP 409 reload before asking for another change. A job response acknowledges the queue. Poll for completion. Use `check`, `backup` or `drill` with an optional target ID. Omission selects all enabled targets atomically. A drill requires a verified snapshot on each selected target. A configuration change requires one ID and the complete policy. A busy target rejects a conflicting edit.

For example, adjust the remote upload rate, then queue both copies on the next poll.

```ts
const plan = await client.backups();
const away = plan.targets.find((t) => t.id === 'offsite');
if (plan.mode === 'managed' && away) {
  const updated = await client.manageBackups({
    action: 'configure',
    id: away.id,
    revision: plan.revision,
    policy: { ...away.policy, uploadKiB: 2048 },
  });
  await client.manageBackups({ action: 'backup', revision: updated.revision });
}
```

For Workers, optionally bind a separate private R2 bucket as `TUPA_BACKUP_REPORT`. Only the external operator should publish reports. After each poll, including failures, publish the redacted report using the configured Wrangler account and your report bucket. Keep this separate from backup repositories and live files.

```sh
umask 077
report=$(mktemp)
trap 'rm -f "$report"' EXIT
node scripts/tupa.mjs backups status > "$report" &&
  pnpm exec wrangler r2 object put my-report-bucket/tupa-backups-v1.json --file "$report" --remote
```

The Worker reads only this object (up to 1 MiB), validates the fields and ages the results at read time. It cannot accept management commands. Monitor publication failures separately.
