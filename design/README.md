# Design base

Shared tokens and basic controls for Tupa apps. Every platform is written natively (web, iOS and Android). They share the tokens, so the apps feel alike without being identical to the pixel.

```text
tokens/
  tokens.json   The only file to edit: colors, sizes, radii and springs
  build.ts      Writes tokens/generated for CSS, TypeScript, Swift and Kotlin
icons/
  draw.py       The drawings of all interface icons, and the script that writes generated/
  generated/    SVG files, and code for the web, Swift and Kotlin
fonts/          WenYuan Rounded SC as web files, its license and the script that makes them
brand/          App icons: Tupa (light and dark) and Trip
web/            The package @tupa/controls: React controls and the WebGL glass renderer
preview/        A TanStack Start app that shows every control in English, with a Chinese translation
```

| Platform | Tokens    | Controls    |
| -------- | --------- | ----------- |
| Web      | Ready     | Ready       |
| iOS      | Generated | Not started |
| Android  | Generated | Not started |

The Swift and Kotlin files have not been compiled in an app yet.

## Run the preview

```sh
pnpm install
pnpm design:preview
```

Open the address it prints. After changing `tokens.json`, run `pnpm design:tokens`. A test fails when the generated files are out of date.

## Decisions

Made by the project owner on 2026-12-21.

| Topic           | Decision                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platforms       | iOS, Android and web, each written natively. Tokens are shared. Controls match closely, not to the pixel.                                                                              |
| Color           | Black and white, each with a little color. No theme color in the controls, and no red as an accent.                                                                                    |
| Web             | React and TypeScript, with TanStack Start, which deploys to Cloudflare Workers.                                                                                                        |
| Language        | English is the default everywhere. Chinese and other languages are translations.                                                                                                       |
| Background      | One plain color, `page` in the tokens, on every screen of every app. No waves, gradients or patterns. Particle scenes have a transparent background, so the grains sit directly on it. |
| Font            | WenYuan Rounded SC for Chinese and English.                                                                                                                                            |
| Icons           | The Tupa icon is a lit door in an arch. Trip keeps its arch. Design the icon of any other app when that app is built.                                                                  |
| Interface icons | A solid shape with one lit opening, like the door in the Tupa icon. Plain controls are lines without light.                                                                            |
| Illustrations   | Fine glowing grain with small and large particles, and scenes that morph into each other between pages. Every app shares this style. The final grain size is still being tried out.    |

## Principles

- **Quiet at rest.** Cards and buttons are matte. Cards are separated by a soft shadow, with no edge line. Only surfaces that float over content (toolbar, menu, sheet, toast) and a selection in motion are glass.
- **Black and white, with a little color in both.** Black is a deep green ink and white is warm, never `#000` or `#fff`. The controls have no theme color: on and selected also use the ink. An app that needs its own color can set one with `setAccent()`.
- **Readable in both modes.** A test checks every text color on every surface at 4.5:1, and the parts of a control that show its state at 3:1. To let a person choose light or dark, call `setScheme()`. It sets `data-theme` on the page, and never `color-scheme` inline, because built CSS does not follow that.
- **Motion explains the change.** The leading edge arrives first and the trailing edge follows. Springs keep their velocity when interrupted. Controls that people use all day move the least.
- **Nothing jumps.** Selecting, loading or showing an error never reflows the neighbors.

## Font

[WenYuan Rounded SC](https://github.com/takushun-wu/wenyuanfonts) (文渊圆体) is free for commercial use under the [SIL Open Font License 1.1](fonts/LICENSE.md). It is one variable font with weights from 100 to 900 and real italics for Latin on the `ital` axis. Use the class `t-italic` on the web, because `font-style: italic` slants Chinese too.

- **Web:** `fonts/fonts.css` splits the font into three files (4.8 MB in total), and a browser downloads only the files whose characters are on the page. Together they cover Latin, Greek, Cyrillic, Japanese kana and the 6,763 characters of GB 2312. Other characters use the system font.
- **iOS and Android:** bundle the original `vf/WenYuanRoundedSCVF.otf` (28 MB) or `.ttf` (47 MB). The author allows a smaller file to keep the name only as a web font, so a smaller file inside an app has to be renamed.
- **Korean, Arabic, Hebrew, Thai and Hindi** are not in the font and use the system font.

The files come from revision `3e2abb7`. Run [`fonts/subset.py`](fonts/subset.py) to make them again. Do not offer them as fonts to install.

## Icons

A **thing** (a suitcase, a server, a cat) is a solid dark shape with a rounded top. It stands on flat ground and has exactly one lit opening. A **control** (search, close, add) is a plain line and has no light, so buttons stay quiet.

- **Web:** `<Icon name="suitcase" />` from `@tupa/controls`. The dark part takes the text color, and the light uses `--t-lit`. `icons` exports the raw paths, for example to draw them on a canvas.
- **iOS:** add the package in `design/icons` and use `TupaIconView(.suitcase)`.
- **Android:** `TupaIcon.path(TupaIcon.Suitcase.solid!!)` returns a Compose path.
- **Anything else:** `icons/generated/svg` has one file for each icon.
- **One color only**, such as an icon carved into a door: leave out `lit`. Its opening is already cut out of `solid`.

To add an icon, describe it in [`icons/draw.py`](icons/draw.py) and run the script. The Swift and Kotlin files have not been compiled in an app yet.

## Use the controls in a web app

Add `"@tupa/controls": "workspace:*"` to the app, load `@tupa/controls/styles.css`, and put one `Stage` around the routes. It draws all the glass, so it has to stay mounted. Everything inside it can come and go.

```tsx
import { Card, Dock, Stage, SwitchRow, TextField, toast, useField } from '@tupa/controls';

<Stage dock={<Dock pages={pages} value={page} onValueChange={open} labels={labels} />}>
  <Card>
    <SwitchRow checked={offline} onCheckedChange={setOffline}>
      Available offline
    </SwitchRow>
  </Card>
</Stage>;
```

- A control keeps its own state, or follows yours when you pass `value` or `checked`.
- `useField(initial, validate)` holds one text field. Spread its `props` on a `TextField` and call `check()` before you save.
- `Sheet` scrolls when its content is taller than the screen. Put the button that finishes a form in `footer`.
- `toast()` needs a `Dock` on the page, because the message comes out of it.
- The controls contain no words of their own. Pass labels in the language of the app.
- They render on a server. The glass appears once the page is running.

[The preview](preview/src/routes/index.tsx) uses every control and is an example of a TanStack Start app for Cloudflare. It stays on version 1 of `@cloudflare/vite-plugin`, which reads `wrangler.jsonc` like the server does. Version 2 needs a different config file.

### Change pages

Every page change looks the same: what both pages share stays, the old words fade out, and the new ones fade in and glide a short way. An app needs three things.

```tsx
createRouter({ routeTree, defaultViewTransition: pageTransition }); // from @tupa/controls
head: () => ({ scripts: [{ children: pageScript }] }); // from @tupa/account/react, in the root route
<main data-page>…</main>; // the words that glide
```

- The direction follows the address: a longer path comes from the right, a shorter one from the left. For a change that keeps the path, such as between tabs, pass `viewTransition: pageTransitionTo('forward')` to `navigate`.
- Put `data-page` on words and cards, never around a particle scene. A moving parent cuts off its grains.
- When a page follows from state and not from the address, such as after signing in, put it in `PageSwitch`.
- A plain link to another app on the server also fades. The old page stays on screen until the new app has something to show, for two seconds at most.
- A browser without view transitions changes the page at once.

## How the web version draws glass

One WebGL2 canvas draws every surface from the position of its element. The DOM keeps layout, text, focus and accessibility. The frame loop runs only while something moves. It lowers its resolution when a device cannot keep up, and falls back to CSS blur without WebGL2. `prefers-reduced-motion` removes the springs.
