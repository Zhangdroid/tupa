# Work on the Android apps

Android apps are native: Kotlin and Jetpack Compose, for Android 11 and later. They share records, sign-in, texts and controls, as the iPhone apps do, and follow the habits of Android, such as the back gesture that shows the page behind.

| Module         | Folder                                                       | What it holds                                                                            |
| -------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `:tupa-core`   | [packages/app-android/core](../../packages/app-android/core) | Offline records, sync, account, texts, days, weather and rates. Plain Kotlin, no Android |
| `:tupa-ui`     | [packages/app-android/ui](../../packages/app-android/ui)     | `AppFrame` and `AppSession`, sign-in, avatar, settings, invitations, photos and motion   |
| `:tupa-map`    | [packages/app-android/map](../../packages/app-android/map)   | A map in the style of Tupa, with MapLibre. Only apps that show a map take it             |
| `:tupa-design` | [design/android](../../design/android)                       | Theme, font, icons, controls and motion, over the shared tokens                          |
| `:trip-core`   | [apps/trip/android/core](../../apps/trip/android/core)       | What a trip is, as in `src/core` on the web. Plain Kotlin                                |
| `:app`         | [apps/trip/android/app](../../apps/trip/android/app)         | The screens of Trip                                                                      |

[libs.versions.toml](../../packages/app-android/libs.versions.toml) holds the versions for every app.

## What works so far

All of Trip except speech, a model that reads along, exact weather for days beyond the forecast, "People on this server" for administrators, and links and files that carry a trip. `pnpm new-app` does not make an Android app yet.

An invitation opens the app with `tupa-trip://join`. The page `/join` offers this on an iPhone only, until people can install the Android app.

The map needs the engine of MapLibre, which exists on a phone and an emulator only. In the tests the signs lie on plain paper.

## Build and test

Install JDK 21 and the Android SDK with the platform 37.1. Android Studio brings both. Then open `apps/trip/android`, or:

```sh
cd apps/trip/android
echo "sdk.dir=/path/to/android-sdk" > local.properties # or set ANDROID_HOME
./gradlew test lintDebug
```

`pnpm verify` runs the same when a change touches Android.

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
