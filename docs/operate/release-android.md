# Release an Android app

Android apps are files on [GitHub Releases](https://github.com/Zhangdroid/tupa/releases). People download an APK and open it. [tupa.one/apps](https://tupa.one/apps) finds the newest one by itself. Trip also has a separate Google Play workflow.

One key signs every Android app of Tupa. Android installs an update only when it has the same key as the app before, so a lost key ends every app: people would have to remove it and start again. The key is on the owner's computer and in a backup, never in this repository, on GitHub, in a log or in a chat.

## Release Trip on Google Play

Push a new tag on the exact revision of `main` that passed Report. The [Play workflow](../../.github/workflows/google-play.yml) waits for that check. Use the next version, for example:

```sh
git tag trip-android-v0.9.2-test origin/main
git push origin trip-android-v0.9.2-test
# After the rehearsal succeeds, use the same commit.
git tag trip-android-v0.9.2 trip-android-v0.9.2-test
git push origin trip-android-v0.9.2
```

The rehearsal builds a release bundle and verifies the signature. It never contacts Play. The plain tag also uploads the bundle, verifies the returned version and SHA-256, validates the edit and submits it for review. A completed rollout targets everyone on the selected track after Google approves it. Check Publishing overview for any pending actions. Resolve unfinished rollouts, duplicate versions or reviews in Console before retrying. After a network failure during submission, check the track before retrying.

Each version has three numbers from 0 to 999. The runner sets `versionName` from the tag and `versionCode` to major × 1,000,000 + minor × 1,000 + patch. For example, 0.9.2 uses 9002. Only the build checkout changes. Use that same code for an APK of the same release. Creating a matching GitHub release can also create a tag, so use the existing tag for the APK.

### One-time setup

1. Complete the first release, app declarations, tester enrollment and signing setup in Play Console. Import the original app signing key using Google's PEPK and register a separate Trip upload certificate. Check the app signing fingerprint against the website.
2. Restrict the GitHub environment `google-play` to tags matching `trip-android-v*`. Store only the base64 PKCS12 upload keystore as `TRIP_UPLOAD_P12` and its password as `TRIP_UPLOAD_PASSWORD`. Use alias `trip-upload`. After a key reset, update the public fingerprint in [the signer](../../scripts/release/sign-play.sh). Keep the shared app signing key off GitHub.
3. Enable the [Play Developer API](https://developers.google.com/android-publisher/getting_started) and IAM Credentials API. Grant a dedicated service account access only to Trip in Play Console, with app visibility and the intended release permissions. Configure [Workload Identity Federation](https://github.com/google-github-actions/auth) for the repository ID, owner ID, tag prefix, workflow and environment. Give that identity only the service account's Workload Identity User role. Set environment variables `PLAY_PROVIDER` (full provider resource name) and `PLAY_SERVICE_ACCOUNT` (email). No Google service account key is needed.
4. Set `PLAY_TRACK` to `alpha` for the default closed test. Verify the track in Console. Switch to `production` only after Google grants production access and the next tag should reach all users. Keep unrelated changes out of Publishing overview before submitting.

## Make the standalone APK

1. Choose a higher `versionCode` (use the Play formula above for Trip) and set `versionName` in `apps/<app>/android/app/build.gradle.kts`. Set the [Android stage](../build/new-app.md#app-structure-and-release-checks) and run `pnpm check:release trip android`. Push to `main`. The workflow requires Report to pass the release job for that exact commit.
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

Make a release on the commit you built. For Trip, reuse the existing Play tag with `--verify-tag`. The tag is the folder in `apps`, then `-android-v` and the version. The website reads it from there, so keep this form.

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
