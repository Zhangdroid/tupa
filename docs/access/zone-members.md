# Invite people into a zone

One link brings someone into a zone, such as a trip, and gives them an account on the server if they have none. They keep working in it with their own sign-in, on every device. Any app that keeps one shared thing in its own zone can use this without changes to the server.

[Guest shares](cloud-sharing.md) are the other way to share. They suit people who stay on their own server, need no account here and confirm a code.

## What people can do

|                                                     | Owner | Can edit | Can view |
| --------------------------------------------------- | ----- | -------- | -------- |
| Read and search the zone, load its files            | Yes   | Yes      | Yes      |
| Add, change and delete records, add files           | Yes   | Yes      | No       |
| See who is there                                    | Yes   | Yes      | Yes      |
| Leave                                               | No    | Yes      | Yes      |
| Delete the header record, invite, set roles, remove | Yes   | No       | No       |

A member sees that one zone and nothing else of its owner. Its exports, AI, MCP, download links and history stay with the owner, and nobody becomes an administrator through a link. Personal access tokens and app credentials of a member do not open the zone. The Personal zone can never be shared.

A member gets the zone as it is. Earlier versions of a record stay with the owner, and so does the content of a record that was deleted before the member joined. For such a record the change feed only says that it is gone. An edit retried after rejoining returns the current record. A member who knows a file's hash can read the file while the membership is active. The server checks membership again before releasing a response and checks edit access when committing an upload.

The server saves the zone's change cursor when a member joins. A member can undo a deletion if the record was live at that cursor or became live later. An offline device's clock cannot move that boundary. For memberships predating migration 0036, the first known cursor is the one at upgrade. Only the owner can restore records that were already deleted there.

## Send a link

```ts
const { link } = await client.invite(zoneId, {
  label: 'Lisbon in May',
  app: 'trip',
  recordId: header.id,
});
```

`label` is what people read before they join, `app` the path of the app that opens the zone, and `recordId` the header record that stands for the whole. `role` is `edit` or `view`, `edit` by default. `days` is how long the link works, from 1 to 30 and 7 by default.

The link ends in `/join#` and a secret. The part after `#` never reaches a server log or the preview of a chat app. It is shown once, and the server keeps only a digest. Anyone who holds the link can use it, for up to 30 people, so send it to the people it is meant for. Everyone who ever joined counts, also after they left, so one link can't make more accounts than that. A zone has up to 20 links at a time. `client.invites(zoneId)` lists them with how many people each brought in, and `client.revokeInvite(zoneId, id)` ends one.

## Join

The page at `/join` reads the secret and calls these:

1. `client.previewJoin(secret)` tells the label, the app, the role and the name of the person who invites. It changes nothing, so a link preview never uses up a link.
2. Someone with an account signs in, and the page calls `client.join(secret)`. The answer holds `zoneId` and `app`, which is all the page needs to open the app. Calling it again gives the same answer.
3. Someone without one registers with `join: secret`, by password or passkey. The account and the membership are made together, even where registration is closed.

Only links of the server's administrator create accounts, because an account uses the server. For any other link `newAccounts` is `false`, and it works for people who already have an account. A new account gets 200 MiB for files of its own at most. Records and files in a joined zone count toward its owner.

A link that ended, was revoked or never existed answers `404 invalid_invite`.

## Show joined zones

`client.ownedRecords(type, { shared: true })` adds the joined zones to a person's own and names them in `zones`, with the role and the owner's name. Without the option the answer is as before, so an older app never shows a zone that it can't handle. Every zone in it can then be synced like an own one, with `X-Zone-Id`.

`client.members(zoneId)` lists the people with their names, pictures and roles, the owner first. It holds no email addresses. `client.memberPhoto(zoneId, userId)` loads a picture.

On the web, the record store of `@tupa/app-web/records` does all of this. A joined zone and its records appear by themselves, and `zones` in the snapshot names the ones of other people, with their role and owner. A viewer's edit fails at once with `view_only`. When access ends, the zone leaves `zones` and its records leave the screen. Unsent edits stay locked on the device, and return if the person is invited again.

## End access

`client.setRole(zoneId, userId, role)` changes what someone may do. `client.removeMember(zoneId, userId)` removes someone and ends every link of the zone, so that they can't come back through an old one. Send the others a new link. A member who removes themselves leaves, and the links stay.

From then on the zone answers `404 zone_not_found`, the same as one that never existed. An app takes the zone off the screen and keeps edits that were not sent. A copy that someone already has on a device can't be taken back.

Deleting an account ends its memberships. What the person added stays in the zone.

## See and remove the people on a server

The administrator finds everyone with an account under "People on this server" in the settings of every app. The list holds names, email addresses, when each account was made, which invitation it came through and how much space its files use. It never holds what someone keeps, or the names of zones that the administrator is not the owner of.

```ts
const { items } = await client.people();
await client.removePerson(items[1].id, password);
```

Both need the administrator's own sign-in. Tokens and app credentials get `403`, and so does everyone else. `through` is the zone whose link made the account. It is `null` for an account made in another way, and after the person left that zone.

Removing someone needs the administrator's password, or a sign-in from the last ten minutes for an account without one. It does the same as when people delete their own account:

- Everything in their own zones is erased, also for the people they share those zones with. `sharing` counts these zones, so that an app can say so first.
- Their sign-ins, tokens and memberships end.
- What they added to zones of other people stays there.
- All links of the administrator's zones end, also of zones they had left, and so do invitations to their address. Otherwise they could make a new account with an old one.

Nobody can bring an account back. They lose access with the first call, also when it can't finish. The answer is `409 deletion_blocked` while a file of theirs is still being uploaded, and `503 deletion_incomplete` when the storage failed. Then the person is listed with `leaving`, and the same call finishes the removal later. An administrator can't be removed here.
