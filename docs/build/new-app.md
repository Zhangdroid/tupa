# Make a new app

[Trip](../../apps/trip) is the example. An app brings its own records, texts and screens. Everything else is shared, so most of a new app is about its subject.

## What you get

| Need                                                     | Web                                        | iPhone                                                                 |
| -------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| Offline records, sync between devices, samples in memory | `@tupa/app-web/records`                    | `TupaRecords` in [app-apple](../../packages/app-apple)                 |
| Sign-in for all Tupa apps                                | `@tupa/app-web/session`                    | `TupaAccount` in [account-apple](../../packages/account-apple)         |
| First pages, sign-in page, footer                        | `Welcome` in `@tupa/app-web/front`         | `SignInView`, and `Welcome.swift` in Trip                              |
| Settings                                                 | `SettingsPage` in `@tupa/app-web/settings` | `AccountSection`, and `SettingsScreen.swift` in Trip                   |
| Forms                                                    | `FormSheet` in `@tupa/app-web/form`        | `FormSheet` in [TupaUI](../../design/apple)                            |
| Languages and shared texts                               | `@tupa/app-web/i18n`                       | `TupaMessages`. Both read [messages](../../packages/messages)          |
| Controls, dock, colors, font                             | [@tupa/controls](../../design/web)         | [TupaUI](../../design/apple) and [TupaTokens](../../design/tokens)     |
| Grain illustrations                                      | `@tupa/app-web/scene`                      | `SceneSlot` in TupaUI. The scenes are in [scenes](../../design/scenes) |

## Steps

1. **Choose the records.** Look for a built-in type in [packages/schemas](../../packages/schemas) first. A new type starts with the app's own name. One zone holds one thing that people may share later, such as a trip. Its first record is the header.
2. **Write the logic without screens.** Put it in `src/core`: read records into what a screen shows, and one function for each change. Test it with `memoryStore()`, and once against the real server code, as [server.test.ts](../../apps/trip/src/core/server.test.ts) does. The server is stricter than the memory store.
3. **Write samples** in both languages. They fill the first look, the tests and the screenshots.
4. **Copy the shell of Trip**: `vite.config.ts`, `src/routes/__root.tsx`, `src/app/root.tsx`, `src/app/dock.tsx` and the `tupa` part of `package.json`, which sets the path and the name. Put the icon in `public/icon.svg`.
5. **Build the screens**, then the iPhone app. Keep texts, samples and tables in `shared/`, which is both a web folder and a Swift package. The Swift logic has the same tests as the web.
6. **Check it** with the list below.

For iPhone, copy `apps/trip/ios`, and change the name and the bundle id. Swift logic can be tested on Linux with `docker run -v "$PWD:/repo" -w /repo/apps/trip/shared swift:6.2 swift test`. Screens need a Mac.

## Rules for screens

Follow the [design language](../../design/language.md). It is the only place for how things look, move and read. This is how an app applies it:

- Mark the text next to a picture with `data-quiet`, so that grains stay away from it.
- Decoration comes from `Ground`, `Niche` and `Trail` in `@tupa/controls`. Text sizes come from the classes `t-display` to `t-small`.
- A form asks for as little as possible and guesses the rest. Guesses can be changed.
- Pages change as described under [Change pages](../../design/README.md#change-pages). Put `data-page` on the words of each screen, and use `useArrival` for content that changes inside one. The picture keeps moving by itself.
- An empty screen says what belongs there and offers to add it.
- What scrolls fades out behind the dock. `Dock` does this on both platforms.

## Pitfalls

- An expense is frozen once a payment for it exists. The server refuses to change or delete it, and to delete the people in it. One refused edit stops the sync of its zone, so do not offer such an edit.
- Delete expenses before people, and the header of a zone last.
- Use `vite` inside an app, not `vp dev`. TanStack Start answers 404 under the latter.
- [.dockerignore](../../.dockerignore) lets in only listed folders. Add a new package there, or the image does not build.
- Intl writes Chinese date ranges as 12/21 – 12/27. Write both dates out.
- Swift packages cannot use symbolic links to resources. Make one folder a package for both npm and Swift.

## Before you show it

Go through the [checklist of the design language](../../design/language.md#before-you-show-it). Then look at a built app, with real sign-in on a disposable server:

- Dark chosen on a light system, and the other way round
- Without a connection: edit, reload, connect again
- Two tabs and a second device
- Keyboard only, and with reduced motion
- Delete something, undo it, and check that the settings still say Synced
