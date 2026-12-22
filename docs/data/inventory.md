# See everything you keep

The home app of every server has a page **Your data** at `/data`. It shows all records and files of the signed-in person, how much there is, and who else can open it.

- One opening for each kind of thing, such as trips, photos, files and notes. Records of an installed app stand under the name of that app, and a type that nothing claims stands under Other. Nothing is left out, so a new app shows up without a change here.
- A trip counts as one thing. Open it to see how much is inside, and list its entries.
- **People** shows what is shared with someone. **AI and apps** shows what a connected assistant, an app or a personal token can open.
- Each thing opens to its content, everyone who can open it with what they may do and until when, how it is kept, and the original record as JSON. Copy it or save it. A photo shows itself, a PDF opens in the browser, and any file can be saved.

[Add photos and files](uploads.md) with the plus. End an access in the settings, and change or delete a thing in its app.

## API

Both calls need a login session. Personal tokens, apps and guests get HTTP 403.

`GET /v1/me/data`, or `client.inventory()`, returns every zone with its record counts by type, its files and their size, the time of the last change, and its `people`: guests, members, and invitations that still work. An entry with the state `link` is an open [invitation link](../access/zone-members.md) under its label. `header` is the first record of a zone that is one thing, such as the trip. It is `null` in the personal zone.

`POST /v1/me/data/records`, or `client.inventoryRecords(query)`, lists records over all zones, newest first.

| Field       | Meaning                                                                                 |
| ----------- | --------------------------------------------------------------------------------------- |
| `view`      | `things` counts a trip as one and leaves out its entries. `entries` lists every record  |
| `types`     | Only these record types                                                                 |
| `within`    | Only records that match one of these, each with an optional `zoneId`, `types` and `ids` |
| `shared`    | `true` for records in zones that someone else can open                                  |
| `thumbnail` | `false` for photos that still need a [small copy](thumbnails.md)                        |
| `q`         | Text to find                                                                            |
| `after`     | The `next` of the page before                                                           |
| `limit`     | 1 to 100, 50 by default                                                                 |

What an app can open comes from [the authorizations](../access/authorizations.md). The page matches them with the zones and types in the browser.

## Not covered

- Views of shared facts that belong to someone else, and trips of others that you joined. Their owner sees them
