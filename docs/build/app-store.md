# Put an app in the App Store

Every Tupa app looks the same in the store: a plain page, a few words, and a phone that stands on the wall of the house. The light is on in the first picture. This guide makes those pictures and lists what App Review asks of an app that needs its owner's server.

From the second version on, [a tag releases the app](../operate/release-iphone.md). The steps below are for the first version, for new pictures, and for a release by hand.

## Make the pictures

1. Write the words in `apps/<app>/store/pictures.json`. [Trip](../../apps/trip/store/pictures.json) is the example. Give each picture two short lines and put the main words between asterisks. Say only what the app does today.
2. Open the app in the simulator of a large iPhone with its samples. Set the status bar with `xcrun simctl status_bar booted override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3`.
3. Take each screen with `xcrun simctl io booted screenshot` and save it as `<captures>/<language>/<name>.png`. Do not add a frame. Wait for photos to load.
4. Run the template on a Mac, because Japanese, Korean and Traditional Chinese use the font of the system:

```sh
node scripts/release/store/render.mjs apps/trip/store/pictures.json --captures <captures> --out <folder>
```

It writes 1320 × 2868 pixels for each language. App Store Connect scales them down for smaller phones. The longest line of a language sets the size of its words, so shorten that line if the words look small. Look at every picture before you upload it.

## Before a review

- The app links `https://tupa.one/privacy` in its settings and can delete an account. The shared settings do both.
- Samples open without an account. Say where in the notes for the reviewer.
- The reviewer signs in at [review.tupa.one](../operate/release.md), which holds invented records. Renew them right before the submission. The main app has a reviewer of its own. The password goes only into App Store Connect.
- Explain why the app asks for a server: people keep their data on one they own.
- Build with the SDK that Apple [requires](https://developer.apple.com/news/upcoming-requirements/) and raise the build number.

## Fill in the store page and submit

The texts of each language are in `apps/<app>/store/texts`, named after the languages of the store, and the notes for the reviewer in `apps/<app>/store/review-notes.txt`. Keep the reviewer's account out of both.

Make a team key with the role App Manager under Users and Access, Integrations in [App Store Connect](https://appstoreconnect.apple.com/access/integrations/api). Keep the file outside the repository and set `TUPA_ASC_KEY` to its path, `TUPA_ASC_KEY_ID` and `TUPA_ASC_ISSUER`. Then:

```sh
node scripts/ops/app-store.mjs status one.tupa.trip
node scripts/ops/app-store.mjs fill one.tupa.trip --store apps/trip/store --version 2.0 --pictures <folder> --reviewer ~/.tupa/review.json
node scripts/ops/app-store.mjs submit one.tupa.trip --version 2.0 --build 20
```

`fill` checks the length of every text before it changes anything, and never touches a version that is live or in review. Upload the build from Xcode, wait until `status` shows it as `VALID`, then run `submit`. An approved version waits until a person releases it.

## The first version of an app

- Apple lets nobody make an app through the API. Register the bundle ID, then make the app on the website. The name must be free in the whole store, so it can differ from the name under the icon.
- Publish the privacy answers on the website too. The owner of the account confirms that they are true.
- Set the category, the age rating, the content rights, the price and the countries on the website or through the API.
- Leave out `## What's new` in the texts, because the store refuses it, and pass `--contact-from` with the bundle ID of another app to take over the contact for App Review.

## Show the review on the website

[tupa.one/apps](https://tupa.one/apps) names the version for sale from the public search of the App Store, and says that a newer one in the repository is on its way. To show that Apple is reviewing it, the workflow [App status](../../.github/workflows/app-status.yml) needs a key of its own. Both are read when that workflow runs: after every push to `main`, by GitHub's timer, which can skip hours, and by hand, which is worth it right after a release. The key:

1. Make a team key in [App Store Connect](https://appstoreconnect.apple.com/access/integrations/api) with the role Developer, which cannot submit an app. Never use the key that releases apps.
2. In the settings of the repository, open Environments, choose `app-status` and allow only the branch `main`.
3. Add the secrets `TUPA_ASC_KEY` (the text of the .p8 file), `TUPA_ASC_KEY_ID` and `TUPA_ASC_ISSUER`.

Only the version and one of four steps go public: on its way, waiting, in review and approved. A refused version is on its way, and the reason stays in App Store Connect.
