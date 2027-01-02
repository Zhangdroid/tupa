# Tupa, the home of all apps

## Why it works this way

### A list that did not arrive

- **Someone wants to** open an app or find their data when one request fails.
- **Ways:** (A) Treat missing results as an empty list. (B) Keep what is already known, say which read failed and let the person try it again.
- **Chosen:** B. A failed catalog read cannot tell us whether apps are installed or whether the whole server is offline. On the web the explanation belongs beside Retry, aligned with the greeting. Keep Your data available. After a failed sort, never present the previous order as the answer. After a failed next page, keep the rows already read for this query unless access was withdrawn.
- **Review:** Simulate a 503 for the catalog, then restore it and retry. Test a failed switch and a failed second page in Latest changes. The web review covers narrow and wide windows in both appearances. It does not establish how VoiceOver announces the change on a physical phone.

### Add something

- **Someone wants to** keep a ticket that lies in Files, a song or yesterday’s photos, without sorting them.
- **Ways:** (A) Ask what it is, then open the right place. Clear today, but one more choice for each kind. (B) Take anything and sort it afterwards. Nothing to choose, but it can sort wrongly.
- **Chosen:** B, because the file says what it is. What is unknown goes to Other, and a wrong guess can be changed under Kind. iPhone keeps photos and files in two places, so there the plus opens on the photos, with a way to the files above them.
- **Ten times more:** scans, films and formats of tomorrow come in the same way. The plus stays as it is.

### Say who sees what is new

- **Someone wants to** put a photo here and thinks that only they can see it. An app they once allowed to read photos sees it too.
- **Ways:** (A) Ask for each file who may open it. Exact, but one more question for something decided before. (B) Say nothing, and show the names in the list. True, but nobody looks there after adding. (C) Say it in the same line that says the file is there, with Undo beside it.
- **Chosen:** C. When nobody else can open it, the line stays as short as it was.
- **An empty file** is named as not added. A scan that went wrong would look safe otherwise.
- **Ten times more:** many files are one line, with all names in it.

### Look at one kind

- **Someone wants to** see only their photos, or only their bills.
- **Ways:** (A) The windows of the wall are the choice. A nice surprise, but people took them for a picture and believed that nothing could be sorted. (B) A row of buttons, one for each kind. With seventeen kinds that was three rows, many of them with a 0, and the wall above said the same words again. (C) One line: everything, the kinds that people look for most, and a list with the others.
- **Chosen:** C, after the owner had tried A and B. The line holds five kinds at most and as many as fit, two on most phones. What someone puts here to find it again comes first, always in the same order, so a button never moves because a number grew. A kind with nothing in it is left out. One that runs out while someone looks stays until they leave the page, so nothing moves when they delete the last one, and undoing finds its place. What is chosen from the list stands in the line in its place. The other kinds cost one press more.
- **The wall** is the picture of that line, one window for each button, without words. Pressing a window is a second way.
- **The numbers** add up: everything is the sum of its kinds, also inside trips. Before, a trip was one thing, and "All 51" stood beside "Plans 76".
- **Who else can open it** is asked for rarely, so it is a small list beside the search and no longer a second row of the same weight.
- **The settings** had the same fault: devices, ways to sign in, assistants and people opened only through the wall. Each has its line below it now.
- **Ten times more:** the line stays as it is, and the list scrolls. An app whose name is that of a kind, such as Books, joins that kind. Past about thirty kinds the list needs groups.

### Find something by its words

- **Someone wants to** find a dinner or a ticket, and does not know which trip it is in.
- **Ways:** (A) Under All, look only at what stands there: files, notes, and trips by their name. The list and the search show the same, but a dinner is “not found” although it is kept. (B) Look everywhere, and say under each find which trip it is in.
- **Chosen:** B. Without words, All still shows a trip as one thing.
- **Plain words:** people type “photos June” and mean a kind and a time. (A) More filters, for the month and the year. (B) The search understands it, and a line above the finds says what it understood. B, because it needs no new control. The words themselves are searched too, so a wrong guess hides nothing.
- **A typing error:** (A) “Nothing found”, and people look for the mistake themselves. (B) Offer the right word as a button. (C) Show at once what has the right word, and say so in a line above. C, because one slip has hardly ever two meanings, and there was nothing else to show. It happens only when nothing has the word as it was typed.
- **What comes first:** (A) The newest, as in the list. Then “passport” shows last week's packing list, and the passport itself is far below. (B) What has the words in its name, then what only mentions them, each from the newest. B, because people search by the name.
- **Ten times more:** with thousands of finds the kinds above narrow them down.

### Look without a connection

- **Someone wants to** read a booking on a plane or in a cellar.
- **Ways:** (A) Say that there is no connection. The iPhone could show its last answers, and the browser nothing. (B) Copy every record into the browser, as Trip does with its trips. Right for an app that edits, but here it would be a second copy of everything. (C) Keep the last answers to what was looked at, and say from when they are.
- **Chosen:** C, on both. The search looks through what was kept. When it finds nothing there, the page does not say “not found”, because it could not ask. Signing out erases what was kept.
- **Ten times more:** the last 60 answers stay, whatever there is on the server.

### Look at one thing and come back

- **Someone wants to** read about one thing, then go on where they were.
- **Ways:** (A) The way back of the browser leaves the page, and only Close closes the sheet. (B) An open thing is a step, so the way back closes it first.
- **Chosen:** B, because phones have a gesture for it that everyone uses. A trip says what is in it and who can open it before its fields, and what only machines read stays under Original.
- **After a reload** and after a visit to the app of a thing, the search and the open thing are still there. Before, both were gone, and people had to search again.
- **Its name** can be changed right there for a file. What an app made gets its name in that app.
- **Ten times more:** more apps store more fields. They stay below.

### See who can open what

- **Someone wants to** know who the “5 more” are.
- **Ways:** (A) Look at every thing, one by one. (B) All names in the sentence. Too long from the third on. (C) A list behind the sentence, with how much each of them can open.
- **Chosen:** C. An app, an assistant or a token can end right there, because whoever finds an unknown name wants it out at once. People keep their place under each thing, since they may share several. Their line names those, and each name opens the thing, where it can end. The way back leads to the list again.
- **Where to touch:** the names in the sentence, which are underlined. A link of its own below them, “Who can open it”, stood there before. People wondered who the “4 more” were and did not see that the line answered it. That link only stays while nobody but an invited person is in the list, because the sentence has no name then.
- **Which things those are** opens the same list filtered to one reader, keeping search and kinds available. On the web, the name and count share one target. A chevron beside the count distinguishes it from a pending invitation. Separate chevrons beside trip names lead to those trips.
- **Someone who was invited** and has not joined stands in the list, but the sentence above does not count them. They open nothing yet.
- **To take one part away** and keep the rest, choose “Edit access” beside the assistant on the web. Editing and holding to end stay separate in both the list and the detail view. The list of assistants in the settings leads here, because apps, links and people open things too.
- **Ten times more:** the list grows, whoever opens the most stands first.

### See what changed last

- **Someone wants to** know what it was, when the page says “The last change was 5 hours ago”.
- **Ways:** (A) Say the name in the sentence. Often one of many changes, and too long. (B) Another way to sort, beside the search. One more control on a full line. (C) The time in the sentence leads to a list of what changed last.
- **Chosen:** C. The list also has what is inside a trip, because that is what assistants and friends change, and each line says how long ago it was. What was deleted is in the bin. The heading names the active view, with Show all beside it. In Latest changes the time is plain text. A failed switch offers a retry instead of labeling the old dates as changes.
- **Ten times more:** the last change stays first.

### Make room

- **Someone wants to** know which files fill the server.
- **Ways:** (A) A way to sort the list, always beside the search. One more control on a full line, for something rare. (B) A list of the largest files, behind the page that says how much room is left.
- **Chosen:** B. Whoever thinks about room is there already.
- **Ten times more:** the largest stay first, so the first page is enough.

### Correct the kind of a file

- **Someone wants to** put a ticket under Documents that went to Other.
- **Ways:** (A) The server makes a new record for the new kind, so the file counts as added today. Simple, but the date is wrong. (B) The new record remembers the day of the first one, and an Undo takes the choice back.
- **Chosen:** B. Sorting is not adding, and a wrong press should cost one press.
- **Another kind can have other readers.** An assistant that may read photos reads a ticket that is put there. (A) Ask before it moves. A question for something that costs one press to undo. (B) Say it in the line that says where it went, with Undo beside it. B, as for files that are added. A thing in the bin says before it is brought back who can open it then.
- **Ten times more:** the day travels along however often the kind changes.

### Take a copy of everything

- **Someone wants to** have all of it on their own disk.
- **Ways:** (A) Stop when the server cannot give one file. Nothing is ever missing unnoticed, but one broken file keeps thousands of good ones back. (B) Leave that file out, name it in `missing.json` and say how many there are.
- **Chosen:** B. A lost connection still stops it, because then trying again helps.
- **Ten times more:** the list of missing files grows, the message stays one line.
- **Where:** in the settings, and on the page about the server, where people ask if their things are safe.

### Touch the picture

- **Someone wants to** be surprised a little by a page they open every day.
- **Ways:** (A) Leave it as it is: the picture follows the hour. (B) A touch turns it into the next one, until all have been there.
- **Chosen:** B, decided by the owner. No word or sign points to it, so some people never find it, and nothing is lost for them. The choice is not kept: the next visit follows the hour again. On iPhone only the empty page has a picture.
- **Ten times more:** a new scene joins the round by itself.

### Say what an assistant may do

- **Someone wants to** let ChatGPT or Claude plan a trip, and keep it away from their messages. Or give it everything at once and go on.
- **Ways:** (A) One button for everything, and the windows of the picture for the rest. Short, but nobody saw that the windows are the choice, and the button said what a press would do instead of what was chosen. (B) A few ready packages. Quick, but each new kind of data asks which package it belongs to. (C) One line for each kind of data with a box for reading and one for editing, and everything on the first line.
- **Chosen:** C, asked for by the owner. Two presses give everything, and each part can be taken out again. It makes the card longer. The windows show the same choice in light and can still be pressed. Where an assistant cannot edit yet, there is no box, so nobody believes that they gave more than they did.
- **Later:** the same card opens from the settings, for one that is connected. Before, the only way to take something back was to end it and to connect again. It changes every connection of that assistant at once, as ending does. Programs on one computer count as one, and all of their names stand there. After saving, the card says what the assistant lost or got before the settings come back, because “Saved” alone left people looking the change up again.
- **A box with a dash** has a part of its kind. (A) A press fills it up, as such a box does elsewhere. (B) A press empties it, the next one fills it. B, because whoever opens this page to take something away must not give more by the same press. Only the first line, which stands for all kinds, fills up.
- **Ten times more:** a new kind of data is one more line. Past about fifteen lines they need groups.

### Agree before the server's model gets anything

- **Someone wants to** ask Tupa something, and to know who else reads it. The owner of the server turned on the small model of Cloudflare, not they.
- **Ways:** (A) Say it in the settings and in small print under the box. Nothing in the way, but most people have sent their words before they read it. (B) Ask in the settings only, off until then. Honest, but nobody finds the assistant. (C) Show the button, and ask once when it is pressed for the first time.
- **Chosen:** C. It costs one press, once for each person. The company and what it receives stand on the page, not behind a link. “Not now” saves nothing and the question comes again the next time. Turning it off in the settings hides the button.
- **Ten times more:** a server that changes to another company asks again, with that name. A key of one's own needs no such page, because the page where it is entered names the company.

### See what went wrong

- **Someone wants to** know whether an app is broken or they pressed something wrong, and to have it repaired, without telling a stranger what they keep.
- **Ways:** (A) Send every fault to the developers by itself, as most apps do. Repaired soonest, but data leaves the server without a question. (B) A box with a yes or no after each fault. Honest, but it stops people in the middle of something else, and nobody reads it. (C) Keep it on their own server, name it in the quiet line at the end of the page, and let them read and send it when they like.
- **Chosen:** C. The report names places in the code and never what someone wrote, and the words on the screen are exactly those that are sent. Sending opens a prefilled public note on GitHub, so Tupa needs no service of its own and the person sees what others will see. The cost is that the developers learn of fewer faults, and that sending needs a GitHub account. **Copy** is there for everyone else.
- **Ten times more:** the same fault is one line with a number. An app or a phone that is new reports by itself, and the oldest lines go after 90 days or 200 faults.

### What the card of an app says

- **Someone wants to** open the right app, and often only to know how things stand.
- **Ways:** (A) What the app is for. Helps on the first day and never again. (B) How it stands now: the trip under way or the next one, how much is kept.
- **Chosen:** B, and A as long as there is nothing to tell. It reads the list that the page of all data reads, so no new permission is needed. An app without such a thing keeps its description.
- **Ten times more:** each app adds its own line in `web/glance.ts`. With many apps that becomes a part of the app itself.

### Let one more in

- **Someone wants to** add a second phone or assistant, and looks where the first one stands.
- **Ways:** (A) Only on the home page. One place, but the list in the settings shows devices and has no way to add one. (B) Also below each list, with the same sheet.
- **Chosen:** B. The steps for an assistant are numbered, and only for the one that the person has, after the address and its Copy.
- **Once one is connected**, the home page names it and leads to what it may do, open in the settings. Offering the first steps again looked as if it had not worked. The next one is added there.
- **Ten times more:** other assistants join ChatGPT and Claude in the choice.

### Remove someone from the server

- **Someone wants to** take an account away from a person who left. A trip that this person made goes with them, also for everyone who was in it.
- **Ways:** (A) Only warn in general. Short, but nobody knows whether it means their own trip. (B) Hand their trips to someone else. Gives away what belongs to them. (C) Name what each person can open, and before the end name the trips that go for the one who removes them.
- **Chosen:** C. The server only names trips that both are in, so an administrator learns nothing about the others.
- **Ten times more:** the names become a longer sentence. It is read once, right before something that cannot be taken back.

### See how much room is left

- **Someone wants to** know whether more photos fit.
- **Ways:** (A) Only on the page of the server, for administrators. (B) One line in the settings, below where the data is kept.
- **Chosen:** B. For the administrator it leads to the page of the server, everyone else reads how much of their room is used.
- **Ten times more:** a server that needs something says that in the same line.

### The wall in the settings

- **Someone wants to** see who else can come in, and change it.
- **Ways:** (A) Names on the windows and again in the lines below. Each thing stood there twice. (B) No picture. Plain, but the page loses its house. (C) One low row of lights without names, and the names once in the lines.
- **Chosen:** C. A window still opens its line.
- **Ten times more:** more kinds of access are more lines. The row has room for about seven windows.

### See what was just added

- **Someone wants to** know that a file arrived. The list is sorted by the day of a thing, so next week's trip stands above it, and a photo from last year is far below.
- **Ways:** (A) Only say it in the message at the bottom. It is gone after a few seconds and shows nothing. (B) Sort the whole list by the day something was added. Then a trip and its photos fall apart. (C) Show up to five of them above the list, until the next files or the next visit.
- **Chosen:** C. They do not stand in the list a second time. A text file shows its first words when it is opened.
- **On the iPhone:** the app can stay open for days, so they leave after an hour.

### Find a trip where its days are

- **Someone wants to** find last summer's trip near last summer's photos.
- **Ways:** (A) By the day when the trip was made. All five trips of the example stood on one day. (B) By its first day.
- **Chosen:** B, in the list, in a search for a month and for assistants that ask for a time. A trip without dates stays on the day when it was made.

### Change what an assistant may do

- **Someone wants to** take one thing back from an assistant that reads only a part of a topic, such as notes and books but no documents.
- **Ways:** (A) Check the whole topic, because the page knows no parts. Then Save gives the assistant more than it had, and nobody chose that. (B) Leave it empty. Then Save takes something away. (C) A checkbox with a bar, and a line that names the part.
- **Chosen:** C. Saving without a change changes nothing. A press on the checkbox gives the whole topic, as the line above it says.

### See whether a server backup can be used

- **Someone wants to** know whether the installation can be recovered before replacing a computer.
- **Ways** include a download button, a single green check or separate dates for verification and a trial restore. A personal download omits other accounts, and verifying bytes alone cannot prove an upgrade works.
- **Chosen** Show both dates on Server. Keep access to backup keys and choosing a fresh restore destination with the operator. Offer a manual check of storage and a small sample, with a report free of personal details. Never represent a configured provider as tested.
- **Ten times more** Keep just the most recent outcome and last success per job. Bound sample reads and use the full backup job to verify every file.

#### Review of the server page

The first review found that the page promised everything worked even when no backup had reported. The second preferred the narrower online statement, separate storage check, explicit empty sample and personal export label. The recovery result was still too far down on both phone and laptop. Surface overdue, failed, unreadable and missing reports next to free space. Prefer an actual failure over an unknown status. The Web flow checks the missing report at the top.

The recordings cover the missing report and an empty sample. Verified, stale and failed receipts need visual review with real dates, as do large accessibility sizes and the native screens. The operational guide is still needed to configure missing jobs.

### Keep local and off-site copies

- **Someone wants to** know which copy can recover the installation after losing the server.
- **Ways** include one success time for the whole server or separate results for each destination. The former hides an off-site failure after a successful local save.
- **Chosen** Keep schedules, checks, verified backups and trial restores per destination. Let an administrator manage only destinations the operator has prepared. Credentials and restore paths stay with the operator. A job request can wait until the operator's next timer tick.
- **Ten times more** Capture the source once per run. Verify each destination independently and limit concurrent transfers so a slow destination cannot consume all the staging space.

### Choose where to keep another copy

- **Someone wants to** keep one note or family album in two places and see which version is recoverable.
- **Ways** include asking on every save or setting a default once with exceptions in Your data. A required choice on each save interrupts every app.
- **Chosen** Leave new destinations idle until the owner confirms a preview. Put the whole library and app choices on Server and specific choices in the common record detail. Show the last successful check even while a newer revision is waiting. A rule can reveal the same record in more than one app, so show its types before confirmation.
- **Ten times more** Use the existing searchable inventory, page the records and verify one copy per distinct original in each zone. A single policy covers future records too.

### Recognize a connected drive

- **Someone wants to** keep all apps on one drive and a second copy of a few records on another.
- **Ways** include using a synced folder or contacting the remote drive from the backup runner. A local folder can still be waiting to upload when a restore succeeds.
- **Chosen** Name the provider and destination together in Home, including the confirmation. Only the owner's runner holds drive credentials. Verify a copy by reading it back through the remote. A failed job keeps the previous receipt.
- **Ten times more** Reuse the same rules, independent schedules and encrypted snapshots for every app. Keep one drive's reauthorization separate from other destinations.
