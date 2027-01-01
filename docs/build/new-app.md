# Make a new app

A command makes the start, and [Trip](../../apps/trip) is the complete example. An app brings its own records, texts and screens. Everything else is shared, so most of a new app is about its subject.

## Start

```sh
pnpm new-app reading --name Reading --zh 阅读
pnpm install
pnpm --filter @tupa/reading dev
```

This writes `apps/reading`, a small app for the web, for iPhone and [for Android](android.md#start-another-app) that works at once: first pages, sign-in, records that work offline and sync, one list, one form, settings, samples, English and Chinese, tests, and a flow to play. The web app shows up on the home page, in the public demo and in the [list on tupa.one](../../services/site/README.md#the-list-of-apps) by itself. For the iPhone app, open `ios/Reading.xcodeproj` in Xcode and choose your team under Signing. For the Android app, open `android` in Android Studio. The [template](../../scripts/new-app/template) is itself such an app, under the name Sample, and `pnpm verify` checks and builds it.

After defining your records, [check the backend integration](app-kit.md#check-a-generated-app-against-a-disposable-server)
with `pnpm build` and `node scripts/tupa.mjs app test-types apps/reading`.
The same [type declarations](app-data.md) can enable field validation,
owner-approved memory and assistant drafts without registering server code.

## App structure and release checks

Run `pnpm check:apps` after generation. It checks every product and the [template](../../scripts/new-app/template), including apps with no mobile release. The generator also checks its output before reporting success. Use `pnpm check:app reading` to find unfinished work such as a sample icon or a missing flow. Finish that work and set `web` to `ready` before pushing to main.

Each product has one folder in `apps/<id>`. Its package name is `@tupa/<id>` and its `tupa.path` is the ID. Home owns the root, uses the brand icon and shows examples from other apps. Websites and independently deployed infrastructure live in [services](../../services) and declare `tupa: false`. See the [repository map](repository.md#where-to-put-a-change) for shared code.

| Path                                                            | What belongs here                                                                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP.md`, `package.json`, `vite.config.ts`, `tsconfig.json`     | Decisions, identity and build configuration                                                                                                       |
| `web/`, `public/`, `shared/`, `flows/`                          | Web code, icons, eight message catalogs and examples, and at least one flow                                                                       |
| `ios/`, `android/`                                              | One project for each declared native platform. The bundle ID is `one.tupa.<id>`. The Android application ID drops hyphens and must remain unique. |
| `store/release.json`                                            | Platform readiness and approval policy. Start with the [template](../../scripts/new-app/template/store/release.json).                             |
| `store/texts/`, `store/pictures.json`, `store/review-notes.txt` | [App Store materials](app-store.md). Reserve `store/google-play/` for Google Play.                                                                |
| `scripts/`                                                      | Optional tools used only by this product                                                                                                          |

Inside `web/`, put calculations, data access and their tests in `core/`, screens and their view state in `ui/`, and route definitions in `routes/`. Group larger features under the relevant folder, as in [Trip's plan](../../apps/trip/web/ui/plan). Keep `router.tsx`, generated `routeTree.gen.ts` and `styles.css` at the web root. For a feature used across products, follow the [package layout](repository.md#where-to-put-a-change).

The [shared Vite configuration](../../scripts/build/web-app.ts) reads the product path through `vite.config.ts`. Set the path once in `package.json`.

The release file describes what can be built and submitted. Obtain live versions from the deployments and stores. Keep credentials outside the repository.

- Set a missing native platform to `null` and omit its directory. Use `development` while building a platform. The scaffold starts here on all three.
- Use `ready` for a web app or a first mobile release. Before the first iOS submission, supply the eight store locales, screenshot captions in eight languages and reviewer notes. Leave out the update section.
- Use `released` for an existing mobile app. For iOS updates add “What's new” in every language. Android also accepts `beta` for an APK prerelease.
- Keep `afterApproval` set to `manual` unless the owner explicitly chooses `automatic`.
- Run `pnpm check:release reading ios` (or `android`, `web`) for a local preflight. This checks the files and the selected platform without signing, uploading or contacting a store.

## What you get

| Need                                                                               | Web                                                                                                                                                                                             | iPhone                                                                                                 |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| First screen: the icon of the app, the day and the person                          | `HomePage` in `@tupa/app-web/home`                                                                                                                                                              | `Brand` in `packages/apple/account`, `SettingsButton`                                                  |
| Offline records, sync between devices, samples in memory                           | `@tupa/app-web/records`                                                                                                                                                                         | `TupaRecords` in [Apple app library](../../packages/apple/core). `homeZone` is there too               |
| Single things that lie among everything else of the person, such as photos         | `personal` in the description of the app, see [app.ts](../../apps/photos/web/core/app.ts)                                                                                                       | Not yet                                                                                                |
| Choose files, send them even after the page was closed, and small copies of photos | `@tupa/app-web/uploads` and `@tupa/app-web/photo/small`                                                                                                                                         | Not yet                                                                                                |
| Sign-in for all Tupa apps                                                          | `@tupa/app-web/session`                                                                                                                                                                         | `TupaAccount` in [Apple account library](../../packages/apple/account)                                 |
| First pages, sign-in page, footer                                                  | `Welcome` in `@tupa/app-web/front`                                                                                                                                                              | `Onboarding` in `packages/apple/ui`, with `SignInView` inside. A page can hold an example to try       |
| Settings, with the account, its photo, preferences for all apps and devices        | `HomePage` has the avatar. It opens `SettingsSheet`, in `@tupa/app-web/settings`                                                                                                                | `SettingsButton`, in `packages/apple/ui`. Cards of the app are `SettingsCard`                          |
| The frame around all screens                                                       | `AppFrame` in `@tupa/app-web/app`                                                                                                                                                               | `AppFrame` with an `AppSession`, in `packages/apple/ui`                                                |
| Days, time zones and how a language writes them                                    | `@tupa/app-web/time`, and `useDays` in `@tupa/app-web/i18n`                                                                                                                                     | `TupaTime` in `packages/apple/core`, with `Days` for writing them                                      |
| Forms                                                                              | `FormSheet` and `useSheets` in `@tupa/app-web/form`                                                                                                                                             | `FormSheet` in [TupaUI](../../packages/apple/controls)                                                 |
| Languages and shared texts                                                         | `@tupa/app-web/i18n`                                                                                                                                                                            | `TupaMessages`. Both read [messages](../../packages/shared/messages)                                   |
| Controls, dock, colors, font                                                       | [@tupa/controls](../../packages/web/controls)                                                                                                                                                   | [TupaUI](../../packages/apple/controls) and [TupaTokens](../../packages/shared/design/tokens)          |
| Examples on a test server                                                          | `hasSamples` and `removeSamples` of `AppInfo`. The settings show the card by themselves                                                                                                         | Not shared yet                                                                                         |
| People as small faces                                                              | `Faces` in `@tupa/app-web/parts`                                                                                                                                                                | `Faces` in `packages/apple/ui`                                                                         |
| Photos of real places behind a page                                                | `PhotoProvider`, `usePhotoPage`, `PhotoChoice` in `@tupa/app-web/photo`                                                                                                                         | `PhotoHost`, `photoPage`, `PhotoChoice` in `packages/apple/ui`                                         |
| Pictures of the person's own                                                       | `useOwnPhoto` in `@tupa/app-web/photo`                                                                                                                                                          | `OwnPhotoButton` in `packages/apple/ui`                                                                |
| Opening without a connection                                                       | `AccountProvider` keeps the files of an app in the browser after its first visit. Needs https or `localhost`. [The worker](../../packages/web/account/src/offline/worker.js) never sees records | Part of the installed app                                                                              |
| Speaking, in a language it finds out, on the device unless someone says otherwise  | `useDictation` in `@tupa/voice`, `VoiceLine` in `@tupa/app-web/voice/line`                                                                                                                      | `Dictation` in `packages/apple/ui`. It needs two usage texts in every language                         |
| A model that reads a sentence into a form                                          | `useUnderstanding` in `@tupa/assistant`, see [how](../memory/assistant.md#read-a-line-into-a-form)                                                                                              | `Understanding` in `TupaUnderstanding`. Pass it to `SettingsSheet`, which says who reads               |
| Inviting people, and joining                                                       | `@tupa/app-web/share`                                                                                                                                                                           | `InvitationSheet` and `JoinSheet` in `packages/apple/ui`                                               |
| Small living details: emoji that move, degrees with a color, the weather of a day  | `Living`, `Degrees`, `DaySky` in `@tupa/app-web/moment`                                                                                                                                         | `Living`, `Degrees`, `DaySky` in `packages/apple/ui`                                                   |
| Cities while typing, places, photo search, weather, sights, exchange rates         | `@tupa/app-web/world`, see [sources](extensions.md#places-photos-weather-and-exchange-rates)                                                                                                    | `World` in `TupaWorld`, and `PlaceSearch` in `packages/apple/ui`                                       |
| A map with signs, the way of a day, positions of things that have only a name      | `TupaMap` in `@tupa/app-web/map`, `useSpots` in `@tupa/app-web/world`                                                                                                                           | `MapCanvas` and `mapPicture` in `packages/apple/map`, a package of its own because the engine is large |
| Grain illustrations                                                                | `@tupa/app-web/scene`                                                                                                                                                                           | `SceneSlot` in TupaUI. The scenes are in [scenes](../../packages/shared/scenes)                        |

## Steps

Do them in this order. Each ends with something to look at, so a mistake shows before the next step builds on it.

1. **Fill in `APP.md`**, which the command put beside the code: the sentence for the person, [why each feature works the way it does](reasons.md), what each screen answers at a glance, its states, what moves, the surprise, and what the best app for this task or an earlier version does well. Look at those apps first, because details that nobody lists get lost. Decide what a small phone and a MacBook must show at once, and give a picture the height that is left. Then let a fresh agent [doubt the ideas](reasons.md#let-someone-doubt-it), because a wrong idea costs least before the first screen. `pnpm check:app reading` fails until every answer is there.
2. **Choose the records.** Look for a built-in type in [packages/shared/schemas](../../packages/shared/schemas) first. A type of the app's own is named `app.reading.item`, and needs no change on the server. List it in `types` in `web/core/model.ts` with the field that is its title, so that search and the assistant can find it.
3. **Choose the zones.** One zone holds one thing that people may share later, such as a trip, and its first record is the header. Then [a link brings people in](../access/zone-members.md). An app with a single list for each person uses `homeZone`, as the template does.
4. **Write the logic without screens** in `web/core`: read records into what a screen shows, and one function for each change. Test it with `memoryStore()`, and with `serverStore()` from `@tupa/app-web/records/testing`, which runs the real server code. The server is stricter.
5. **Write samples** in English and Simplified Chinese. The other languages show the English ones. They fill the first look, the tests, the screenshots, the [public demo](../operate/demo.md) and the check of the screens, so what is not in the samples is never looked at, and never shown to a visitor. Include every state of step 1: an entry without a photo, one without dates, one in the past, a long name. Replace the icon in `public/icon.svg` (keep its arch, named `arch`, because the website shows what is inside as the view from a window), its pictures for the home screen of a phone (`icon-180.png` and `icon-512.png`, in those sizes and without transparency), and the sentence in the `tupa` part of `package.json`.
6. **Write the sentence that greets** before the screens, see [below](#small-surprises).
7. **Build the screens**, one at a time. Finish each on a phone, a MacBook and a very large screen before the next one starts, and run `pnpm check:screens reading` after each. Write the [flow](../testing/flows.md) of a feature before you build it, add it to the [list](../testing/covered.md), and play it when the screen is done. A feature without a flow is not finished. Run `pnpm check:buttons reading` as well. It presses every button once and says what does nothing and what jumps. The flows of a new app fail too when something jumps to its place instead of gliding. Run `pnpm check:speed reading` as soon as the page that holds the most is there, because a slow part is easiest to replace on the day it is built.
8. **Build the iPhone app.** Keep texts, samples and tables in `shared/`, which is both a web folder and a Swift package. The Swift logic has the same tests as the web. Name the page that holds the most in `measured`, and [scroll it](../testing/speed.md#iphone) on a Mac before anyone sees it.
9. **Build the Android app** when the iPhone app is right, from the same `shared/`. See [its guide](android.md#start-another-app). `flows/parts/measured.yaml` opens the page to [scroll](../testing/speed.md#android).
10. **Check it** as described [below](#before-you-show-it): the computer, your eyes, your hands, then a [critic](../testing/critic.md) who has not seen the work. Two rounds. Hand over the films with what is still weak, because they are what the project owner checks.
11. **Leave the next app better off.** Move what a second app needs into the shared packages, turn a new mistake into a check or, if no check can see it, add it to the questions of the [critic](../testing/critic.md). When the owner points something out, look for it on every screen of every app, not only on the one that was named.

The iPhone app has the same parts: `ios` holds the screens and `shared/Core` the logic. Its icon is `icon.png` in `ios/Reading/Assets.xcassets/AppIcon.appiconset`, 1024 pixels wide and without transparency. Make it from `public/icon.svg` on a Mac. The step through JPEG removes the transparency, which the App Store refuses:

```sh
cd apps/reading
sips -s format jpeg -s formatOptions 100 -z 1024 1024 public/icon.svg --out /tmp/icon.jpg
sips -s format png /tmp/icon.jpg --out ios/Reading/Assets.xcassets/AppIcon.appiconset/icon.png
```

Build the [shared Rust core](rust-core.md#build-and-verify) before testing Swift logic on macOS or Linux. Screens need a Mac.

## Small surprises

People should notice that someone thought of them. Plan this with the app, because it needs facts, and facts need data. For each main screen, answer these before you build it:

1. What would a friend say here? Write the sentence. Trip says "Good morning from Kyoto! 👋 It’s 8:10, 9° with a few clouds 🌤️. Next up is Kiyomizu-dera at 14:00."
2. Which facts does it need, and what is left when one is missing? The sentence gets shorter. It never guesses.
3. What moves, and why? The hand waves, rain falls, a suitcase shakes the day before. Each moves once, and again when touched.
4. What is the state of joy? Everything done, the first day, the way back. Give one of them something of its own.

Write the sentences as a pure function that returns the message and its values, as [brief.ts](../../apps/trip/web/core/brief.ts) does. It can be tested, and the iPhone app says the same. The limits are in the [design language](../../packages/shared/design/language.md#small-details).

## Rules for screens

Follow the [design language](../../packages/shared/design/language.md). It is the only place for how things look, move and read. This is how an app applies it:

- Mark the text next to a picture with `data-quiet`, so that grains stay away from it.
- Decoration comes from `Ground`, `Niche` and `Trail` in `@tupa/controls`. Text sizes come from the classes `t-display` to `t-small`.
- A form asks for as little as possible and guesses the rest. Guesses can be changed.
- A list whose entries come and go stands in `Grow`, as in the template. `Card` and `Sheet` do the same by themselves.
- Pages change as described under [Change pages](../../packages/shared/design/README.md#change-pages). Put `data-page` on the words of each screen, and use `useArrival` for content that changes inside one. The picture keeps moving by itself.

## Shared Web states and settings

- Keep the account, storage error and retry action in `AppFrame`. The dock opens only when the store is usable. Route errors use `BrokenPage`. Keep recoverable field errors with the draft in `FormActions`.
- Show cached items immediately. Use `useArrived(hasContent)` or, if already reading a snapshot, `useFirstRead(snapshot, hasContent)`. Show `WaitingForRecords` until the first read settles. It waits 800 ms before announcing a slow sync. Keep real progress when available, as Photos does. An empty screen may invite creation only once the list is known. Later syncs leave that screen in place.
- `HomePage` and the `SettingsLink` route open the same `SettingsSheet`. To add rows, pass the same panel to both (`settings` and `panel` respectively). See Note and People. Keep the account, preferences, sync and sign-out in the shared sheet.
- Check with a slow first sync, a cached list offline, a storage failure followed by reload and a change of account. Open settings by avatar and by direct link. Closing either should reveal the same app home.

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

First let the computer look. It opens every screen of the built app in six sizes, light and dark, in English with a very pale photo and in Chinese without photos:

```sh
node scripts/build-web.mjs --demo
pnpm check:screens reading --pictures /tmp/reading
```

It finds what can be measured, from words that are cut off or too pale to an elastic edge and a control of the browser. `pnpm verify` runs it for every app and for the template. Text that may be cut on purpose, such as a preview of a long note, carries `data-may-cut` with a comment that says why.

Then let it [scroll every page](../testing/speed.md): `pnpm check:speed reading`. A page that drops frames is not finished, however good it looks. After any larger change, measure again and compare.

Then look through the pictures it saved, all of them, and go through the [checklist of the design language](../../packages/shared/design/language.md#before-you-show-it). A computer does not see that a screen is empty, dull or crooked. Look for these:

- The title and the main cards in full view on a MacBook, without scrolling
- Room: the picture on an empty page stands clear of the words, and every label has the same room at both ends. On the web the check finds both, and it also opens the app with nothing in it. On iPhone look yourself, also with the weather or a photo missing
- Motion: watch each moving emoji through one whole turn. It never stops, jumps or shivers on the way
- Every state: first pages, sign-in, empty, one item, many items, the longest real text, each form
- On a very large screen, lines short enough to read, and content that does not drift apart

What moves needs hands, and a picture of the end state proves nothing. Record each motion and look at single frames, with `Page.startScreencast` of Chromium on the web and `xcrun simctl io booted recordVideo` on iPhone. In a built app, on every main screen:

- Scroll slowly, fast and against both ends. Words, cards and shades stay together, and nothing appears late.
- Open and close each page, sheet and menu. Nothing jumps, and a panel that changes its height glides.
- Look at every frame of a card on its way. Its words and its glass stay together. If they part, move the card with a `Spring`, not with a CSS animation.
- Touch every control once and name what moves. A value that changes, a choice that is made and a color that turns all have a motion. If nothing moves, it is not finished.
- Leave with the pointer before a motion is over, and turn back in the middle. Nothing starts again from the beginning.
- Reload with a slow connection. The shade comes with its photo, and nothing moves when the rest arrives.

Then, with real sign-in on a disposable server:

- Dark chosen on a light system, and the other way round
- Without a connection: edit, reload, connect again
- Two tabs and a second device
- Keyboard only, and with reduced motion
- Delete something, undo it, and check that the settings still say Synced

If an earlier version of the app exists, record both and put the frames next to each other. The new one may be different, never worse, and every line under “What must not get lost” in `APP.md` is still there.

The app speaks every language of [languages.ts](../../packages/web/account/src/languages.ts), so write each text in all of them. A test names what is missing. `pnpm check:screens` looks for words that do not fit: English and Chinese in every size, the others on phones. With `--language de` it looks at German in every size. The tests of the Android app do the same with `WordsFit`. Nothing measures the iPhone app, so there build buttons from the shared styles, which keep their words on one line.

On iPhone look at every screen on the smallest and the largest phone, in light and dark, in the longest languages (German, French), and with the text size XXL of accessibility. Say in `APP.md` and in your report what you looked at and what nobody has seen yet.

Last, give the pictures and films to a [critic](../testing/critic.md).
