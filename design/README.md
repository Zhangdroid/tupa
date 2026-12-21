# Design base

Shared tokens and basic controls for Tupa apps. Every platform is written natively (web, iOS and Android). They share the tokens, so the apps feel alike without being identical to the pixel.

```text
tokens/
  tokens.json   The only file to edit: colors, sizes, radii and springs
  build.mjs     Writes tokens/generated for CSS, JavaScript, Swift and Kotlin
brand/          App icons: Tupa (light and dark) and Trip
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

## Principles

- **Quiet at rest.** Cards and buttons are matte. Cards are separated by a soft shadow, with no edge line. Only surfaces that float over content (toolbar, menu, sheet, toast) and a selection in motion are glass.
- **Black and white, with a little color in both.** Black is a deep green ink and white is warm, never `#000` or `#fff`. The controls have no theme color: on and selected also use the ink. An app that needs its own color can set one with `setAccent()`.
- **Motion explains the change.** The leading edge arrives first and the trailing edge follows. Springs keep their velocity when interrupted. Controls that people use all day move the least.
- **Nothing jumps.** Selecting, loading or showing an error never reflows the neighbors.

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
