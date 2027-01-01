# Release an Android app

Android apps are files on [GitHub Releases](https://github.com/Zhangdroid/tupa/releases). People download an APK and open it. [tupa.one/apps](https://tupa.one/apps) finds the newest one by itself. The apps share a separate Google Play workflow.

One key signs every Android app of Tupa. Android installs an update only when it has the same key as the app before, so a lost key ends every app: people would have to remove it and start again. The key is on the owner's computer and in a backup, never in this repository, on GitHub, in a log or in a chat.

## Release an app on Google Play

Push a new `<app>-android-vX.Y.Z` tag on the exact revision of `main` that passed Report. The [Play workflow](../../.github/workflows/google-play.yml) waits for that check. Use the folder name from `apps/`. For example, for the next Trip version, choose a tag that does not already exist:

```sh
git tag trip-android-v0.9.3-test origin/main
git push origin trip-android-v0.9.3-test
# After the rehearsal succeeds, use the same commit.
git tag trip-android-v0.9.3 trip-android-v0.9.3-test
git push origin trip-android-v0.9.3
```

The workflow checks the Android release stage and package name against the repository and serializes submissions for each app separately. The rehearsal builds a release bundle and verifies the signature. It never contacts Play. The plain tag also uploads the bundle, verifies the returned version and SHA-256, validates the edit and submits it for review. A completed rollout targets everyone on the selected track after Google approves it. Check Publishing overview for any pending actions. Resolve unfinished rollouts, duplicate versions or reviews in Console before retrying. After a network failure during submission, check the track before retrying.

Each version has three numbers from 0 to 999. The runner sets `versionName` from the tag and `versionCode` to major × 1,000,000 + minor × 1,000 + patch. For example, 0.9.2 uses 9002. Only the build checkout changes. Use that same code for an APK of the same release. Creating a matching GitHub release can also create a tag, so use the existing tag for the APK.

### Shared setup

All Android apps use one GitHub environment, one upload key and one Google service account. The names of the original Google resources and the alias of the upload key can still contain the first app's name.

1. Limit the GitHub environment `google-play` to tags matching `*-android-v*`. Only trusted maintainers should be able to push matching tags. Store the base64 PKCS12 upload keystore as `PLAY_UPLOAD_P12` and its password as `PLAY_UPLOAD_PASSWORD` in environment secrets. Set the environment variable `PLAY_UPLOAD_ALIAS` to the alias in that keystore. The [signer](../../scripts/release/sign-play.sh) checks the public certificate fingerprint. Keep the app signing key off GitHub.
2. Enable the [Play Developer API](https://developers.google.com/android-publisher/getting_started) and IAM Credentials API. Configure [Workload Identity Federation](https://github.com/google-github-actions/auth) for the repository ID and owner ID, push event, Android version tags without the test suffix, exact Play workflow and environment. Grant that identity Workload Identity User on the publisher service account. Set `PLAY_PROVIDER` to the provider resource name and `PLAY_SERVICE_ACCOUNT` to the email. No service account key is needed.
3. Keep `PLAY_TRACKS` in the same GitHub environment. Its JSON maps app folders to Play tracks. For example, `{"trip":"alpha"}` sends Trip to closed testing and blocks submissions for every other app. There is no default. Change only the intended entry to `production` after Google grants access and the next tag should reach all users.

### Add an app

1. Complete the first release, declarations, store listing and required testing in Play Console. Use the same app signing key as the standalone APK and verify its fingerprint against the website. For another Tupa app, select the existing Tupa signing key in Play Console. Register the shared **upload** certificate for this app too and verify the fingerprint before releasing. A shared upload key reset must be coordinated across every app that uses it.
2. Give the existing publisher service account visibility and the required release permissions for this app in Play Console. Keep other apps' permissions unchanged.
3. Set the Android stage in `apps/<app>/store/release.json` and run `pnpm check:release <app> android`. Rehearse on a checked commit with the test suffix. Add the app to `PLAY_TRACKS` with the intended track before pushing a real version tag. For example, `{"trip":"alpha","money":"alpha"}` enables closed testing for both once they have Android builds. Keep unrelated changes out of Publishing overview.

## Make the standalone APK

1. Choose a higher `versionCode` (use the Play formula above for Play releases) and set `versionName` in `apps/<app>/android/app/build.gradle.kts`. Set the [Android stage](../build/new-app.md#app-structure-and-release-checks) and run `pnpm check:release trip android`. Push to `main`. The workflow requires Report to pass the release job for that exact commit.
2. Run the workflow [Android](../../.github/workflows/android.yml) on `main` and fetch what it made:

```sh
gh workflow run android.yml -f app=trip
gh run download <run> -n trip-android
```

`unsigned.apk` works on every phone with Android 11 or later. The key never goes to GitHub, so the file comes without a signature. `./gradlew :app:assembleRelease` in `apps/trip/android` builds the same on your computer.

3. Sign it on the computer that has the key. `apksigner` comes with the build tools of Android. Take the password from where it is kept and pass it in the environment, so that it never appears in a command:

```sh
apksigner sign --ks <key>.p12 --ks-key-alias tupa --ks-pass env:TUPA_ANDROID_PASSWORD \
  --min-sdk-version 30 --out tupa-trip-0.9.0.apk unsigned.apk
apksigner verify --print-certs tupa-trip-0.9.0.apk
```

The SHA-256 it prints must be the one in [assetlinks.json](../../services/site/public/.well-known/assetlinks.json).

## Try exactly this file

Install the signed file in an emulator, not the build that was tested before. Sign in to a server, open a trip, add something, close the app and open it again. From the second version on, install it over the one before with `adb install -r`, and check that the sign-in and changes made without a connection are still there.

## Publish it

Make a release on the commit you built. For apps on Play, reuse the existing Play tag with `--verify-tag`. The tag is the folder in `apps`, then `-android-v` and the version. The website reads it from there, so keep this form.

```sh
gh release create trip-android-v0.9.0 tupa-trip-0.9.0.apk mapping.txt.gz --prerelease \
  --target <commit> --title "Trip for Android 0.9.0 (beta)" --notes-file notes.md
```

`mapping.txt.gz` comes from the same run. With it, a [report of a crash](problems.md) leads to the right line.

A prerelease shows as a beta on the website. The notes say which Android it needs, how to install it, that it needs a server of one's own, what was not tried, and the SHA-256 of the file. Then run the workflow App status, or wait an hour.

## Links that open the app

Android opens `https://tupa.one/i` in Trip because [assetlinks.json](../../services/site/public/.well-known/assetlinks.json) names the app and its certificate. A second app with links of its own needs an entry there. The certificate is public, only the key is secret.

## Google

Since September 2026 Google asks developers to prove who they are, first for some stores in four countries. A file from GitHub [is not affected yet](https://developer.android.com/developer-verification/guides/faq). Google plans to ask it everywhere in 2027. An app that is not registered by then installs only after a detour in the settings that takes a day. Registering is possible before that.

Google Play [accepts this key](https://support.google.com/googleplay/android-developer/answer/9842756) for a new app. With the same key and the same ID, an app from the store can update the one from GitHub.
