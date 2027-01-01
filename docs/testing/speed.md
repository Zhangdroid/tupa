# Keep up with the screen

A page that sticks while it scrolls feels broken, however good it looks. So speed is measured for every new app and after every larger change, and first on the page that holds the most: the one with a photo behind it, glass, things that move by themselves and many entries.

A screen shows 60 or 120 frames a second. That leaves 16.7 or 8.3 milliseconds for each. The app has to be ready within that time, and so does the graphics chip after it. A frame that is late is dropped.

## Web

```sh
node scripts/build-web.mjs --demo
pnpm check:speed                          # every app
pnpm check:speed reading                  # one of them
pnpm check:speed trip --pages view=plan   # some of its pages
```

It follows the links from the first screen, so a new page is measured by itself. Each kind of page is scrolled on a phone and on a laptop. Then it opens the next page and the settings. `pnpm verify` runs it for every app that a change can touch. These are the limits:

| Column  | What it says                                                           | At most |
| ------- | ---------------------------------------------------------------------- | ------- |
| `usual` | Half of all frames are ready within this time                          | 8.3 ms  |
| `slow`  | Nine of ten are                                                        | 12 ms   |
| `fills` | How often one frame fills the screen, all layers of glass and pictures | 45      |
| `opens` | How long the page answers nothing while something opens                | 150 ms  |

The times are those of one computer. Every other one first lays out the same list and is compared by it, so a slow or busy computer gives nearly the same result. When a page is over a limit, measure the version before as well: a page that went from 2 to 7 passes and still got three times slower.

## iPhone

On a Mac with Xcode, and nothing else that needs its processor:

```sh
node scripts/verify/speed-phone.mjs ios reading
```

It builds the app as for the store, but with [Measure.swift](../../packages/apple/app-ui/Sources/TupaAppUI/Measure.swift), which no other build contains. The app opens its samples in a simulator of its own, scrolls each page that it names in `measured` and writes down every frame. Name the page that holds the most there. The limits are 10 ms of waiting in each second (`late`), which [Apple calls good](https://developer.apple.com/documentation/xcode/understanding-hitches-in-your-app), and an app that is busy for 8.3 ms in half of all frames and for 16 ms in all but one of a hundred. After the page has come to rest no frame may take 35 ms (`rest`), because work that was put off comes then. It measures twice and takes the better run, but the worse one for `rest`: such a stall does not come every time. So one good result does not rule it out.

When it fails, leave out one part after the other, such as the glass, the sky or the emoji that move, and measure again. What helps most is the cause. In Trip it was a small emoji: it moved by its position in the layout, so its whole card was measured again in each frame. Move things with `offset`, `rotationEffect` or `scaleEffect`, never by a value that the layout reads.

## Android

The workflow [Phones](../../.github/workflows/phones.yml) scrolls the page that `flows/parts/measured.yaml` opens. By hand, with the app on an emulator or a phone:

```sh
node scripts/verify/speed-phone.mjs android reading emulator-5554
```

A finger drags the page slowly, and only frames with the finger on it count. The app may be busy for 4 ms in half of them and for 8 ms in nine of ten, because the computers of GitHub are faster than most phones.

## When a check changes

A speed check that finds nothing looks like a fast app. After any change to one of these scripts, put a pause of 12 ms into what a page does while it scrolls, and see it fail.

## What this cannot see

**A simulator is not an old phone.** Choosing an older model changes the size of its screen, not its speed: it runs on the chip of the computer. So these checks find an app that has too much to do in a frame, which is slow on every phone and worst on an old one. They do not find:

- a graphics chip that cannot keep up, for example with much glass over a photo
- 120 frames a second. A simulator shows 60, so a page can pass here and still drop frames on an iPhone Pro
- a phone that is hot, saves its battery or has little memory

Only a real phone shows that. Before a release that changes a complex page, and at least once for a new app:

1. Take the weakest phone at hand, and one with 120 frames a second. Turn off the low power mode.
2. Connect it to a Mac and record the page while you scroll it with Animation Hitches in Instruments, in a Release build. It says for each late frame whether the app or the drawing was late.
3. After the release open Hitches in the Organizer of Xcode. It shows what people's own phones report, and the filter at the top shows it for each model. A new app has too few people for that at first.

Say in `APP.md` and in your report which phones were tried, and which were not.
