# Tupa design language

Read this before you design or change anything a person sees: a page, an icon, a picture, an animation or a sentence. It is the only place for these rules. The [design base](README.md) explains the tokens, controls and tools that carry them out.

To see every rule, run `pnpm design:preview` and open `/language`. Change a rule here and its example there in the same pull request.

## The idea

**A home with the light on.** Your data lives in a house that you own. Every page, app and icon is a part of that house: quiet stone, solid ground, and one warm light that shows what is yours, open or chosen.

Use this to settle what the rules do not cover. Ask whether the thing could be found in, on or around that house.

## Who decides

The project owner approved this guide on 2026-12-21, and only the owner changes what it says. Rules marked **Owner** come from the owner's own feedback, so never trade them away. The others were derived from work the owner liked.

If a screen needs something that is not here, first try to do without it. If it is still needed, show the owner one proposal and add it here once it is accepted. Do not invent it inside an app.

## Light

- One warm light in a group, on the thing that is chosen, open or active. The rest stay dark. `Niche` does this.
- Light never colors a button, a word or a background, and is never there for mood alone.
- On and selected use the ink, as controls do. Light is for things and places, not for switches.
- An icon may carry its own small opening of light. In a group with a choice, only the chosen one shows it.

## Color and surfaces

- **Owner.** Black and white, each with a little color. No theme color in the controls, and no red as an accent.
- **Owner.** One plain page color on every screen. No waves, layers, gradients or patterns behind content.
- **Owner.** Cards are matte with a faint shadow and no edge line. Glass is only for what floats over content, and for a selection in motion. Buttons have no bright edge.
- **Owner.** Text that stays in place while the page scrolls, such as the logo and toolbar, is readable over every section it crosses.
- **Owner.** Light mode is a warm gray page, not white.
- Materials are page, ink, stone and light. Use the tokens. A color outside them needs a reason written next to it.
- Every text reaches 4.5:1 in light and dark, also when it is faded. Check dark mode with the system set to light, and the other way round.

## Decoration

A page should not look bare, and its decoration must come from the house. There are three kinds. Use at most two on a page.

| Decoration  | What it is                                                     | Where                                  | Component          |
| ----------- | -------------------------------------------------------------- | -------------------------------------- | ------------------ |
| Ground line | One fine line that fades at both ends. Light may fall over it. | Under a picture, or above the footer   | `<Ground light />` |
| Stones      | Faint joints of a wall under the ground line                   | Once on a page, away from reading text | `<Ground stones>`  |
| Path        | Dots that join steps                                           | Only between steps that have an order  | `<Trail>`          |

- **Owner.** Line decoration is welcome, but it must not repeat the shape of the picture. No arch lines around an arch.
- **Owner.** It stays faint. If you notice it before the content, it is too strong.
- No crosses, corner marks, margin lines, grids, waves, blobs or sparkles.

## Pictures

- **Owner.** Fine glowing grain, at the finest setting, with small and large particles. Scenes morph into each other between pages.
- **Owner.** The grain sits on the page itself. No panel, frame or background. It adapts to the window and never fills it.
- **Owner.** Near the pointer the grains part gently, and circling with the pointer must stay smooth.
- **Owner.** Tupa itself (website, setup, sign-in, home) uses the `forest` palette, the green stone of its icon. An app may have its own night color, as Trip has blue in `dusk`. The light is warm in every palette.
- One picture on a screen. It stands on the ground, with its light falling forward.
- No grain lies below the ground, so the picture never covers the words under it. Pass the line to `Scene` as `ground`. The picture and the line move together when the page grows.
- **Owner.** The light on the ground leans towards a mouse that comes near, and returns when it leaves. `Ground` does this by itself. It stays still with reduced motion and on touch screens.
- **Owner.** Words in a picture must be easy to read. If grain gets in the way, use solid objects.
- Objects are real things with weight: a door means permission, a window is an app, a letter is something you hand over. A sign or icon on an object is carved into it, not floating above it.

## Icons

- **Owner.** A thing is a solid shape with one lit opening. A plain control, such as search or close, is a line without light.
- Rounded top, flat base. Icons in a row share one ground.
- Use the [icon set](README.md#icons). Do not borrow from a library. Draw a missing one in `icons/draw.py`.
- **Owner.** Show another company's product, such as Claude or ChatGPT, with its own logo. Do not redraw it in the Tupa style.
- **Owner.** The Tupa app icon is a lit door in an arch, and Trip keeps its arch. Design any other app icon only when that app is built.

## Layout

- **Owner.** Every page is finished, also setup and sign-in: the logo, a footer, and something worth looking at.
- One main thing on a screen, with generous space around it. Prefer things on the page over boxes. A card is for something you act on or that moves as one.
- Three equal cards with an icon, a title and a line are not a design. Show the thing itself.
- **Owner.** Nothing jumps. Loading, choosing or an error never moves the neighbors, and a card that changes height does it smoothly.
- Deleting for good and signing out need a long press. Everything else that removes something offers undo.
- Check 390, 1280 × 640 and 1440 pixels.

## Text

One font, WenYuan Rounded SC, for all languages it covers (**Owner**). Hierarchy comes from size and space, not from color or capitals.

| Size    | Class       | Pixels   | Use                   |
| ------- | ----------- | -------- | --------------------- |
| Display | `t-display` | 42 to 84 | At most one on a page |
| Title   | `t-title`   | 30 to 56 | Each section          |
| Heading | `t-heading` | 20       | A card or a row       |
| Text    | body        | 16       | Everything else       |
| Small   | `t-small`   | 14       | Hints and footers     |

`t-lead` is the paragraph under a display or title. A compact app screen may start at Title.

## Motion

- **Owner.** Moving between pages is a natural transition, never a hard cut. What both pages share, such as the logo, the ground and the toolbar, stays where it is. The old words fade out in 0.14 s. The new ones fade in over 0.3 s and glide 28 pixels without a bounce: from the right when going deeper, from the left when going back, and not at all between pages of the same depth.
- From one app to another, the old page stays until the new app has something to show, for 2 s at most.
- Pictures never glide. Their grains rebuild the next scene. An entrance, such as a line being drawn, plays once per visit.
- Motion explains the change. The leading edge arrives first and the trailing edge follows. Springs keep their speed when interrupted.
- Things that people use all day move the least. Save the surprise for one moment on a page.
- **Owner.** Everything that switches uses the shared controls with their motion. A switch that jumps is unfinished.
- **Owner.** Models that show an idea move a little, to show what they mean. They must run smoothly, without flicker or stray shadows, also under the pointer.
- **Owner.** Inputs and checkboxes have no directional wipes. Nothing reacts to the pointer while it is still opening.
- With reduced motion, everything still works. Pages change with a fade of 0.12 s and nothing glides.

## Words

- **Owner.** English is the default. Others are translations. The language follows the browser or device, can be changed only in the settings, and is never offered in a footer.
- Name the thing and what happens next: “This server is yours”, not “Welcome to the future of data”.
- Short sentences. No slogans, exclamation marks or words such as seamless, powerful and unlock.
- Say only what is true today. An idea is called an idea, and sample data is called sample data.
- **Owner.** Ask people for their name. Do not guess it from an email address.

## Before you show it

1. Cover the logo. Could this only be Tupa?
2. Where is the light, and what does it mean?
3. Does every line, shape and color come from this guide?
4. Is it finished in light, dark, on a phone and in Chinese?
5. Does moving in and out of it feel natural, and still work with reduced motion?
6. Put it next to the website and the home page. Do they look like one house?

Attach light and dark screenshots to the pull request, and name anything that is not covered here.
