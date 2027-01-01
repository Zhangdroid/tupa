# Work on the Android apps

Android apps are native: Kotlin and Jetpack Compose, for Android 11 and later. They share records, sign-in, texts and controls, as the iPhone apps do, and follow the habits of Android, such as the back gesture that shows the page behind.

| Module         | Folder                                                       | What it holds                                                                               |
| -------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `:tupa-core`   | [packages/app-android/core](../../packages/app-android/core) | Offline records, sync, account, texts, days, weather and rates. Kotlin and Rust, no Android |
| `:tupa-ui`     | [packages/app-android/ui](../../packages/app-android/ui)     | `AppFrame` and `AppSession`, sign-in, avatar, settings, invitations, photos and motion      |
| `:tupa-map`    | [packages/app-android/map](../../packages/app-android/map)   | A map in the style of Tupa, with MapLibre. Only apps that show a map take it                |
| `:tupa-design` | [design/android](../../design/android)                       | Theme, font, icons, controls and motion, over the shared tokens                             |
| `:trip-core`   | [apps/trip/android/core](../../apps/trip/android/core)       | What a trip is, as in `src/core` on the web. Plain Kotlin                                   |
| `:app`         | [apps/trip/android/app](../../apps/trip/android/app)         | The screens of Trip                                                                         |

[libs.versions.toml](../../packages/app-android/libs.versions.toml) holds the versions for every app.

## What works so far

All of Trip. Speech needs Android 13 and a phone that recognizes one of the languages of the person by itself, or there is no microphone in the form. Nobody has tried it with a real voice yet: the tests use a stand-in for the recognizer.

An invitation opens the app with `tupa-trip://join`. The page `/join` offers this on a phone. Where the Android app is missing, it leads to tupa.one/apps.

A link with a trip in it, `https://tupa.one/i#…`, opens a preview. It can also be pasted into the line behind the plus. A tapped link opens the app when it was [signed for release](../operate/release-android.md). A build of your own has another key, so there Android opens the browser, unless you choose Trip for these links in the settings of the phone.

The map needs the engine of MapLibre, which exists on a phone and an emulator only. In the tests the signs lie on plain paper.

## Start another app

`pnpm new-app` writes one, in `android/` beside `ios/`: first pages, sign-in, a list, a form, settings, samples and tests. It works at once. Android allows no hyphens in names, so `daily-notes` is `one.tupa.dailynotes` there, and its records keep the names of the web. Replace the icon in `app/src/main/res/drawable`, which is `icon_arch.xml` in color and `icon_outline.xml` in one color.

| Need                                                       | From `:tupa-ui` and `:tupa-design`                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------- |
| The frame, records of whoever is signed in, samples        | `AppFrame`, `AppSession`, `AppInfo`                                 |
| First pages, then the sign-in and the scanner              | `Onboarding`                                                        |
| The mark, the avatar, all settings                         | `Brand`, `AccountButton`, `SettingsSheet`                           |
| Words, days and hours in the language of the person        | `LocalSpeech`                                                       |
| Forms, sheets, the plus, a notice with Undo                | `FormSheet`, `FormGroup`, `DayRow`, `Sheet`, `Plus`, `LocalNotices` |
| Cities, places, photos, weather, sights, rates and flights | `World`, in `LocalOpen.current.world`                               |
| Inviting people, and joining                               | `InvitationSheet`, `JoinSheet`                                      |
| A model that reads a line into a form                      | `Understanding`, in `LocalOpen.current.understanding`               |
| Speaking instead of typing                                 | `rememberDictation`, `MicrophoneButton`                             |
| A map                                                      | `TupaMap`, in `:tupa-map`                                           |

A page over a photo stands inside `OnPhoto`. Several pages use Navigation 3, as [Screens.kt](../../apps/trip/android/app/src/main/kotlin/one/tupa/trip/Screens.kt) does.

## Build and test

Set up the [Rust targets](rust-core.md#build-and-verify). Install JDK 21 and the Android SDK with the platform 37.1. Android Studio brings both. Then open `apps/trip/android`, or:

```sh
cd apps/trip/android
echo "sdk.dir=/path/to/android-sdk" > local.properties # or set ANDROID_HOME
./gradlew test lintDebug
```

`pnpm verify` runs the same when a change touches Android.

`WordsFit` in [testing](../../packages/app-android/testing) looks at each page that a test opens, and the test fails when a short button takes two lines, a word comes apart or is cut off.

The tests open every page with samples, light and dark, in three languages and two sizes, without an emulator. They leave the pictures in `app/build/screens`: look at them before you show the work.

## Film a feature

[FilmTest](../../apps/trip/android/app/src/test/kotlin/one/tupa/trip/FilmTest.kt) signs in to a real server and moves the clock frame by frame, so the film is smooth on any computer. Use a [disposable server](../testing/flows.md), because it adds the sample trips to that account.

```sh
export TUPA_FILM_SERVER=http://localhost:8787 TUPA_FILM_EMAIL=… TUPA_FILM_PASSWORD=…
./gradlew :app:testDebugUnitTest --tests '*FilmTest'
node ../../../scripts/verify/film.mjs app/build/screens/film
```

It draws the real screens but not the keyboard, the system bars or a real key store. Try sign-in and the back gesture on an emulator too.

## Try it on an emulator

```sh
./gradlew :app:assemblePreview
adb install -r app/build/outputs/apk/preview/app-preview.apk
```

The `preview` build is as fast as a release and signed with the debug key, so it is not for a store. To sign in to a server on the same computer, run `adb reverse tcp:8787 tcp:8787` and enter `http://localhost:8787`. Every other address needs https.
