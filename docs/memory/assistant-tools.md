# Let an assistant write in an app

An assistant can plan a trip with someone and then put it into Trip. It never writes on its own. It proposes a list of changes, the person accepts the list, and one action undoes all of it.

```
propose_trip  →  change set, proposed  →  the person agrees  →  applied  →  undone
```

Trip tools serve Claude and ChatGPT over [MCP](cloud-mcp.md) and assistants inside the apps.

For a new single-list app, the signed-in assistant also supports
[creation templates](../build/app-data.md#let-the-assistant-propose-a-new-record).
It uses `list_record_templates` to discover the eligible fields and
`propose_app_record` to make a reviewable draft. These tools are private
to the signed-in assistant. They give external connections no additional access.

## Batch edits in a personal app

The signed-in assistant can use `propose_app_edits` for one to ten existing
records in one app's personal list. The app opts in to each editable key by
including it in both `creates.fields` and `suggests`. For example, a garden
app can allow `title` and `pots` on creation and only `pots` on edits.
Use `list_record_templates` to see `editableFields`. No external MCP tool
receives this capability.

The review for a new record includes the app's initial values. For edits,
the previous value must still satisfy the current field rule so undo can
restore it. If a required value is missing, complete the
[app upgrade](../build/app-data.md#upgrade-a-declaration) first.

1. Read each record with `find_records` or `get_record` and keep the returned
   `id` and `revision` together. The revision is the operation ID.
2. Supply `appId`, `type` and an `edits` array with those two keys and
   `values` on each item. Omit untouched fields and use null to remove an
   optional field. Values must be scalars within the template's limits.
3. The owner reviews the old and new values together. Approval rechecks
   the template, list, sharing and every revision. A competing edit, a
   shared destination or a withdrawn field prevents the entire batch from
   being applied. Start a fresh proposal after a conflict.
4. Undo restores the original fields together, including absent values.
   Undo remains available after uninstall. A later edit to any target or an
   active guest share blocks the whole undo to protect the original values.

## Connect Claude or ChatGPT

[Connect the assistant](connect-ai.md) and choose **Edit** for Trip on the approval page. Then say, for example, “Put the San Diego trip we just discussed into Tupa.” The assistant shows the list, asks, and saves it.

An agent that can send a header, such as Claude Code, can use a personal token with write scope instead. A token bound to one space does not get these tools, because every trip has its own space.

## Tools

| Tool                   | What it does                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `list_trips`           | Trips with their IDs                                                                            |
| `get_trip`             | Plans, ideas, people and expenses of one trip                                                   |
| `propose_trip`         | A new trip with everything already discussed                                                    |
| `propose_trip_changes` | Add, change or remove plans and ideas, complete destinations, add people, set the name or dates |
| `propose_expenses`     | Expenses, split equally between the people named                                                |
| `complete_proposal`    | Adds positions, addresses, countries and time zones to a list that is not saved yet             |
| `apply_changes`        | MCP only. Saves a set that this connection proposed                                             |
| `undo_changes`         | MCP only. Undoes it                                                                             |
| `recent_changes`       | MCP only. Sets this connection proposed                                                         |

Trips in the Personal space are left out, because that space also holds records of other apps.

`get_trip` also says what a model gets wrong when it works it out itself: `now`, the time where the trip is, `next`, the first plan after it, and `spent`, the sum of the expenses in each currency. A plan keeps its length when only its start changes.

## Change what is not saved yet

Someone often wants something else before they save a proposal. The records in it do not exist yet, so nothing can change them. The assistant proposes all of it again and names the old set in `replaces`, which every `propose_` tool accepts. The old set is then dismissed, so there are never two versions to save. A set that was saved is refused with `change_set_applied`, and one that another connection proposed is not found.

## Ask for complete places

The weather, the map and local times need a position, a country and a time zone, and a model often leaves them out. The tools ask for them, and the answer to a proposal then checks what arrived. `incomplete` lists each place by its `ref`, with what is `missing` and what looks `wrong`:

```json
{
  "ref": "p3",
  "title": "Tacos",
  "day": "2027-01-05",
  "missing": ["address", "latitude", "longitude"]
}
```

The assistant fills the gaps with one call to `complete_proposal`, before it shows the list. It can do that only while the set is still proposed, and only for sets it made. It fills what is missing or was reported as wrong and leaves the rest alone, so nothing changes behind a list that the person has read. Nothing here blocks saving. A place that the model does not know stays open, because an invented address is worse than none. `get_trip` returns the same list for a saved trip, so “complete the places of my trip” works later too.

A position looks wrong when it lies outside its country, far from its time zone, or more than 400 km from every destination. Flights, trains and other transport may start anywhere. It also looks wrong when it is the position of the city itself, or when places with different addresses share it. The server checks this [offline](../../server/tools/positions.ts), so no place name leaves it.

## What is guaranteed

- A proposal changes no record. It ends after 24 hours.
- Everything in a set is saved in one transaction, or nothing is.
- Edits made after the proposal win. Saving and undoing answer `changed_since` instead of overwriting them.
- A connection can save and undo only what it proposed. The owner can decide about every set.
- Only the record types of that app can be written, with the same checks as in the app. A settled expense stays.

Over MCP the server cannot see the conversation, so it relies on the assistant to ask first. The ChatGPT and Claude apps also ask before they run a tool that writes, unless the person turned that off for the tool. An assistant that a hostile web page misleads could still save its own proposal. That is why a set can be undone, and why the approval page starts with nothing selected.

## Show the sets in an app

Only the owner's sign-in can use these routes.

```ts
const { items } = await client.changeSets();
await client.applyChangeSet(id); // or dismissChangeSet, undoChangeSet
```

A set has a `title`, a `status` and `items` with an `action`, a `title` and a `detail`. Render them as plain text. A model wrote them. A new trip makes a new space, so sync the whole store after applying. The routes are `GET /v1/change-sets`, `GET /v1/change-sets/{id}` and `POST /v1/change-sets/{id}/apply`, `/dismiss` and `/undo`.

## Add the tools of an app

1. Create `server/tools/<app>.ts` that exports an `AppToolSet`. [trip.ts](../../server/tools/trip.ts) is the example.
2. Name the header type of its spaces, and list the record types that its tools may write. Nothing else can be written.
3. Write a `readTool` that returns records in simple words with their IDs, and a `proposeTool` that returns a plan: a title, the items a person reads, and the writes. Storing, saving and undoing are shared. When useful facts can be missing, let `review` name them and add a `completeTool`.
4. Add the set to `appToolSets` in [index.ts](../../server/tools/index.ts).
5. Offer the app on the approval page, in `apps/home/src/routes/connect.tsx`.

Describe a tool for a model that knows nothing about Tupa: when to call it, what to leave out, and that it saves nothing. Use local days and times, names instead of IDs, and amounts as people write them. Refuse what the app could not show with a short error code.
