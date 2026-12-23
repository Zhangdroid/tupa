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

Below stands who provides each service, such as weather or photos. For one that is missing, **Set up** gives a text for the AI agent that looks after the server. Tupa does not ask them whether they answer, so a wrong key still looks connected. It does not know of backups either: [check them](recovery.md) yourself.

The server checks the size and digest of one small file. This sample can reveal a storage problem, but a successful read cannot confirm the health of every file.

Disk space, database size and storage capacity are optional measurements. Each has a five-second timeout. A missing or invalid measurement leaves that figure unknown. If the capacity check fails, the administrator keeps the configured quota until a later check succeeds.

When an app or the server broke, the line at the end of the home page says so, and the page lists [what went wrong](problems.md).

## Name the place

A Node.js server says that it runs on a machine of your own. Set `TUPA_PLACE` to a short lowercase name, such as `aws`, to show another place. Cloudflare is recognized.

On Cloudflare the page names what the free plan covers: 500 MB for one [D1 database](https://developers.cloudflare.com/d1/platform/limits/) and 10 GB for the [R2 files](https://developers.cloudflare.com/r2/pricing/) of the whole account, checked in December 2026. Other projects in the account share the 10 GB, and Tupa cannot see them.

## For apps

`client.serverStatus()` reads `GET /v1/me/server`. It needs the administrator's own sign-in. Everyone else gets `403`. The answer holds sizes, counts, names of services and a list of `issues`, and never a name of a file or person, an address, a path or a key.
