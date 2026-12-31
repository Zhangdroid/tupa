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

The routine check reads one small file and checks its length and digest. On the Server page, administrators can also start a separate check. It queries the database, writes 32 random bytes under a temporary storage key, reads and verifies them, and attempts to delete the object even on failure. It checks lengths and digests for up to eight of the newest files of at most 1 MiB each. A timeout or unreadable file counts as a failure. Zero files sampled means no file was verified. A successful sample cannot establish that all files are intact. Repeat after checking the disk, credentials or network. Use the [backup verifier](recovery.md) for the full installation.

The report includes the latest observed outcome of supported service requests in this server process during the last hour. Idle providers, unobserved integrations and fresh processes have an unknown outcome. The check makes no calls to AI or other third-party information providers. The copied report contains timestamps, states, counts and service identifiers. It omits request content, record names, account details, keys, paths and raw errors.

The backup and recovery drill each show the start time of the last successful run when known. A failed attempt preserves the previous success. A verified backup becomes stale after 36 hours, a drill after eight days and a running job after six hours. An absent receipt or unsupported host shows unknown. Invalid receipts show unreadable. [Connect the operator jobs](recovery.md#show-backup-and-drill-results-in-home) to publish these results. A personal export cannot restore the installation.

Disk space, database size and storage capacity are optional measurements. Each has a five-second timeout. A missing or invalid measurement leaves that figure unknown. If the capacity check fails, the administrator keeps the configured quota until a later check succeeds.

When an app or the server broke, the line at the end of the home page says so, and the page lists [what went wrong](problems.md).

## Name the place

A Node.js server says that it runs on a machine of your own. Set `TUPA_PLACE` to a short lowercase name, such as `aws`, to show another place. Cloudflare is recognized.

On Cloudflare the page names what the free plan covers: 500 MB for one [D1 database](https://developers.cloudflare.com/d1/platform/limits/) and 10 GB for the [R2 files](https://developers.cloudflare.com/r2/pricing/) of the whole account, checked in December 2026. Other projects in the account share the 10 GB, and Tupa cannot see them.

## For apps

`client.serverStatus()` reads `GET /v1/me/server`. It needs the administrator's own sign-in. Everyone else gets `403`. The answer holds sizes, counts, names of services and a list of `issues`, and never a name of a file or person, an address, a path or a key.

Two separate administrator endpoints keep the original response compatible. `client.recoveryStatus()` reads `GET /v1/me/server/recovery`. A user action calls `client.checkServer()` via `POST /v1/me/server/check` with an empty JSON object. Neither endpoint can start a backup or a restore.
