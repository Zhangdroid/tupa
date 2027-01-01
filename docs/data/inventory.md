# See everything you keep

The home app of every server has a page **Your data** at `/data`. It shows all records and files of the signed-in person, how much there is, and who else can open it.

- One line of buttons above the list with the kinds that people look for most, such as photos, trips and notes, and how many there are. **More** holds the others. A kind with nothing in it is left out. Records of an installed app stand under the name of that app, and a type that nothing claims stands under Other. Nothing is left out, so a new app shows up without a change here.
- Everything in a trip counts, so the numbers of the kinds add up to all. The list shows a trip as one line. Open it to see how much is inside, and list its entries.
- **Access**, beside the search, asks who else can open it. **Shared** shows what is shared with someone. **AI and apps** shows what a connected assistant, an app or a personal token can open.
- Each thing opens to its content, everyone who can open it with what they may do and until when, how it is kept, and the original record as JSON. Copy it or save it. A photo shows itself, a PDF opens in the browser, and any file can be saved.

[Add photos and files](uploads.md) with the plus. Change a thing in its app.

## Delete and bring back

A thing opens with a button that moves it to the bin. A trip goes with everything inside. Apps, people and assistants no longer find it, and the page says who that is before. What is inside a trip is deleted in its app, which knows what depends on it.

The bin is behind the button next to the search. It also holds what was deleted in an app, and nothing leaves it by itself. From there a thing comes back as it was, a trip with all that went with it. **Hold to erase** removes it for good, with its earlier versions, the edits that an assistant suggested for it, and its files where nothing else uses them.

Payments that are settled can't be deleted. In a deleted trip they stay behind unseen until the trip is erased.

A backup that was made before still holds what was erased, and so does a device that has not connected since.

## End an access

Every person, link, app and token that can open a thing has a button to hold. It ends at once:

- A guest or a link loses this one trip.
- A member loses it too, together with all open links of the trip, so that they can't come back through an old one.
- An app, an assistant or a personal token loses everything it could open, not only this thing.

## On iPhone

The Tupa app for iPhone is this page as an app of its own, in [apps/home/ios](../../apps/home/ios), with its logic in `apps/home/shared`. It needs iOS 26 and the address of your server, and shares its sign-in with the other Tupa apps.

- The kinds stand in the same line of buttons as on the web, below a wall that is its picture. The settings list your devices, the assistants with what each can open, and for the administrator the people and the [state of the server](../operate/server-status.md).
- It shows the same kinds, readers, bin and originals, and opens any file with the viewer of iOS, which can also share or save it.
- The plus opens on the latest photos and videos of the library, and has a button for the Files app. Photos come as they were taken, with their time and place. Each is copied first and waits on the phone until the server has it, also after the app was closed or lost its connection.
- What was shown last is still there without a connection. Deleting and ending an access need one.

To work on it, open `apps/home/ios/Tupa.xcodeproj` in Xcode. `swift test` in `apps/home/shared` checks the logic, on Linux too.

## API

These calls need a login session. Personal tokens, apps and guests get HTTP 403.

`GET /v1/me/data`, or `client.inventory()`, returns every zone with its record counts by type, its files and their size, without what is only in the bin, the time of the last change, and its `people`: guests, members, and invitations that still work. An entry with the state `link` is an open [invitation link](../access/zone-members.md) under its label. `header` is the first record of a zone that is one thing, such as the trip. It is `null` in the personal zone.

`POST /v1/me/data/records`, or `client.inventoryRecords(query)`, lists records over all zones, newest first. What is newest goes by the day of a thing: when a photo was taken, when money was spent, the first day of a trip. Without one, it is the day when it was added.

| Field        | Meaning                                                                                                                                                                                                                             |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `view`       | `things` counts a trip as one and leaves out its entries. `entries` lists every record                                                                                                                                              |
| `types`      | Only these record types                                                                                                                                                                                                             |
| `within`     | Only records that match one of these, each with an optional `zoneId`, `types` and `ids`                                                                                                                                             |
| `shared`     | `true` for records in zones that someone else can open                                                                                                                                                                              |
| `duplicates` | `records` for files referenced more than once, or `zones` for files stored in more than one owned zone                                                                                                                              |
| `thumbnail`  | `false` for photos that still need a [small copy](thumbnails.md)                                                                                                                                                                    |
| `q`          | Words to find. Each of them must be somewhere in the record                                                                                                                                                                         |
| `also`       | What `q` may mean besides, as `types`, `during` and `q`. A match counts as found too                                                                                                                                                |
| `similar`    | `true` looks for the word that was meant when nothing has a word of `q`. See below                                                                                                                                                  |
| `by`         | `time` is the default. `size` lists only what has a file, the largest first. `name` puts what has the words of `q` in its name before what only mentions them. `changed` puts what was changed last first, and `occurred` says when |
| `after`      | The `next` of the page before                                                                                                                                                                                                       |
| `limit`      | 1 to 100, 50 by default                                                                                                                                                                                                             |

To review identical file content, use `client.inventoryRecords({ view: 'entries', duplicates: 'zones', by: 'size' })`. Group the returned records by `payload.assetId`. The server matches the content hash, applies the view and filters before counting, and pages the matching records afterwards. A group can continue on another page. Copies outside the selected scope, in the bin or owned by someone else do not count.

Two references in the same zone share one stored file. The `records` option includes these references. The `zones` option requires at least two different zones. The byte count on each item is the size of its attachment. Adding those numbers overstates storage when several entries share a copy. History and the bin can retain a file after a record changes. The query does not delete anything or predict reclaimable space.

With `similar`, a query that finds nothing is asked again with its misspelled words put right: one letter too many, missing or wrong, or two that changed places. A word is put right only when no record of the query has it, and only by a word that one of them has in its first 300 characters, where names are. The answer then has `meant`, the words that were found. This leaves out words under four letters, numbers and scripts without letters, such as Chinese.

`people` names each with an `id` and with `via`, which tells what ends it: `client.revoke(id, zoneId)` for a `guest`, `client.removeMember(zoneId, id)` for a `member` and `client.revokeInvite(zoneId, id)` for a `link`.

`POST /v1/me/data/bin`, or `client.bin()`, lists deleted things, the last one first, with `after` and `limit` as above. `occurred` is when it was deleted. Within a millisecond, the last deletion accepted by the server comes first. If the record at the page boundary is permanently erased, the next page can repeat entries from that millisecond. A deleted trip is one thing, and leaves the two answers above. With its `zoneId` the call lists the trip and what was deleted with it, up to ten minutes before. `client.setDeleted(zoneId, records, false)` brings records back.

`POST /v1/me/data/erase` with `zoneId` and `id`, or `client.erase({ zoneId, id })`, erases one thing in the bin. The answer is `{ "done": false }` while a large trip needs another call, which the client makes by itself. A competing restore or change to the item, or any write to a whole zone being erased, aborts the current page with `409 erase_conflict`. Refresh the bin and review it again. Earlier committed pages stay erased. Anything that is not in the bin answers `404 not_in_bin`. What stays is an empty record that is deleted, so that every device learns that it is gone. No later edit changes it. For a trip an empty zone stays as well, without members, guests or links.

What an app can open comes from [the authorizations](../access/authorizations.md). The page matches them with the zones and types in the browser.

## Not covered

- Views of shared facts that belong to someone else, and trips of others that you joined. Their owner sees them
