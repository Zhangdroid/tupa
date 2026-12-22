# What a flow plays

Each feature of an app and the [flow](flows.md) that plays it. A feature without a flow is not finished. Change this list together with the feature.

Two more checks need no list. `pnpm check:buttons` presses every button of the demo once and fails when one does nothing. `pnpm check:flows` fails when an app uses the microphone, the clipboard, sharing, files, the location or notifications and no flow of that app does.

## Trip

| Feature                                                      | Flow                |
| ------------------------------------------------------------ | ------------------- |
| Start a trip with a place only                               | new-trip            |
| Add a plan, add an expense and split it                      | plan-and-split      |
| Add a plan or an expense in one line, by hand or both        | add-in-one-sheet    |
| Find a trip on a long home page                              | find-a-trip         |
| Say it instead, on a browser that has to get ready first     | say-it              |
| The microphone is refused                                    | say-refused         |
| The browser never gets ready to listen                       | say-stuck           |
| Rename a plan, copy a booking number                         | change-a-plan       |
| Close a form by mistake and get the changes back             | keep-an-edit        |
| Put an idea on a day, use the list, undo                     | ideas-and-list      |
| Pay back what is owed                                        | settle-up           |
| Take back a payment that was recorded by mistake             | take-back-a-payment |
| Give a trip a photo of your own                              | own-photo           |
| Invite someone, who joins with an account of their own       | invite              |
| Send a copy                                                  | send-a-copy         |
| Work without a connection and find it on another phone later | offline             |
| Change the language                                          | language            |
| Delete a plan or a trip                                      | none                |
| Move a plan to another day or back to the ideas              | none                |
| Change the dates or the people of a trip                     | none                |
| Settle in one currency, type a rate                          | none                |
| Open a link from an assistant or a copy                      | none                |
| Look but not edit, take someone out, leave a trip            | none                |
| Look up a flight, search a photo                             | none, needs keys    |
| Open the app without a connection                            | none, see below     |
| Feature                                                              | Flow                |
| -------------------------------------------------------------------- | ------------------- |
| Start a trip with a place only                                       | new-trip            |
| Add a plan, add an expense and split it                              | plan-and-split      |
| Add a plan or an expense in one line, by hand or both                | add-in-one-sheet    |
| Find a trip on a long home page                                      | find-a-trip         |
| Say it instead, on a browser that has to get ready first             | say-it              |
| The microphone is refused                                            | say-refused         |
| The browser never gets ready to listen                               | say-stuck           |
| Rename a plan, copy a booking number                                 | change-a-plan       |
| Put an idea on a day, use the list, undo                             | ideas-and-list      |
| Pay back what is owed                                                | settle-up           |
| Take back a payment that was recorded by mistake                     | take-back-a-payment |
| Give a trip a photo of your own                                      | own-photo           |
| Invite someone, who joins with an account of their own               | invite              |
| Send a copy                                                          | send-a-copy         |
| Open and use it without a connection, find it on another phone later | offline             |
| Change the language                                                  | language            |
| Delete a plan or a trip                                              | none                |
| Move a plan to another day or back to the ideas                      | none                |
| Change the dates or the people of a trip                             | none                |
| Settle in one currency, type a rate                                  | none                |
| Open a link from an assistant or a copy                              | none                |
| Look but not edit, take someone out, leave a trip                    | none                |
| Look up a flight, search a photo                                     | none, needs keys    |

## Home

| Feature                                              | Flow                  |
| ---------------------------------------------------- | --------------------- |
| Keep photos and papers, notice what is there already | keep-photos           |
| Delete, undo, bin, erase for good                    | delete-and-bring-back |
| See and copy the original record                     | see-what-is-kept      |
| Set up a new server                                  | none                  |
| Sign in with a passkey, a password or a code         | none                  |
| Show and remove the people on the server             | none                  |
| End the access of a person, a link or an app         | none                  |
| Connect an assistant and choose what it may do       | none                  |

## What no flow can show

- A real microphone, its question and the recognizer of Chrome. The stand-in in [abilities.mjs](../../scripts/verify/abilities.mjs) behaves as Chrome 159 did on a Mac. Touch the microphone once in a real Chrome after every change to it.
- Safari and Firefox. The flows play in Chromium.
- An iPhone. The flows without the tags `server` and `web` can play on its simulator, but that is not part of `pnpm verify`.
