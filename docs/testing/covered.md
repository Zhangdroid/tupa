# What a flow plays

Each feature of an app and the [flow](flows.md) that plays it. A feature without a flow is not finished. Change this list together with the feature.

More checks need no list. `pnpm check:demo` opens every page in the public demo and fails when one is missing there. `pnpm check:buttons` presses every button of the demo once and fails when one does nothing or makes something jump. `pnpm check:app` fails when an app still holds words, samples or the icon of the template. `pnpm check:flows` fails when an app uses the microphone, the clipboard, sharing, files, the location or notifications and no flow of that app does.

## Trip

| Feature                                                               | Flow                       |
| --------------------------------------------------------------------- | -------------------------- |
| Start a trip with a place only                                        | new-trip                   |
| Name every city of a trip in one line                                 | several-places             |
| Paste the message about a flight and a hotel                          | paste-a-booking            |
| Choose the local time of a trip by the name of a city                 | another-clock              |
| Add a plan, add an expense and split it                               | plan-and-split             |
| Give one of them another amount, the others share the rest            | split-unevenly             |
| Put a saved idea into free time, and see plans that overlap           | fill-free-time             |
| Add something during a trip, and it lands on today                    | add-for-today              |
| See when to leave for the next place, and how long the walk takes     | walk-there                 |
| Add a plan or an expense in one line, by hand or both                 | add-in-one-sheet           |
| Write a stay from day to day, or a to-do, and it finds its place      | say-it-your-way            |
| A model finds in a line what the rules miss                           | read-by-a-model            |
| Find something in a trip by its words, also by its booking number     | find-in-a-trip             |
| Find something in a trip in spite of a typing error                   | find-in-a-trip             |
| Open a web address in the notes of a plan                             | open-a-link-in-notes       |
| See on the map which idea is near the plans of a day                  | ideas-on-the-map           |
| Keep a ticket with a plan, and open it without a connection           | keep-a-ticket              |
| Take all plans of a trip into your own calendar                       | into-your-calendar         |
| Move a plan to another day without its form                           | another-day                |
| Find a trip on a long home page                                       | find-a-trip                |
| Say it instead, on a browser that has to get ready first              | say-it                     |
| Speak another language than the one of the app                        | say-in-chinese             |
| The microphone is refused                                             | say-refused                |
| The browser never gets ready to listen                                | say-stuck                  |
| Rename a plan, copy a booking, delete                                 | change-a-plan              |
| Close a form by mistake and get the changes back                      | keep-an-edit               |
| Start a plan at another time, it lasts as long as before, undo        | change-a-time              |
| Type a time the way people say it, 晚上七点半                         | type-a-time                |
| Name the number of a booking in the line                              | say-a-booking-number       |
| See the weather of each day, also of far and past days                | weather                    |
| See the trip on a map by day, also plans and trips without a position | map                        |
| Put an idea on a day, use the list, undo                              | ideas-and-list             |
| Write several things for the list in one line                         | pack-several-things        |
| Pay back what is owed                                                 | settle-up                  |
| Send who owes whom to friends without Tupa                            | send-who-owes              |
| See which expenses a debt comes from                                  | why-it-is-owed             |
| Take back a payment that was recorded by mistake                      | take-back-a-payment        |
| Give a trip a photo of your own                                       | own-photo                  |
| Choose what stays in view of that photo                               | move-the-photo             |
| Keep the receipt with an expense                                      | keep-a-receipt             |
| Give someone a photo, and cut out their face                          | photo-of-a-person          |
| Invite someone, who joins with an account of their own                | invite                     |
| Send a copy                                                           | send-a-copy                |
| Open and use it without a connection, find it on another phone later  | offline                    |
| Open a trip at once although the server is slow                       | slow-server                |
| Change the language                                                   | language                   |
| Delete a trip, undo                                                   | delete-a-trip              |
| Take a plan off its day, back to the ideas, undo                      | move-a-plan                |
| Give an idea a day in its form, with all that it kept, undo           | plan-an-idea               |
| See the time that an idea already has                                 | plan-an-idea               |
| Put the price of a plan into the expenses only once                   | expense-once               |
| Make a trip longer while the plans keep their days, undo              | make-a-trip-longer         |
| Move a plan straight to another day                                   | none                       |
| Change the dates and the people of a trip                             | change-a-trip              |
| Go later with the whole trip, hear what must be booked again          | move-a-trip                |
| Plan a trip like one that is over                                     | once-more                  |
| See which trip something new went to, and that its day is outside     | not-this-trip              |
| Write several plans in one line, and add one after the other          | a-whole-day-at-once        |
| Add something to the trip that its day belongs to                     | meant-for-another-trip     |
| Get back what was typed when the page went away                       | keep-the-words             |
| Add one hotel for all nights of a trip                                | a-bed-for-every-night      |
| See which nights have no place to stay                                | a-night-without-a-bed      |
| Notice that a night already has a place to stay                       | two-beds-a-night           |
| Write down a price in one line without its currency                   | say-a-price                |
| Start a trip with its place and days in one line                      | a-trip-in-one-line         |
| Write down a refund and choose the expense that it lowers             | money-that-came-back       |
| Read the totals when something was paid in another currency           | money-in-two-currencies    |
| See in which city each day of a trip is                               | which-city-each-day        |
| Find an island or a region, not only cities                           | an-island-as-a-place       |
| Name a city in one's own language, München in German                  | a-city-in-german           |
| Settle in one currency, type a rate                                   | settle-in-one-currency     |
| Open a copy that someone sent                                         | open-a-copy                |
| Paste a link from an assistant                                        | paste-a-link               |
| Look but not edit, leave a trip                                       | look-only                  |
| Change your face, and look like that in the trips you share           | change-your-face           |
| Change your face in a trip, and look like that everywhere             | change-your-face-in-a-trip |
| Take someone out of a trip                                            | take-someone-out           |
| Look up a flight, search a photo                                      | none, needs keys           |

## Home

| Feature                                                             | Flow                       |
| ------------------------------------------------------------------- | -------------------------- |
| Keep photos and papers, notice what is there already                | keep-photos                |
| Add anything, it sorts itself, give a file another kind, undo that  | sort-by-itself             |
| Hear who can open a file after it moved, or once it is back         | say-who-sees-a-moved-file  |
| Look at one kind only, also from More, and at all again             | find-by-kind               |
| Search for a kind and a month in plain words                        | search-in-plain-words      |
| Come back from another app to the same search and thing             | search-in-plain-words      |
| Find something in spite of a typing error                           | find-despite-a-slip        |
| Find first what has the words in its name                           | name-before-mention        |
| Look at everything, and search it, without a connection             | look-without-a-connection  |
| Find the largest files                                              | make-room                  |
| Give a file another name, undo that                                 | make-room                  |
| Find a plan inside a trip, go back with one step                    | find-inside-a-trip         |
| See everyone who can open something                                 | find-inside-a-trip         |
| Touch "and 4 more" to see who they are, change what one may open    | who-are-the-others         |
| See what changed last                                               | what-changed-last          |
| End an assistant from the list of who can open things               | end-from-the-list          |
| See exactly what one assistant can open                             | see-what-one-can-open      |
| Go from a name to what they share, end it there, and come back      | from-a-name                |
| Download a copy of everything                                       | take-a-copy                |
| Change the name, also when the sheet is just closed                 | change-your-name           |
| Take back what was just added, and only that                        | undo-adding                |
| Choose dark once, and it stays                                      | stay-dark                  |
| Look at one plan, at the time of its place                          | read-a-plan                |
| See when a trip is, among all your data                             | trip-by-its-days           |
| See what was just added first, and read the words of a text file    | see-what-came              |
| Save what an assistant may do, and it gets nothing more             | keep-what-it-may           |
| Take the rest away from an assistant that has only a part           | narrow-an-assistant        |
| Read what an assistant lost or got after saving                     | narrow-an-assistant        |
| Go from the settings to everyone who can open something, change one | from-a-name-to-what-it-may |
| Search for a day the way the list writes it                         | search-in-plain-words      |
| Hear who else can open a new photo                                  | say-who-can-open           |
| Delete, undo, bin, erase for good                                   | delete-and-bring-back      |
| See and copy the original record                                    | see-what-is-kept           |
| Touch the picture of the home page, see another one                 | another-picture            |
| Set up a new server with a passkey, come back with it               | set-up-a-server            |
| Sign in with a password, after a wrong one                          | sign-in                    |
| Sign in with a recovery code                                        | recovery-code              |
| Sign in a phone with its camera, without an app                     | bring-a-phone              |
| Make recovery codes, add a passkey, change the password             | ways-to-sign-in            |
| Show and remove the people on the server                            | people-on-the-server       |
| See how the server is doing, as its administrator                   | see-the-server             |
| See what broke, read the report, take it off the list               | see-what-went-wrong        |
| Ask the assistant for a plan, save it, take it back                 | ask-the-assistant          |
| Speak to the assistant, and send without stopping first             | speak-to-the-assistant     |
| Agree to the model of the server, and turn it off                   | agree-to-the-model         |
| End the access of an assistant                                      | connect-an-assistant       |
| See who can open a trip, and end a link                             | end-access                 |
| End the access of a person                                          | take-access-back           |
| Sign out a device that was lost                                     | end-a-device               |
| Connect an assistant and choose what it may do                      | connect-an-assistant       |
| Change what a connected assistant may do                            | connect-an-assistant       |

## What no flow can show

- A real microphone, its question and the recognizer of Chrome. The stand-in in [abilities.mjs](../../scripts/verify/abilities.mjs) behaves as Chrome 159 did on a Mac. Touch the microphone once in a real Chrome after every change to it.
- Safari and Firefox. The flows play in Chromium.
- An iPhone. The flows without the tags `server` and `web` can play on its simulator, but that is not part of `pnpm verify`.
