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

- English is the default language. Others are translations. The language follows the browser or device, and only the settings change it.
- The page has one plain color. No waves, layers or gradients behind the content.
- A picture is made of grains on the page itself, without a frame. Mark the text next to it with `data-quiet` so grains stay away. It takes up about half of a wide window and never fills it.
- Decoration such as fine lines is welcome, as long as it does not repeat the shape of the picture.
- Text has a contrast of at least 4.5 in light and dark, also when it is faded.
- Movement near the pointer is small. It must stay smooth while the pointer circles.
- Every page is finished, also setup and sign-in: a logo, a footer, and something worth looking at.
- A form asks for as little as possible and guesses the rest. Guesses can be changed.
- Deleting can be undone. An empty screen says what belongs there and offers to add it.

## Pitfalls

- An expense is frozen once a payment for it exists. The server refuses to change or delete it, and to delete the people in it. One refused edit stops the sync of its zone, so do not offer such an edit.
- Delete expenses before people, and the header of a zone last.
- Use `vite` inside an app, not `vp dev`. TanStack Start answers 404 under the latter.
- [.dockerignore](../../.dockerignore) lets in only listed folders. Add a new package there, or the image does not build.
- Intl writes Chinese date ranges as 12/21 – 12/27. Write both dates out.
- Swift packages cannot use symbolic links to resources. Make one folder a package for both npm and Swift.

## Before you show it

Look at a built app, with real sign-in on a disposable server:

- 390, 1280 × 640 and 1440 pixels wide, light and dark, in both languages
- Without a connection: edit, reload, connect again
- Two tabs and a second device
- Keyboard only, and with reduced motion
- Delete something, undo it, and check that the settings still say Synced
