# Play a feature and film it

A flow is a feature written as the steps of a person: what they touch, what they type and what they must see. A computer plays it from beginning to end. A film of it lets someone accept the feature without trying it.

Flows are in `apps/<app>/flows`, in the YAML format of [Maestro](https://docs.maestro.dev). Playwright plays them in a browser, Maestro on the iPhone simulator and on Android, all from the same file. The tags `server` and `web` mark those that only the browser can play, `no-ios` and `no-android` those that an app cannot do yet. Say in a comment what it lacks. The browser is as large as a phone, and with the tag `wide` as a window on a computer with a mouse.

```sh
node scripts/build-web.mjs --demo
pnpm check:flows                              # every flow. pnpm verify does this too
pnpm check:flows trip/new-trip --film /tmp/films
node scripts/verify/film.mjs /tmp/films/trip-new-trip
```

The last command needs ffmpeg. It writes `film.mp4`, with the steps in words beside the screen and long waits sped up, and `sheet.jpg`, the end of every step in one picture. `--words zh.json` translates the steps in the film.

## Write a flow

Write it before the feature and add it to the [list](covered.md). A feature without a flow is not finished. Whoever builds the feature may not soften the flow to make it pass.

- Give every step that a person would notice a `label`. The labels are the words of the film and must make sense without the YAML. Typing belongs to the step before and needs none.
- Name things as they are written on the screen. The web and the iPhone share their texts, so one name works on both. A name that only a test can find often means that a screen reader cannot find it either.
- End with what must be true, such as an amount or a new line in a list, and check numbers that the app worked out.
- A flow has to pass at every hour, because the trip of the examples is always under way and shows what comes next. `--clock 2026-12-23T16:00Z` plays it at another time, and `pnpm verify` plays changed flows once more half a day later.
- Where the day of the month matters, as in Money, take a tag such as `on-2026-12-18`: the browser then plays the flow on that day, at the present hour. On the first of a month there is nothing to compare yet, and the examples of last month have another name.
- Include one mistake that people make, such as saving an empty form.
- If a feature asks for something that a person or the browser can refuse, such as the microphone, write one flow for yes and one for no. Both must say on the screen what goes on.
- A step for one platform goes into `runFlow` with `when: platform: Web`, `iOS` or `Android`. For both phones write `when: true: ${maestro.platform != 'web'}`.
- A phone taps only what is on the screen, the browser scrolls there by itself. Put `scrollUntilVisible` before a tap that may lie further down. Leave out `centerElement`: on Android it scrolls past what it has found.
- Keep a flow under 20 steps. Ten good flows for an app are better than fifty. Rules with many cases belong into unit tests.

## A flow that needs a server

A flow plays in the [public demo](../operate/demo.md), which runs its own server in the browser, full of examples. What needs an empty server, a second person or a second device takes `tags: [server]` in the head of the flow. The player then starts a new Tupa server for this flow, with one account and nothing in it, and signs in before the film begins. Build it first with `pnpm build` and `pnpm build:web`. With the tag `slow` every answer of that server comes a second and a half later. The tag `server-model` adds a stand-in for the small model of a server on Cloudflare.

`addMedia` puts files at hand, with paths beside the flow. A phone puts them into its photo library. In a browser the next choice of files takes them.

With the further tag `signed-out` nobody has signed in yet, and `${EMAIL}` and `${PASSWORD}` belong to the account. With `no-owner` the server has no account, and `${SETUP_LINK}` is what its installation prints. `${CONNECT_LINK}` is where an assistant asks for access; [assistant.mjs](../../scripts/verify/assistant.mjs) plays the assistant and says on its page what it may use.

A flow with two people starts as Dana. `clearState` then hands over to someone with a phone of their own and no account, and `openLink: ${maestro.copiedText}` opens what Dana copied, as in [invite.yaml](../../apps/trip/flows/invite.yaml). `launchApp` with `clearState` is another phone of Dana. `${SERVER}` is the address of the server, for a flow of Home that begins in another app, and `${maestro.copiedText.split('\n')[0]}` is the first line of what was copied.

## What the player notices by itself

- A touch after which nothing changes for 2.5 seconds fails: no word, no state that a screen reader hears, no other address, no new place of the cursor. `retryTapIfNoChange: false` allows it, for example for a short touch on a button that has to be held.
- A part that jumps to its new place instead of gliding fails, in every app. Only the words in a sheet that someone is writing on may: they stand where the cursor puts them.
- An error in the console, a page that fails and an answer 500 of the server fail.
- The built files come with the headers of a real server, because the code of the server sends them.
- A test browser has no speech recognition and cannot share, and a feature hides itself where its ability is missing. [abilities.mjs](../../scripts/verify/abilities.mjs) stands in for these. When you use a new ability of the browser, add it there first.

```yaml
- launchApp:
    permissions:
      microphone: allow # or deny. Without it the question stays open
      notifications: allow # without it they are refused
    arguments:
      hear: Dinner with Mia tomorrow at 7
      speech: download # or ready, stuck, missing
      voice: zh # a recording for the model that tells the language
      breaks: New trip # the button after which the app fails
      aloud: en # a voice that reads aloud, without a sound
      speaks: zh # recognizers for other languages hear nonsense
```

After a failure the player names a picture of the screen at that moment.

## Commands

The browser knows `launchApp`, `tapOn`, `doubleTapOn`, `longPressOn`, `inputText`, `eraseText`, `pressKey`, `back`, `setAirplaneMode`, `clearState`, `openLink`, `addMedia`, `assertVisible`, `assertNotVisible`, `scrollUntilVisible` and `runFlow`. `launchApp` with `clearState` later in a flow is another phone of the same person, `clearState` alone is the phone of someone else. Another command fails with its name; add it to [flows.mjs](../../scripts/verify/flows.mjs).

## Play it on a phone

The iPhone and Android apps look different from the web, so they are played too. The workflow [Phones](../../.github/workflows/phones.yml) starts a simulator and an emulator on GitHub, plays the flows of Trip and shows the films on [dev.tupa.one](dev-site.md), each under its platform. It takes over an hour, so it runs at night and when its player changes, and never holds up a release. Start it by hand, for all flows or for some:

```sh
gh workflow run phones.yml -f flows="trip/new-trip trip/weather"
```

A flow that fails prints the words that were on the screen. Its picture is in the results of the run.

When the flows have ended, Phones starts [Phone screens](../../.github/workflows/phone-screens.yml) for the apps it built or found in the cache on this attempt. If no Mac picked up the build, Android screenshots can still run. A later retry can supply the missing iPhone app. A requested build must match the exact cache key for the commit. It goes to every kind of screen once in light and once in dark colors, and dev.tupa.one shows the pictures under Screens. Where it goes is in `flows/parts/screens.yaml` of the app: add a new kind of screen there. If it does not get to the end, the site keeps the pictures from before.

On your own computer it needs Java 17 or later, [Maestro](https://docs.maestro.dev), a running simulator or emulator, and the app on it:

```sh
node scripts/verify/phone-flows.mjs ios <udid> /tmp/phone trip/new-trip   # or: android emulator-5554
node scripts/verify/phone-flows.mjs films /tmp/phone /tmp/films           # needs ffmpeg
node scripts/verify/phone-flows.mjs screens ios <udid> /tmp/screens       # then pnpm report --screens /tmp/screens
```

Run one simulator at a time. A flow takes one to four minutes on a Mac, because Maestro waits for the screen to stand still after each step. Maestro cannot play on an iPhone itself, so touch, speed and signing in with a real account still need a hand.

## Look at the film

A flow only checks what it names. A button without its word still passes, so look at `sheet.jpg` after every run, and at single frames of what moves. Say what you saw, step by step, and what no flow covers.

A computer without a graphics card draws a few frames a second. Its film shows what happens, not how smoothly. With `--plain` it leaves out the drawn backgrounds and glass and takes a fraction of the time.
