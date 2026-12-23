# Put an app in the App Store

Every Tupa app looks the same in the store: a plain page, a few words, and a phone that stands on the wall of the house. The light is on in the first picture. This guide makes those pictures and lists what App Review asks of an app that needs its owner's server.

## Make the pictures

1. Write the words in `apps/<app>/store/pictures.json`. [Trip](../../apps/trip/store/pictures.json) is the example. Give each picture two short lines and put the main words between asterisks. Say only what the app does today.
2. Open the app in the simulator of a large iPhone with its samples. Set the status bar with `xcrun simctl status_bar booted override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3`.
3. Take each screen with `xcrun simctl io booted screenshot` and save it as `<captures>/<language>/<name>.png`. Do not add a frame. Wait for photos to load.
4. Run the template on a Mac, because Japanese, Korean and Traditional Chinese use the font of the system:

```sh
node design/store/render.mjs apps/trip/store/pictures.json --captures <captures> --out <folder>
```

It writes 1320 × 2868 pixels for each language. App Store Connect scales them down for smaller phones. The longest line of a language sets the size of its words, so shorten that line if the words look small. Look at every picture before you upload it.

## Before a review

- The app links `https://tupa.one/privacy` in its settings and can delete an account. The shared settings do both.
- Samples open without an account. Say where in the notes for the reviewer.
- The reviewer signs in at [review.tupa.one](../operate/release.md), which holds invented records. Renew them right before the submission. The password goes only into App Store Connect.
- Explain why the app asks for a server: people keep their data on one they own.
- Build with the SDK that Apple [requires](https://developer.apple.com/news/upcoming-requirements/) and raise the build number.
