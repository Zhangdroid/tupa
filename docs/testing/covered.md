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
| See where a document lives and whether it has another copy          | see-storage                |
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
| See how each app stands, follow a link, and come back               | from-app-to-app            |

## Photos

| Feature                                            | Flow            |
| -------------------------------------------------- | --------------- |
| Open the photo of a year ago, look at the next one | look-back       |
| Add photos and films, notice what is there already | add-photos      |
| Find a photo by its place, trip, month or caption  | find-a-photo    |
| Give a star, show only the favorites               | favorite        |
| Write a caption, the day and the place             | edit-a-photo    |
| Delete, undo                                       | delete-and-undo |
| See the photos on a map                            | places          |
| Choose several, set their place, delete, undo      | several-at-once |
| Make an album, fill it, take a photo out           | make-an-album   |
| Share several photos, save the originals           | send-photos     |
| Go to a trip or a month                            | jump-to-a-month |
| Look and give a star without a connection          | offline         |
| Turn a photo, keep a part, get all of it back      | turn-and-crop   |

## Note

| Feature                                            | Flow             |
| -------------------------------------------------- | ---------------- |
| Write a note without a title, it keeps itself      | write-a-note     |
| Tick off, see what is still open                   | tick-off         |
| Put a trip into a note, and open it from there     | insert-a-trip    |
| Mention a note with @, see where it is mentioned   | mention          |
| Type a slash, choose a kind of line, fold it       | slash-menu       |
| Make something else of a line, link words          | turn-into        |
| Copy, move and delete a line by its handle         | move-by-handle   |
| Find a note by a word or by a record in it         | find-a-note      |
| Delete, undo, keep on top                          | delete-and-undo  |
| Write without a connection, on two devices         | offline          |
| Look at a note without changing it                 | only-look        |
| Bring back an earlier version, two devices at once | none, unit tests |
| Put in a photo from the device, take it out        | add-a-photo      |
| Speak instead of typing                            | speak            |
| Make a table, add and take out rows and columns    | make-a-table     |
| Put a list into another order                      | move-a-line      |
| Send a note, copy it, save it as a file, print it  | send-a-note      |
| Bring in notes from another app                    | bring-notes      |
| Number a list, cross words out, undo by a button   | undo-and-lists   |

## To-do

| Feature                                                        | Flow             |
| -------------------------------------------------------------- | ---------------- |
| Say what to do and when in one line                            | say-when         |
| Say it instead of typing                                       | say-it           |
| Be reminded at the time while the page is open                 | remind-me        |
| See today, tick off, take a tick back                          | today            |
| Write several in a row                                         | several-in-a-row |
| Leave the rest for tomorrow                                    | rest-tomorrow    |
| Delete, undo                                                   | delete-and-undo  |
| Something that comes again                                     | every-week       |
| Count back from a trip, without showing it to the others in it | before-a-trip    |
| Tick a box of a note                                           | from-a-note      |
| Paste a list, move between a trip and the own list             | none, unit tests |
| Put one thing off with the mouse                               | none, looked at  |
| Find a line, put lines in an own order                         | find-and-order   |
| Write one without a connection, and send it later              | offline          |

## People

| Feature                                                      | Flow               |
| ------------------------------------------------------------ | ------------------ |
| See whose day comes next, open someone                       | next-birthday      |
| Add someone with a birthday                                  | add-someone        |
| Keep a birthday in the lunar calendar                        | lunar-birthday     |
| Write down gift ideas, get reminded, tick off what was given | gift-ideas         |
| Write down what someone said, move it to another part        | remember-something |
| Bring contacts from a file, undo                             | bring-contacts     |
| Take over someone from a trip, take a wrong trip off         | from-a-trip        |
| Delete, undo                                                 | delete-and-undo    |
| Choose photos of someone, days of several, calendar file     | none, unit tests   |

## Book

| Feature                                                                | Flow             |
| ---------------------------------------------------------------------- | ---------------- |
| Read, turn pages, look at the chapters, come back                      | read-a-book      |
| Size, typeface, paper and the way pages turn                           | set-the-page     |
| Find words in a book and go there                                      | search-in-a-book |
| Mark words, undo it, write a thought, copy them all                    | mark-a-line      |
| Have a book read aloud, faster, pause                                  | listen-to-a-book |
| Let the pages turn by themselves                                       | hands-free       |
| Open a TXT, its chapters are found, read to the end                    | open-a-file      |
| An EPUB put together badly, notes, pictures up close                   | open-an-odd-file |
| Read without a connection, go on on another device                     | read-offline     |
| Find a book by title, author or a line kept of it                      | find-a-book      |
| Correct a book, delete it with its notes, undo                         | delete-and-undo  |
| Show unread books, order the shelf, mark a book as read, save its file | order-the-shelf  |
| Cut a cover out of a photo                                             | cut-a-cover      |

## Money

| Feature                                                         | Flow              |
| --------------------------------------------------------------- | ----------------- |
| Write down what something cost in one line                      | add-in-one-line   |
| Say it instead                                                  | say-it            |
| Compare with the months before                                  | look-back         |
| Something comes again, and is changed for one time only         | comes-again       |
| Write down several things at once                               | several-at-once   |
| Write down with one press what is bought again and again        | the-usual         |
| See what the month went on, compare one category over time      | where-it-went     |
| Find an expense of any month by a word                          | find-an-expense   |
| Change an expense, note money that came back, delete, undo      | change-an-expense |
| Set a limit and see what is left for each day                   | set-a-limit       |
| The expenses of trips count with the own part, and open in Trip | trips-count-too   |
| Keep a receipt with an expense, save a table                    | keep-a-receipt    |

## Clip

| Feature                                                  | Flow                 |
| -------------------------------------------------------- | -------------------- |
| Keep a page by its address, refuse what is none          | keep-a-page          |
| Notice a page that is kept already                       | keep-a-page          |
| Keep a page without a connection, it comes later         | keep-offline         |
| Keep what another app shares, undo it                    | keep-from-elsewhere  |
| Go on reading without a connection, finish it            | read-offline         |
| Take another page, show the short ones or the loved ones | find-something-short |
| Larger letters, another typeface, a dark paper, love it  | read-a-page          |
| Read a page again                                        | read-a-page          |
| Mark words, write a thought, see all marks               | mark-a-line          |
| Find a page by a word in its text, open it there         | find-again           |
| Change a title, delete a page, undo                      | change-a-page        |
| Have a page read aloud, share its address                | listen-and-share     |
| Bring addresses from a file                              | bring-a-list         |

The button for the bookmarks bar and pages of the real web are not played: the demo asks nobody outside, and a flow cannot drag into the bar. `apps/clip/web/core/page/page.test.ts` and `server/world/web-pages.test.ts` hold their rules.

## Habits

| Feature                                                  | Flow             |
| -------------------------------------------------------- | ---------------- |
| Tick off, take back, everything done                     | today            |
| Several times a day, one less                            | glasses-of-water |
| Add a habit in one line, so many times a week            | twice-a-week     |
| Read in Book ticks a habit off                           | counts-by-itself |
| How much was kept, usual time, hardest day, month before | how-it-goes      |
| Take a break from everything, start again                | take-a-break     |
| Leave out the days of a trip, count them after all       | on-a-trip        |
| Delete, undo                                             | delete-and-undo  |
| Longest row, new rhythm, two devices, photos as a source | none, unit tests |
| Put the habits in an own order, and back                 | own-order        |

## What no flow can show

- A real microphone, its question and the recognizer of Chrome. The stand-in in [abilities.mjs](../../scripts/verify/abilities.mjs) behaves as Chrome 159 did on a Mac. Touch the microphone once in a real Chrome after every change to it.
- A real voice that reads a book aloud. The stand-in is silent and only counts the sentences.
- Safari and Firefox. The flows play in Chromium.
- An iPhone. The flows without the tags `server` and `web` can play on its simulator, but that is not part of `pnpm verify`.
