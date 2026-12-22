# Make a new app

A command makes the start, and [Trip](../../apps/trip) is the complete example. An app brings its own records, texts and screens. Everything else is shared, so most of a new app is about its subject.

## Start

```sh
pnpm new-app reading --name Reading --zh 阅读
pnpm install
pnpm --filter @tupa/reading dev
```

This writes `apps/reading`, a small app for the web and for iPhone that works at once: first pages, sign-in, records that work offline and sync, one list, one form, settings, samples, English and Chinese, and tests. The web app shows up on the home page and in the public demo by itself. For the iPhone app, open `ios/Reading.xcodeproj` in Xcode and choose your team under Signing. The [template](../../scripts/new-app/template) is itself such an app, under the name Sample, and `pnpm verify` checks and builds it.

## What you get

| Need                                                                              | Web                                                                                     | iPhone                                                                          |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Offline records, sync between devices, samples in memory                          | `@tupa/app-web/records`                                                                 | `TupaRecords` in [app-apple](../../packages/app-apple). `homeZone` is there too |
| Sign-in for all Tupa apps                                                         | `@tupa/app-web/session`                                                                 | `TupaAccount` in [account-apple](../../packages/account-apple)                  |
| First pages, sign-in page, footer                                                 | `Welcome` in `@tupa/app-web/front`                                                      | `Onboarding` in `packages/app-apple-ui`, with `SignInView` inside               |
| Settings, with the account, its photo, preferences for all apps and devices       | `Avatar` opens `SettingsSheet`, in `@tupa/app-web/settings`                             | `SettingsButton`, in `packages/app-apple-ui`                                    |
| The frame around all screens                                                      | `AppFrame` in `@tupa/app-web/app`                                                       | `AppFrame` with an `AppSession`, in `packages/app-apple-ui`                     |
| Days, time zones and how a language writes them                                   | `@tupa/app-web/time`, and `useDays` in `@tupa/app-web/i18n`                             | `TupaTime` in `packages/app-apple`, with `Days` for writing them                |
| Forms                                                                             | `FormSheet` and `useSheets` in `@tupa/app-web/form`                                     | `FormSheet` in [TupaUI](../../design/apple)                                     |
| Languages and shared texts                                                        | `@tupa/app-web/i18n`                                                                    | `TupaMessages`. Both read [messages](../../packages/messages)                   |
| Controls, dock, colors, font                                                      | [@tupa/controls](../../design/web)                                                      | [TupaUI](../../design/apple) and [TupaTokens](../../design/tokens)              |
| Examples on a test server                                                         | `hasSamples` and `removeSamples` of `AppInfo`. The settings show the card by themselves | Not shared yet                                                                  |
| People as small faces                                                             | `Faces` in `@tupa/app-web/parts`                                                        | Not shared yet                                                                  |
| Photos of real places behind a page                                               | `PhotoProvider`, `usePhotoPage`, `PhotoChoice` in `@tupa/app-web/photo`                 | Not shared yet                                                                  |
| Small living details: emoji that move, degrees with a color, the weather of a day | `Living`, `Degrees`, `DaySky` in `@tupa/app-web/moment`                                 | Not shared yet                                                                  |
| Cities while typing, places, photo search, weather, what a sight looks like       | `@tupa/app-web/world`, see [sources](extensions.md#places-photos-and-weather)           | Not shared yet                                                                  |
| Grain illustrations                                                               | `@tupa/app-web/scene`                                                                   | `SceneSlot` in TupaUI. The scenes are in [scenes](../../design/scenes)          |

## Steps

1. **Choose the records.** Look for a built-in type in [packages/schemas](../../packages/schemas) first. A type of the app's own is named `app.reading.item`, and needs no change on the server. List it in `types` in `src/core/model.ts` with the field that is its title, so that search and the assistant can find it.
2. **Choose the zones.** One zone holds one thing that people may share later, such as a trip, and its first record is the header. An app with a single list for each person uses `homeZone`, as the template does.
3. **Write the logic without screens** in `src/core`: read records into what a screen shows, and one function for each change. Test it with `memoryStore()`, and with `serverStore()` from `@tupa/app-web/records/testing`, which runs the real server code. The server is stricter.
4. **Write samples** in both languages. They fill the first look, the tests, the screenshots and the [public demo](../operate/demo.md). Replace the icon in `public/icon.svg` and the sentence in the `tupa` part of `package.json`.
5. **Plan the small surprises** before the screens, see [below](#small-surprises).
6. **Decide what each screen must show at once** on a small phone and on a MacBook, before you draw it. A picture gets the height that is left.
7. **Build the screens**, then the iPhone app. Keep texts, samples and tables in `shared/`, which is both a web folder and a Swift package. The Swift logic has the same tests as the web.
8. **Check it** with the list below.

The iPhone app has the same parts: `ios` holds the screens and `shared/Core` the logic. Its icon is `icon.png` in `ios/Reading/Assets.xcassets/AppIcon.appiconset`, 1024 pixels wide and without transparency. Make it from `public/icon.svg` on a Mac. The step through JPEG removes the transparency, which the App Store refuses:

```sh
cd apps/reading
sips -s format jpeg -s formatOptions 100 -z 1024 1024 public/icon.svg --out /tmp/icon.jpg
sips -s format png /tmp/icon.jpg --out ios/Reading/Assets.xcassets/AppIcon.appiconset/icon.png
```

Swift logic can be tested on Linux with `docker run -v "$PWD:/repo" -w /repo/apps/reading/shared swift:6.2 swift test`. Screens need a Mac.

## Small surprises

People should notice that someone thought of them. Plan this with the app, because it needs facts, and facts need data. For each main screen, answer these before you build it:

1. What would a friend say here? Write the sentence. Trip says "Good morning from Kyoto! 👋 It’s 8:10, 9° with a few clouds 🌤️. Next up is Kiyomizu-dera at 14:00."
2. Which facts does it need, and what is left when one is missing? The sentence gets shorter. It never guesses.
3. What moves, and why? The hand waves, rain falls, a suitcase shakes the day before. Each moves once, and again when touched.
4. What is the state of joy? Everything done, the first day, the way back. Give one of them something of its own.

Write the sentences as a pure function that returns the message and its values, as [brief.ts](../../apps/trip/src/core/brief.ts) does. It can be tested, and the iPhone app says the same. The limits are in the [design language](../../design/language.md#small-details).

## Rules for screens

Follow the [design language](../../design/language.md). It is the only place for how things look, move and read. This is how an app applies it:

- Mark the text next to a picture with `data-quiet`, so that grains stay away from it.
- Decoration comes from `Ground`, `Niche` and `Trail` in `@tupa/controls`. Text sizes come from the classes `t-display` to `t-small`.
- A form asks for as little as possible and guesses the rest. Guesses can be changed.
- Pages change as described under [Change pages](../../design/README.md#change-pages). Put `data-page` on the words of each screen, and use `useArrival` for content that changes inside one. The picture keeps moving by itself.
- An empty screen says what belongs there and offers to add it.
- What scrolls fades out behind the dock. `Dock` does this on both platforms.

## Pitfalls

- A photo behind a page can be white. Test with a pale one, in light and dark. Words lie on it only inside `data-on-photo`, everything else on a `Card`.
- A time in a sentence and a time in a field must look the same. Use `useRegion()`, which knows 12 and 24 hours and what the person chose.
- Write many records in one `store.write`. Each write is stored and sent on its own, so twenty of them take seconds.
- A sheet may open another one. The lower one hides until it closes, without help from the app.
- `[data-move]` and `[data-photo]` are used by shared code. Give styles of an app a class as well.

- An expense is frozen once a payment for it exists. The server refuses to change or delete it, and to delete the people in it. One refused edit stops the sync of its zone, so do not offer such an edit.
- Delete expenses before people, and the header of a zone last.
- Use `vite` inside an app, not `vp dev`. TanStack Start answers 404 under the latter.
- [.dockerignore](../../.dockerignore) lets in only listed folders. Add a new package there, or the image does not build.
- Intl writes Chinese date ranges as 12/21 – 12/27. Write both dates out.
- Swift packages cannot use symbolic links to resources. Make one folder a package for both npm and Swift.

## Before you show it

Go through the [checklist of the design language](../../design/language.md#before-you-show-it).

Open every screen at every size under [Layout](../../design/language.md#layout), and go through this list. A screen that was only seen at one size is not finished.

- Every state: first pages, sign-in, empty, one item, many items, the longest real text, each form, settings
- With a photo and without one, where the app has photos
- The title and the main cards in full view on a MacBook, without scrolling
- Nothing cut off, covered by the plus or wider than the window
- On a large screen, lines stay short enough to read and the content does not drift apart
- On iPhone, also with the text size XXL of accessibility

Then look at a built app, with real sign-in on a disposable server:

- Dark chosen on a light system, and the other way round
- Without a connection: edit, reload, connect again
- Two tabs and a second device
- Keyboard only, and with reduced motion
- Delete something, undo it, and check that the settings still say Synced
