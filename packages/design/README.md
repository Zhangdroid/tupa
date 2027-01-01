# Design base

**Designing something? Read the [design language](language.md) first.** It holds the idea, the rules and the owner's decisions. This page explains the tokens, controls and tools.

Shared tokens and basic controls for Tupa apps. Every platform is written natively (web, iOS and Android). There is no cross-platform framework. They share the tokens, and controls match closely, not to the pixel. The web uses React and TypeScript with TanStack Start, which deploys to Cloudflare Workers. The project owner decided this on 2026-12-21.

```text
language.md     How Tupa looks, moves and speaks, and why
tokens/
  tokens.json   The only file to edit: colors, sizes, radii and springs
  build.ts      Writes tokens/generated for CSS, TypeScript, Swift and Kotlin
icons/
  draw.py       The drawings of all interface icons, and the script that writes generated/
  generated/    SVG files, and code for the web, Swift and Kotlin
fonts/          Tupa Rounded for the web and for native apps, the license and the scripts
brand/          App icons: Tupa (light and dark) and Trip
scenes/         Grain illustrations: six scenes for the web, and the same in C and Metal in scenes/native
map/            Our map style by day and night, for the web and as the Swift package TupaMapStyle
web/            The package @tupa/controls: React controls and the WebGL glass renderer
android/        The Kotlin module :tupa-design: theme, buttons, fields, cards, sheets and motion
apple/          The Swift package TupaUI: buttons, dock, forms and the place of a scene
preview/        A TanStack Start app that shows every control in English, with a Chinese translation
```

| Platform | Tokens    | Controls                                      |
| -------- | --------- | --------------------------------------------- |
| Web      | Ready     | Ready                                         |
| iOS      | Ready     | First ones                                    |
| Android  | Generated | [`:tupa-design`](android), in Jetpack Compose |

## Run the preview

```sh
pnpm install
pnpm design:preview
```

Open the address it prints. `/language` shows the design language. After changing `tokens.json`, run `pnpm design:tokens`. A test fails when the generated files are out of date.

## Font

[WenYuan Rounded SC](https://github.com/takushun-wu/wenyuanfonts) (文渊圆体) is free for commercial use under the [SIL Open Font License 1.1](fonts/LICENSE.md). It is one variable font with weights from 100 to 900 and real italics for Latin on the `ital` axis. Our files hold fewer characters, and the license keeps the original name for the full font, so ours are called Tupa Rounded. Use the class `t-italic` on the web, because `font-style: italic` slants Chinese too.

- **Web:** `fonts/fonts.css` splits the font into three files (4.8 MB in total), and a browser downloads only the files whose characters are on the page. Together they cover Latin, Greek, Cyrillic, Japanese kana and the 6,763 characters of GB 2312. Other characters use the system font.
- **iOS and Android:** bundle `fonts/TupaRounded.ttf` (10 MB) and `fonts/TupaRoundedLatin.ttf` (1.5 MB), which Traditional Chinese and Japanese use. [native.py](fonts/native.py) makes it.
- **Korean, Arabic, Hebrew, Thai and Hindi** are not in the font and use the system font.

The files come from revision `3e2abb7`. Run [`fonts/subset.py`](fonts/subset.py) to make them again. Do not offer them as fonts to install.

## Illustrations

`@tupa/scenes` draws scenes made of about 500,000 grains: `arch`, `tower`, `bridge`, `mountain`, `coast` and `city`. Changing the scene morphs one into the other.

```tsx
<Scene scene="tower" />
```

Give the box a size with CSS. To add a scene, write its surfaces in `scenes/src/shapes` and append its name in `scenes/src/names.ts`. The weight of a surface is its share of the grains. Every scene has one source of warm light, stands on `GROUND`, and crumbles into finer grain toward its edges.

All colors are in `scenes/src/palettes.ts`, and `scenes/src/light.ts` lights every scene in the same way, so apps pass neither. The C and Metal code in `scenes/native` draws the same picture on iPhone: port each change to it. Then run `node packages/design/scenes/covers.mjs` to take the still pictures again.

`@tupa/scenes/heap` draws a stone arch with a heap of light that measures something: each grain is an equal share of the whole. Its box is the opening of the arch. It draws only while something changes, and not out of sight. On iPhone it is `HeapView`.

```tsx
<Heap real={0.14} shown={0.3} className="arch" />
```

## Icons

The [design language](language.md#icons) explains how icons look. A thing has `solid` and `lit` paths, and a control has one `line`. On glass, `Icon` and its counterparts add gradients from `gloss`. They need no filter, so they are cheap to scroll.

- **Web:** `<Icon name="suitcase" />` from `@tupa/controls`. The dark part takes the text color, and the light uses `--t-lit`. `icons` exports the raw paths, for example to draw them on a canvas. A shared surface of glass sets `--t-on-glass: inline`. Do the same on one that an app draws itself, and `none` on a picture that lies on it. Where you turn the light of a thing off, also set `--t-lamp: 0`.
- **iOS:** add the package in `packages/design/icons` and use `TupaIconView(.suitcase)`. Put something on glass with `.onGlass(in:)` instead of `glassEffect`, so the icons in it know.
- **Android:** `Icon(TupaIcon.Suitcase)`. Sheets and `OnPhoto` switch to glass by themselves. `OnGlass` does it for anything else that floats.
- **Anything else:** `icons/generated/svg` has one file for each icon.
- **One color only**, such as an icon carved into a door: leave out `lit`. Its opening is already cut out of `solid`.

To add an icon, describe it in [`icons/draw.py`](icons/draw.py) and run the script.

## Colors in code

Use the tokens. The controls have no color of their own, and an app that needs one can set it with `setAccent()`. To let a person choose light or dark, call `setScheme()`. It sets `data-theme` on the page, and never `color-scheme` inline, because built CSS does not follow that. A part of a page can have its own scheme with `data-theme`, such as `data-theme="dark"` on the words over a photo. A test checks every text color on every surface at 4.5:1, and the parts of a control that show its state at 3:1.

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

An app can draw its own WebGL picture behind an element with `addScene(element, scene, isLive)`. It shares the canvas with the controls, so their glass bends it. `services/site` does this for its first screen and its wall of windows.

- A control keeps its own state, or follows yours when you pass `value` or `checked`.
- `useField(initial, validate)` holds one text field. Spread its `props` on a `TextField` and call `check()` before you save.
- `Sheet` scrolls when its content is taller than the screen. Put the button that finishes a form in `footer`.
- `Button` with an `href` is a link, for a button that leads to another page.
- `toast()` needs a `Dock` on the page, because the message comes out of it.
- The controls contain no words of their own. Pass labels in the language of the app.
- They render on a server. The glass appears once the page is running.

### The frame of an app

- `AvatarButton` stands at the top right and opens the settings. Pass the `name` and `photo` of the person, or a `face`, an emoji, with the `tint` behind it. With `href` it is a link.
- The cards of a `Sheet` trail behind it when it opens, without help from the app. `setScheme` lets the old colors melt into the new ones.
- A page of a `Dock` with an `href` is a link, for a website whose pages are separate files. Every click calls `onValueChange`, also on the one that is selected.
- `Wall` from `@tupa/scenes/wall` is a stone wall behind real controls. Each child with `data-opening` becomes an arch and each with `data-band` a quiet strip for its words. Put an `Icon`, an `Avatar` or an `img` with `data-view` into an arch, and the wall draws it in its own grain. Every thing that is kept is one small lit window in its arch, in even rows. It draws only while something changes.
- On iPhone `Wall` from TupaUI is the same wall. Fill it with `WindowRows`, a `WallWindow` for each thing and `WindowButton` as the style of what can be tapped. A window takes a `TupaIcon` or a `WallView`, such as `AccountStore.figure` for the person. Mark openings of your own with `.wallOpening()` and words with `.wallBand()`.
- `@tupa/controls/site` has what the websites share and an app does not have: `Logo` and `Berth`, which let the logo move into the `Dock` on scrolling (call `useInside` once), and `Foot`, the end of every page. Import `@tupa/controls/site.css` with it, and set `--side`, `--nav` and `--word`.
- `PathNav` is the list beside the pages of a guide. `at` is the open page, and `onOpen` may go to another one without loading it. It has no size of its own: the page says how wide it is and whether it scrolls.
- `Dock` without `pages` shows only the plus button in the bottom right corner. With `pages` it is a toolbar with the plus next to it. With one thing to add, the plus opens it at once.
- `Stage` takes a `photo` for the whole page. Set `night` as soon as the photo is on its way, and the page turns dark with it. It lies in the page itself and stays on the screen while the content scrolls. A card over it that holds no field or button of ours is drawn by the page too, so scrolling costs almost nothing.
- Put `data-still` on a part with cards that stays on the screen while the page scrolls, such as a sticky column. Glass on the canvas moves with the page and is corrected a frame later, which shows as a jump.
- `Sheet` and `Card` animate every change of their height by themselves, including the fields in them. Add and remove content as usual, and do not animate a height in an app. `Grow` does the same for a part of a page without a card.

### Forms

Do not use the browser's own date, time, select or `datalist` in an app. These controls open one popup under the field, on a page and in a sheet. Escape closes only the popup.

| Control            | For                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `DateField`        | One day. `marked` puts a dot under days that matter, such as the days of a trip                                  |
| `DateRangeField`   | A first and a last day over one calendar. `summary` says how long it is                                          |
| `TimeField`        | A time, picked or typed (930, 9:30, 9pm). With `from` it offers lengths and shows the duration                   |
| `SelectField`      | One choice from a list                                                                                           |
| `ChipSelect`       | A chip that opens a list: choices without a chip of their own, or a second, quieter choice                       |
| `SuggestField`     | Text with suggestions. The app searches and passes `items`, `busy` and a `note` such as a source                 |
| `SuggestListField` | Several choices in one field, in an order the person can change by dragging or with Alt and arrow                |
| `IconChoice`       | One kind out of a few, each with an icon. Only the chosen one has its light on. Items with an `emoji` show faces |

Days are `YYYY-MM-DD` and times `HH:MM`, both without a time zone, and an empty string means not set. `locale` decides the first day of the week, the names, and 12 or 24 hours. [The plan form](preview/src/plan.tsx) in the preview uses all of them.

[The preview](preview/src/routes/index.tsx) uses every control and is an example of a TanStack Start app for Cloudflare. It stays on version 1 of `@cloudflare/vite-plugin`, which reads `wrangler.jsonc` like the server does. Version 2 needs a different config file.

### Change pages

Every page change looks the same: what both pages share stays, the old words fade out, and the new ones fade in and glide a short way. An app needs three things.

```tsx
createRouter({ routeTree, defaultViewTransition: pageTransition }); // from @tupa/controls
head: () => ({ scripts: [{ children: pageScript }] }); // from @tupa/account/react, in the root route
<main data-page>…</main>; // the words that glide
```

- The direction follows the address: a longer path comes from the right, a shorter one from the left. For a change that keeps the path, such as between tabs, pass `viewTransition: pageTransitionTo('forward')` to `navigate`.
- When only a part of the page changes, use `leavePart` before and `enterPart` after the change, as the trip page does. A view transition takes a picture of the whole page, which drops frames over a photo. A card that both pages have stays, and only its content changes. The card is never empty: new content takes over while a trace of the old is still there.
- Put `data-page` on words and cards, never around a particle scene. A moving parent cuts off its grains.
- When a page follows from state and not from the address, such as after signing in, put it in `PageSwitch`.
- A plain link to another app on the server also fades. The old page stays on screen until the new app has something to show, for two seconds at most. Put `data-soon` on what holds the place of a part that is still on its way, and the change waits for it too.
- The mark, the assistant and the person stay in place from one app to another, and the icon of one app turns into that of the next, because they carry `data-stays`. `HomePage`, `Brand` and the two buttons bring it along, and `--ta-width` and `--ta-side` are the edges that every app shares. `node scripts/verify/crossing.mjs` goes into every app and back and finds what moves.
- A browser without view transitions changes the page at once.

## How the web version draws glass

One WebGL2 canvas draws every surface from the position of its element. The DOM keeps layout, text, focus and accessibility. The frame loop runs only while something moves. It lowers its resolution when a device cannot keep up, and falls back to CSS blur without WebGL2. `prefers-reduced-motion` removes the springs.

The browser does not tell a page how far an elastic bounce has moved it, so the canvas cannot follow one. Everything that scrolls therefore sets `overscroll-behavior: none`, and a test checks it.
