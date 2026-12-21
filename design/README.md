# Design base

Shared tokens and basic controls for Tupa apps. Every platform is written natively (web, iOS and Android). They share the tokens, so the apps feel alike without being identical to the pixel.

```text
tokens/
  tokens.json   The only file to edit: colors, sizes, radii and springs
  build.mjs     Writes tokens/generated for CSS, JavaScript, Swift and Kotlin
fonts/          WenYuan Rounded SC as web files, its license and the script that makes them
brand/          App icons: Tupa (light and dark) and Trip
scenes/         Grain illustrations: six scenes, the WebGL renderer and a React component
web/
  src/          The controls and the WebGL glass renderer, without dependencies
  preview/      A page that shows every control with sample content in Chinese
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

Open `/preview/` on the address it prints. After changing `tokens.json`, run `pnpm design:tokens`. A test fails when the generated files are out of date.

## Decisions

Made by the project owner on 2026-12-21.

| Topic         | Decision                                                                                                                                                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platforms     | iOS, Android and web, each written natively. Tokens are shared. Controls match closely, not to the pixel.                                                                                             |
| Color         | Black and white, each with a little color. No theme color in the controls, and no red as an accent.                                                                                                   |
| Font          | WenYuan Rounded SC for Chinese and English.                                                                                                                                                           |
| Icons         | The Tupa icon is a lit door in an arch. Trip keeps its arch. Design the icon of any other app when that app is built.                                                                                 |
| Illustrations | Fine glowing grain with small and large particles, and scenes that morph into each other between pages. Every app shares this style. Grains are fine and dense enough to cover (`GRAIN` in `scenes`). |

## Principles

- **Quiet at rest.** Cards and buttons are matte. Cards are separated by a soft shadow, with no edge line. Only surfaces that float over content (toolbar, menu, sheet, toast) and a selection in motion are glass.
- **Black and white, with a little color in both.** Black is a deep green ink and white is warm, never `#000` or `#fff`. The controls have no theme color: on and selected also use the ink. An app that needs its own color can set one with `setAccent()`.
- **Motion explains the change.** The leading edge arrives first and the trailing edge follows. Springs keep their velocity when interrupted. Controls that people use all day move the least.
- **Nothing jumps.** Selecting, loading or showing an error never reflows the neighbors.

## Font

[WenYuan Rounded SC](https://github.com/takushun-wu/wenyuanfonts) (文渊圆体) is free for commercial use under the [SIL Open Font License 1.1](fonts/LICENSE.md). It is one variable font with weights from 100 to 900 and real italics for Latin on the `ital` axis. Use the class `t-italic` on the web, because `font-style: italic` slants Chinese too.

- **Web:** `fonts/fonts.css` splits the font into three files (4.8 MB in total), and a browser downloads only the files whose characters are on the page. Together they cover Latin, Greek, Cyrillic, Japanese kana and the 6,763 characters of GB 2312. Other characters use the system font.
- **iOS and Android:** bundle the original `vf/WenYuanRoundedSCVF.otf` (28 MB) or `.ttf` (47 MB). The author allows a smaller file to keep the name only as a web font, so a smaller file inside an app has to be renamed.
- **Korean, Arabic, Hebrew, Thai and Hindi** are not in the font and use the system font.

The files come from revision `3e2abb7`. Run [`fonts/subset.py`](fonts/subset.py) to make them again. Do not offer them as fonts to install.

## Illustrations

`@tupa/scenes` draws scenes made of about 500,000 grains: `arch`, `tower`, `bridge`, `mountain`, `coast` and `city`. Changing the scene morphs one into the other.

```tsx
<Scene scene="tower" palette={palettes.dusk} />
```

Give the box a size with CSS. To add a scene, write its surfaces in `scenes/src/shapes` and append its name in `scenes/src/cloud.ts`. Every scene has one source of warm light, stands on `GROUND`, and scatters into larger grains toward its edges.

## Use a control

Mount functions take an element and options. Start the stage last, after the page has its content.

```js
import { mountSwitch, startStage } from './src/index.js';

mountSwitch(document.querySelector('.t-switch'), { onChange: save });
startStage(document.querySelector('main'));
```

Mark a surface with `data-glass`: `panel`, `bar`, `button`, `primary`, `ghost`, `field` or `track`. Call `refresh()` after adding or removing marked elements. The [preview](web/preview/index.html) has the markup for every control.

A page has one stage and one dock. The controls do not have a way to unmount yet, so a single-page app must keep them mounted.

## How the web version draws glass

One WebGL2 canvas draws every surface from the position of its element. The DOM keeps layout, text, focus and accessibility. The frame loop runs only while something moves. It lowers its resolution when a device cannot keep up, and falls back to CSS blur without WebGL2. `prefers-reduced-motion` removes the springs.
