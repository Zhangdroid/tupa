# Find out what went wrong

When an app or the server breaks, a short report goes to your own server and nowhere else. The home page then says **Something went wrong lately** in its last line. A tap opens the list, the latest first, where the same fault is one line with a number. Only the administrator sees it. The Tupa app for iPhone says it below the headline and shows the same list on the page of the server.

## What a report holds

It names the app, its version, the browser or system with its main version, the kind of error and up to 20 places in the code. It holds no name of a person, no record, no address of a page, no typed word and no key. Error messages can quote what someone wrote, so Tupa keeps only [sentences it knows](../../packages/typescript/schemas/src/problems.ts) and leaves out the quoted part. The server refuses a report with anything else in it.

Reports stay for 90 days, at most 200 different ones. **Take off the list** removes one. If the fault comes back, so does its line.

## Send one to the developers

Nothing is sent by itself. **Send to the developers** opens a new issue on GitHub with the words you see on the page. It is public, and it exists only after you post it there. Without a GitHub account, use **Copy**.

## Where reports come from

| Place                 | What it notices                                                                                                                 | When it arrives                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Apps for Android      | Errors that nobody caught, how Android says the app ended before: it no longer answered, or C code such as the map broke        | At the next start, then at most once in 10 minutes       |
| Apps for iPhone       | How iOS says the app ended before, or that it did not answer for a while                                                        | At the next start, sometimes a day later                 |
| Web apps              | Errors that nobody caught, promises that failed, a page that could not be drawn, the worker that keeps the records              | After 3 seconds, then at most once in 10 minutes         |
| The server            | Requests that failed with 500, and tasks in the background                                                                      | At once, and written at most once a minute for one fault |
| A server that stopped | The error that ended a Node.js server. Not a lack of memory, because nothing runs after that. On Cloudflare nothing tells of it | At its next start                                        |

A browser keeps its reports while there is no connection or nobody is signed in, up to 20 different ones. No connection, a refused permission and faults inside browser extensions are not faults of an app and are left out. The public demo writes to its own server, which runs in the browser, so its reports go nowhere either.

Android 11 keeps no places of a crash in C code, only its kind. When a phone runs out of memory and ends an app, that is not a fault and is left out.

## What the stores tell

The App Store and Google Play collect crashes of the apps installed from them. They tell the developer of the app, not the owner of a server.

- **App Store:** In Xcode, open Window, Organizer, then Crashes, and choose the app and version. Reports from TestFlight come from every tester, those from the App Store only from people who share analytics with developers. They take a day or longer. Xcode shows names of functions if it has the symbols of that build.
- **Google Play:** In the Play Console, open Android vitals, then Crashes and ANRs. An app bundle brings the file that [names the functions](https://support.google.com/googleplay/android-developer/answer/6295281) by itself. An app installed from a file outside Google Play does not appear there.

## For apps

A web app made with `pnpm new-app` reports without any work. If your code catches an error and leaves someone without what they wanted, call `reportProblem(error)` from `@tupa/account/problems`. Do not use it for a missing connection.

An app for Android reports through its `AppSession`, without any work. Release builds keep the names of the code, because it is public anyway, so a report can be read as it is. The numbers of lines are those of the faster code that R8 makes. For the exact ones keep `app/build/outputs/mapping/release/mapping.txt` of every release and give it to [retrace](https://developer.android.com/tools/retrace) with the report. **Build** in the report says which file belongs to it.

An app for iPhone reports through its `AppSession` too. iOS gives distances in the finished file instead of names, such as `Trip+0x1a2b3c`. Each release on GitHub keeps the file with the names for 90 days, under **Artifacts** of its run. On a Mac with Xcode, copy the report and name the functions:

```sh
pbpaste | node scripts/ops/read-crash.mjs Trip.app.dSYM
```

`client.reportProblems()` writes to `POST /v1/me/problems`. Every signed-in person may send, at most 12 times in 15 minutes. `client.problems()` reads the list and needs the administrator's own sign-in.
