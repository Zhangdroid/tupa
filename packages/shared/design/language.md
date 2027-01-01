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
- A `Niche` is the door of the logo. The chosen thing stands in green stone with the light on the ground behind it, the others in a shallow hollow of the wall. The thing is in the middle and fills two thirds of the width. Change the size with `--size`, never the proportions.
- Light never colors a button, a background or small text, and is never there for mood alone.
- **Owner.** The largest headline on a screen may carry a faint trace of light, only on its main words. It passes over them once when the headline arrives and follows the mouse. With reduced motion it does not pass. `<Headline lit>` does this.
- On and selected use the ink, as controls do. Light is for things and places, not for switches.
- An icon may carry its own small opening of light. In a group with a choice, only the chosen one shows it. Until something is chosen, all of them do.

## Color and surfaces

- **Owner.** Black and white, each with a little color. No theme color in the controls, and no red as an accent.
- **Owner.** One plain page color on every screen. No waves, layers, gradients or patterns behind content. The one exception is a real [photo](#photos).
- **Owner.** Cards are matte with a faint shadow and no edge line. Glass is only for what floats over content, and for a selection in motion. Buttons have no bright edge. The toolbar is frosted glass without a shadow.
- **Owner.** Text that stays in place while the page scrolls, such as the logo and toolbar, is readable over every section it crosses.
- **Owner.** Light mode is a warm gray page, not white.
- Materials are page, ink, stone and light. Use the tokens. `cool` and `warm` are only for a value that is cold or hot, see [small details](#small-details). A color outside them needs a reason written next to it.
- **Owner.** Two things bring colors of their own, because the color says which one it is. A card for a flight or a train has the sky of the hour it leaves. Each person has one soft color behind their face, the same on every screen. Neither goes on text or controls, and nothing else takes them.
- **Owner.** Code is in color wherever it is shown: names in the green of the stone, text in the warm of the lamp, and numbers and words of the language in two quiet colors of their own. Signs and comments step back. The same four stand for the same things in every language of code.
- Every text reaches 4.5:1 in light and dark, also when it is faded. Check dark mode with the system set to light, and the other way round.

## Decoration

A page should not look bare, and its decoration must come from the house. There are three kinds. Use at most two on a page.

| Decoration  | What it is                                                     | Where                                  | Component          |
| ----------- | -------------------------------------------------------------- | -------------------------------------- | ------------------ |
| Ground line | One fine line that fades at both ends. Light may fall over it. | Under a picture, or above the footer   | `<Ground light />` |
| Stones      | Faint joints of a wall under the ground line                   | Once on a page, away from reading text | `<Ground stones>`  |
| Path        | Dots that join steps, or the pages of a guide                  | Only between things that have an order | `<Trail>`          |

- **Owner.** Line decoration is welcome, but it must not repeat the shape of the picture. No arch lines around an arch.
- **Owner.** It stays faint. If you notice it before the content, it is too strong.
- No crosses, corner marks, margin lines, grids, waves, blobs or sparkles.
- None of the three goes over a photo.

## Pictures

- **Owner.** Fine glowing grain, at the finest setting, with small and large particles. Scenes morph into each other between pages.
- **Owner.** The grain sits on the page itself. No panel, frame or background. It adapts to the window and never fills it.
- **Owner.** Near the pointer the grains part gently, and circling with the pointer must stay smooth.
- **Owner.** One look in every app: the same green stone, the same warm light, the same size of grain. No app chooses a color of its own. `@tupa/scenes` holds the scenes, the colors and the light, and takes no color from outside. The website draws its own models.
- The light of a scene comes from the upper right. Edges catch it, corners stay dark, and a lamp or the low sun warms what is near. The shared code does this, so a new scene only says what its surfaces are made of.
- A surface is closed. The page never shines through it, and only its rim crumbles into finer grain.
- **Owner.** The rim is tight. Grains that fly far from the edge look untidy, above all on a phone. A wall and an arch crumble over 12 to 28 pixels and no more, and on a phone a wall is a band from edge to edge, so that only its upper edge crumbles.
- A picture may measure something, such as the space that is used. Then every grain counts the same and the number stands beside it in words. `Heap` does this on the page of the server.
- **Owner.** Keep particle scenes for the Home greeting, first use and the occasional footer detail. In an app with records, lead with the next task or the content itself. Use ordinary faces, names, counts and controls for settings and filters. Show a profile once, with its original avatar. Do not put an animated copy of a control above the working one.
- Home cards share a height while previews load. Reserve the same two lines for the placeholder, the result and the empty account description in every language. Move the whole card without scaling it. Let a long preview title shorten first, keeping its full accessible name. Measure the space in the card itself before adding a progress meter.
- **Owner.** Nothing flat in a picture. A white icon or an app icon that hangs in a grain window looks pasted on, whatever its size. The picture draws it itself, in its own grain and light. `Wall` does this for whatever stands in an opening: an `Icon` becomes the scene with its name in `packages/shared/scenes/views`, and an app is the view through its window, which is what its icon has inside the arch. A new scene has one large thing in navy, cream and orange before one of the four skies: day, dusk, night or a green room. It must be known at 40 pixels, and nothing important touches its edge. `pnpm check:screens` finds what still lies flat on a wall.
- **Owner.** A strong picture never makes a page slow. It draws only while something changes and it is in sight, and it rests with reduced motion. `node scripts/verify/quiet.mjs` finds a page that keeps drawing.
- **Owner.** On the home page of Tupa a touch turns the picture into the next scene. It is a small surprise, so no word or sign points to it.
- One picture on a screen. It stands on the ground, with its light falling forward.
- No grain lies below the ground, so the picture never covers the words under it. Pass the line to `Scene` as `ground`. The picture and the line move together when the page grows.
- **Owner.** The light on the ground leans towards a mouse that comes near, and returns when it leaves. `Ground` does this by itself. It stays still with reduced motion and on touch screens.
- **Owner.** Words in a picture must be easy to read. If grain gets in the way, use solid objects.
- Objects are real things with weight: a door means permission, a window is an app, a letter is something you hand over. A sign or icon on an object is carved into it, not floating above it.

## Photos

The grain picture shows what Tupa is. A photo shows a real place or thing in someone's life.

- **Owner.** Trip uses real photos as backgrounds. Another app may do so when its content is a real place or thing. Tupa's own pages keep the grain picture.
- Show the person's own photo first, then one from a photo service, then the grain picture. The page is complete with each of them, also offline.
- A photo or the living grain picture, never both on one screen.
- The shade under the words comes in together with the photo. It never appears after the photo is in place.
- **Owner.** The shade holds still like the photo, and never travels with the content. While the page scrolls, the whole photo slowly gets darker instead.
- In a row of photo cards, one without a photo shows a still picture of its scene, from `coverOf`. It has the same frame, shade and light words as the others, so it never looks unfinished.
- A photo fills the whole page behind the content, or a band from edge to edge. No frame, tint, blur or collage. It shows the place itself, not a mood.
- Words on it are light in both schemes. They stand at the bottom on a shade of the dark page color that fades out upwards, and a weaker shade lies behind the toolbar. The whole page is dark while it stands on a photo, whatever scheme the person chose, and so are its sheets.
- **Owner.** Cards over a photo are dark glass, and the place stays visible through them. The brighter the photo, the thicker the glass.
- **Owner.** On a phone the greeting stays behind, and the cards slide over it.
- Every word reaches 4.5:1 at the brightest spot behind it. Check with a pale photo, such as snow or a midday sky.
- Only a few words lie on the photo itself: the name and the greeting. Everything to read or fill in is on a card.
- **Owner.** Name the photographer and the source in small text, with links, at the very end of the page that the photo belongs to. A home page with a card for each of them names nobody.
- The place of a photo is reserved before it loads, and it fades in. **Owner.** It shifts a few pixels when the person tilts the phone, and stays still with reduced motion.

## Maps

A map shows the way through someone's days. It is paper that carries our signs, so it stays quieter than what lies on it.

- One style for all apps, in `packages/shared/design/map-style`: warm paper by day, dark green at night, with parks and water as the only colors. Never the colors of a map service. It follows the phone also on a photo page, because it is a picture and no surface.
- A sign is a green disc with the icon of the entry, above a dot at the exact place. The chosen one is larger and orange. Several in one place share a disc with their number.
- A dotted line joins the entries of one day in their order. It never runs from one day to the next.
- A page shows a still map as a card, with the number of places in words. A tap opens the whole map, with the days above and the entries as cards below.
- The card never goes away because a position is missing. The app looks for the place by its name and says how many entries it could not find. Each of them opens to be completed. When it knows no place at all, the card is a line that says so, never an empty map.
- Without a connection the signs and the line stay on plain paper.
- Name OpenStreetMap on every map, and OpenFreeMap and OpenMapTiles on the whole one.

## Small details

**Owner.** Every app has a few small human details that surprise a little. Plan them with the app, not at the end. In Trip these are a greeting that knows the hour of the place, the days that are left, the local time, and the temperature in a color from cold to warm.

- A detail says something true about this person, place or moment. If it could stand on any page, leave it out.
- One or two on a screen, where the person arrives. None in forms, errors and lists.
- **Owner.** Settings are no exception to care: every card moves by our rules. Where a choice changes how something looks, what people see is the control: the week, the time and the temperature stand in the preferences as they are written now, and a tap on one writes it the other way. What people need once in a while, such as devices and ways to sign in, takes one line that says how it stands and opens in place.
- Write it as one sentence that a friend would say: “Kyoto is 12 days away. It’s 7:40 PM there, 9°C and clear 🌙.”
- System emoji are welcome in these sentences, at most one for each fact. They are not interface icons, so none on buttons, in menus, on tabs or in titles.
- An emoji moves as the thing does: a hand waves, the sun turns, snow falls, a plane floats. **Owner.** The way is one slow, smooth curve that starts and ends at rest where it began. It never stops between two poses, jumps back or steps from pixel to pixel. Use `Living`, whose moves are tested for this. It plays once, and again when it is touched, when the pointer reaches it, or when the phone is tilted. **Owner.** On iPhone, one in view may play again after a rest of five seconds. It never loops without that rest.
- **Owner.** The eyes of the assistant live a little on a phone, where no mouse moves: they stay with the person while the phone turns in the hand, and glance aside or blink after a rest of five to nine seconds, never by the clock. `WatchfulFace` and `Face` do this by themselves.
- **Owner.** What is chosen is always in sight as it is: a tick, a lit switch, a filled segment. A button never carries the opposite of the present choice, such as “Nothing” while everything is chosen. Words on a button say what it does, with a verb. `pnpm check:buttons` finds a switch that changes its name.
- **Owner.** A picture may be a second way to choose, never the only one. The choice stands where people look for it, as an ordinary control with words: above the list that it narrows, or in the card with the button that confirms it. The two always show the same. `pnpm check:screens` finds a window in the wall that no other control matches.
- **Owner.** Few choices, seen at a glance. The buttons that narrow a list stand in one line: everything, up to five that people look for most, and “More” (`ChipSelect`) with the others and their numbers. Leave out a choice with nothing in it, never show two with the same name, and let the numbers add up. A second question, such as who can open things, is a small list and no second row. `pnpm check:screens` finds too many buttons, an empty choice and two of one name.
- Color carries the value. A temperature is `cool` below 18°C, `warm` from 26°C, and plain ink in between. The number is always there, so color is never the only sign.
- When a fact is missing, such as the weather while offline, the sentence is shorter. No gap, placeholder or guess.
- With reduced motion everything stands still and says the same.

## Icons

- **Owner.** A thing is a solid shape with one lit opening. A plain control, such as search or close, is a line without light.
- **Owner.** On glass, a thing has thickness: its edge catches the light from the upper right, the far edge lies in shade, and the light in the opening warms the walls around it. On a plain page or card it stays flat. The shapes are the same.
- Glass here is what floats, such as a sheet, a menu or the toolbar, and everything over a photo. The surface switches the finish, so a screen never picks one.
- Rounded top, flat base. Icons in a row stand at one height. **Owner.** No line runs under them: the ground line is for a picture or a footer.
- Use the [icon set](README.md#icons). Do not borrow from a library. Draw a missing one in `icons/draw.py`.
- **Owner.** Show another company's product, such as Claude or ChatGPT, with its own logo. Do not redraw it in the Tupa style.
- **Owner.** The Tupa app icon is a lit door in an arch, and Trip keeps its arch. Design any other app icon only when that app is built.

## Layout

- **Owner.** Whoever opens an app sees at once which one it is. The first screen of every app, also on a phone, has the icon of that app and its name after the name of the house at the top left, such as the blue arch with “Tupa Trip”, and the person at the top right. It is the same icon as on the home screen of a phone. The lit door stands for the main app only, which is just called Tupa. `Brand` does this on the web, on iPhone and on Android and takes the icon by itself.
- **Owner.** Every page is finished, also setup and sign-in: the logo, a footer, and something worth looking at.
- **Owner.** Every page that matters is as good as the first screen of the website and the page of the server. What people came to see is readable at a glance: how each thing stands, how much there is, and who can open it. None of it waits behind a tap or a sheet. The picture carries this information and is not a decoration beside it.
- **Owner.** Both halves of a wide window have something to say. Words stand on one side and the picture on the other, or two columns of the same weight, and no half stays empty.
- One main thing on a screen, with generous space around it. Prefer things on the page over boxes. A card is for something you act on or that moves as one.
- **Owner.** Cards in a list that lead somewhere, such as the apps on the home page, all have the same height on every screen. The longest words set it. The names stand on one line across a row, and so do the icons. `pnpm check:screens` finds a card that differs.
- **Owner.** A long list reads like the board of a station: one line for each thing, in the same columns, with the fact people look for first, such as the time, at the start. Notes, addresses and links wait one tap away. What is over keeps only its name. A time is one thing: 3:00 and its smaller PM stand on one line, in the order of the language. `pnpm check:screens` finds a time on two lines.
- **Owner.** What is on now, or comes next, is the one line that opens into a card. It has the light, says how long is left in words, and holds the one thing to do there. In Trip that is the way to it. Say this fact once on a screen.
- **Owner.** An empty part offers what fits it. Two free hours in a day are a button that adds a plan at that time.
- **Owner.** What is finished folds together, so that people arrive at today. In a list to tick off, a line stays where it is while the list is open, and finished lines stand at the end the next time.
- **Owner.** A page with nothing in it yet is laid out like any other. The words and the button stand at the bottom, where the thumb is, and the picture has the middle, with the same room above and below it, at least 28 pixels. Grains fly a little beyond the place of a picture.
- **Owner.** A label or a button has the same room at both ends, whatever it holds. Something that may be missing, such as the weather, leaves no gap: on iPhone use `Line` instead of an `HStack`.
- **Owner.** Words have air. A message or note stands at least 8 pixels from the edge of the field it is about, above and below, and 12 is the usual distance of a label over a set of choices. A sentence under its title keeps 4 to 6 pixels from it. The shared fields, forms and rows do this by themselves, so never pull words closer with a negative margin. `pnpm check:screens` finds words that are too close to a field.
- **Owner.** The name of a field, a button or a choice stays on one line, and a small button stays beside the words it belongs to. Shorten it first, also in the longest language. Then the words beside it wrap, and a long amount gets a little smaller. Only the very large text sizes of accessibility may take a second line. On iPhone and Android the shared buttons see to it (`glassCapsule` and `buttonWords`, `ButtonWords`), so never build one by hand. In a row with a name and a value, show the short value, such as “Los Angeles” instead of “America/Los Angeles”. If both still do not fit, the value stands under the name. `pnpm check:screens` finds short names on two lines and buttons below their words in all eight languages, `pnpm check:flows` finds them after every step of a flow, and the tests of the Android apps (`WordsFit`) on every page.
- Three equal cards with an icon, a title and a line are not a design. Show the thing itself.
- **Owner.** Every app has the same frame. The person's avatar stands at the top right and opens the settings, so settings are never a tab. One plus button in the bottom right corner adds things. Use `AvatarButton` and `Dock`.
- **Owner.** The plus asks a person only what Tupa can't find out by itself. A file is a photo, a song or a document by what is in it, so nobody picks a kind first.
- **Owner.** The avatar is a quiet part of the page: 44 px, the face or photo of the person, and nothing around it. Behind a face lies a soft, pale color that fits it. Never a dark circle, a ring or a letter in place of someone we know. The face looks in from below once for each visit, and tilts its head when the pointer reaches it.
- **Owner.** A bar of pages is only for parts of an app that people switch between all the time. Without them, `Dock` shows only the plus.
- **Owner.** A guide has a list beside its pages that is designed and unfolds with a motion. The list and the words stand close together in the middle of the window, with no empty half. Use `PathNav`: its groups are openings, its pages the stops of a path, and one light walks to what is read. The list stays where it is while the words change.
- A line is whole or on its way out, and never loses its end behind the plus. On a narrow screen the page fades out below the upper edge of the plus. At the end of the page there is room for it, and the fade goes. The web does this by itself with `Dock`.
- **Owner.** Nothing jumps. Loading, choosing or an error never moves the neighbors, and a card that changes height does it smoothly.
- **Owner.** The start page and the apps feel like one app. The mark, the assistant and the person stand in the same place on each of them, and stay there while the page around them changes. `node scripts/verify/crossing.mjs` checks this.
- Deleting for good and signing out need a long press. Everything else that removes something offers undo, for 8 seconds.
- **Owner.** Every screen fits the window it is in. The title and the main things to open, such as the cards of a home page, are in full view without scrolling on a MacBook. A picture scales with the height of the window and gives way to them, with and without a photo.
- A part that stands still while the page scrolls is never taller than the window.
- **Owner.** Check every screen of every app at these sizes, not only the first one. `pnpm check:screens` opens them all on the web.

| Screen            | Web, in pixels | iPhone                          |
| ----------------- | -------------- | ------------------------------- |
| Small phone       | 360 × 640      | The smallest that iOS runs on   |
| Phone             | 390 × 844      | The current standard size       |
| Large phone       |                | The largest, also with big text |
| Tablet            | 820 × 1100     |                                 |
| Low window        | 1280 × 640     |                                 |
| MacBook Air       | 1440 × 789     |                                 |
| Very large screen | 2560 × 1300    |                                 |

## Text

One font, Tupa Rounded (our smaller version of WenYuan Rounded SC), for all languages it covers (**Owner**). It has the characters of Simplified Chinese. In Traditional Chinese, Japanese and Korean it writes the Latin letters and numbers, and the system font writes the rest, so that no word mixes two fonts. Hierarchy comes from size, space and emphasis, not from a color other than ink or from capitals.

| Size    | Class       | Pixels   | Use                   |
| ------- | ----------- | -------- | --------------------- |
| Display | `t-display` | 42 to 84 | At most one on a page |
| Title   | `t-title`   | 30 to 56 | Each section          |
| Heading | `t-heading` | 20       | A card or a row       |
| Text    | body        | 16       | Everything else       |
| Small   | `t-small`   | 14       | Hints and footers     |

`t-lead` is the paragraph under a display or title. A compact app screen may start at Title.

**Owner.** The words that matter stand out, and the rest steps back. Someone who reads only the strong words still gets the message: “**Photos** in one cloud. **Mail** in another. **Bills** in a third.”

| Where             | Main words       | The rest                          | How many                                       |
| ----------------- | ---------------- | --------------------------------- | ---------------------------------------------- |
| Display and Title | 800, in full ink | 370, in 60% ink                   | One or two words, or a short phrase, on a line |
| `t-lead`          | 700, in full ink | Normal weight, in the muted color | At most two short phrases                      |

- Over a moving picture or a photo the rest is darker and heavier, up to 430 in 90% ink, until it reaches 4.5:1 at the worst spot. On the plain page 60% is the limit, so never go paler.
- Emphasis is weight and ink only. No other color, underline, italics or capitals.
- A block with its own heading needs no more emphasis, so its text has none. Buttons, labels, forms, tables, errors and hints have none either.
- A short title that is one name or one thing, such as “Settings” or “Kyoto 2027”, stays 700 as a whole.
- Choose the main words again in each language. Do not mark the translation of the English ones by habit.
- Put the main words between asterisks in the text, and use `<Headline of>` or `<Words of>`.

### Controls and settings

Use the roles from [tokens.json](tokens/tokens.json) for shared controls. A regular label has to be legible before it is touched. Emphasize the action that finishes a task once. A selected option already has a distinct surface, so keep its weight and width stable as it changes.

| Role     | Weight | Use                                                                    |
| -------- | -----: | ---------------------------------------------------------------------- |
| Body     |    400 | Entered text, examples, descriptions and supporting lines              |
| Label    |    500 | Row names, secondary buttons, options, filters and validation messages |
| Emphasis |    600 | Primary action, card and sheet headings                                |
| Title    |    700 | A single page title                                                    |

For wrapping text, use 1.4 line height for row names and 1.5 for descriptions, with 4 pixels between them. A title can wrap at 1.16. Keep the platform's native text scaling. In SwiftUI use the corresponding system weights and loose leading for multiline details. On Android, line heights are relative to the scaled text size.

Let a multiline field reserve the height of its examples at the available width, including space for the microphone. Keep touch targets at least 44 pixels high. Check long translations, an error on two lines, and a switch between choices without any label moving.

Underline links in running text. In a list, give a name and its count one target when they lead to the same view. Mark a destination with a chevron and a separate action with a short verb. Keep keyboard focus visible. When space runs out, move the actions together below the name. The screen and flow checks flag stacked underlined controls in one list item.

### Nothing cut off

**Owner.** Text on a card, tile, button or poster is never cut off with “…”. Someone should not have to open a card to read it.

- Write our own words short enough for the narrowest card, in every language. “None yet” fits where “Keep the maybes here” does not. If a hint needs a sentence, it belongs on the page behind the card.
- Let words that a person wrote wrap to another line, and let the card grow. Leave a line out before you cut it. One word or a pasted address can be wider than a phone, so it breaks too (`overflow-wrap: anywhere`, with a hyphen where the language has one).
- Shorten a number by its form, such as €1.1K, never by cutting it.
- Three places may cut: a toolbar title whose full text stands on the same page, a long text that opens in full with one tap, and what someone types in a field of one line.
- Before you show a card, fill it with the longest real text at 390 and 1280 pixels in English and Chinese, and also empty.

## Motion

- **Owner.** Moving between pages is a natural transition, never a hard cut. What both pages share, such as the logo, the ground and the toolbar, stays where it is. The old words fade out in 0.14 s. The new ones fade in over 0.3 s and glide 28 pixels without a bounce: from the right when going deeper, from the left when going back, and not at all between pages of the same depth.
- The website tells people what Tupa is, so there the way between two pages may do that too: a lit arch opens onto the new page in 0.7 s, and the way home goes back out through it. Nowhere else, since apps, docs and the developer site are used all day. With less motion wanted, pages only fade.
- **Owner.** This also holds for a page that opens inside another, such as the money of a trip. In two columns only the one that changes moves.
- **Owner.** A column that stays while the other scrolls fits the window, with a photo and with the grain picture, and never moves, also at the end of the page. The picture gives way first. Check 1280 by 640.
- From one app to another, the old page stays until the new app has something to show, for 2 s at most.
- Pictures never glide. Their grains rebuild the next scene. An entrance, such as a line being drawn, plays once per visit.
- A short visit skips the demo loading message. For longer waits the message leaves before the opaque cover fades. Keep the explanation in the demo button.
- Keep filter labels readable throughout the change. Keep their material in place, ease the selection outline and keep the current results until the next set is ready.
- Motion explains the change. The leading edge arrives first and the trailing edge follows. Springs keep their speed when interrupted.
- Things that people use all day move the least. Save the surprise for one moment on a page, see [small details](#small-details).
- **Owner.** Everything that switches uses the shared controls with their motion. A switch that jumps is unfinished.
- **Owner.** Whatever changes the height of a sheet or a card, its edge moves smoothly, what lies below glides along and what is new fades in. `Sheet`, `Card` and `Grow` do this by themselves, so never build your own panel and never fix a height to hide a jump.
- **Owner.** Everything on a page moves as one. Words never leave their card and a picture never leaves its ground, also at the edge of a scroll. On the web the page, sheets and every other scrolling part stop at the edge without an elastic bounce: `overscroll-behavior: none`. The shared controls do this for the page and for sheets. An app sets it on each scrolling part of its own.
- **Owner.** Words and what they stand on scroll as one, however fast and on a busy computer. The browser scrolls a part before the next frame of glass is drawn, so its glass lies in the part that scrolls, as in `Sheet`. Put no control with glass into another scrolling part or into one that stays while the page scrolls. `node scripts/verify/scroll.mjs` checks sheets and pages.
- **Owner.** Models that show an idea move a little, to show what they mean. They must run smoothly, without flicker or stray shadows, also under the pointer.
- **Owner.** A model on the website is a solid thing, not a picture of one: it leans to the mouse and can be dragged around, then comes home. It draws only while it turns, and a finger that goes up or down scrolls the page as always. `Model` does this.
- **Owner.** Inputs and checkboxes have no directional wipes. Nothing reacts to the pointer while it is still opening.
- Light and dark melt into each other in 0.45 s, on every platform. The cards of a sheet trail a little behind it when it opens.
- The first pages of a phone app come in part by part: headline, text, buttons, each a moment after the last. On the way out the last goes first. They follow one number, so a page turned back in the middle runs back.
- **Owner.** Beauty and speed are balanced: no page may make a computer or phone feel slow. A page that nobody touches draws nothing, and a picture that drifts by itself draws at most half the frames of the screen. A loading sign stops once it is hidden, and nothing is drawn below something that covers it. `node scripts/verify/quiet.mjs` checks this.
- **Owner.** Scrolling never drops a frame, also on a page with a photo, glass and things that move. Every new app and every larger change is measured on its most complex page first, on each platform, and on a weaker phone than the newest: [how](../../../docs/testing/speed.md). `pnpm check:speed` does it on the web.
- What moves by itself never changes the layout around it. It is shifted, turned or scaled in its place, or its whole card is measured again in every frame.
- Lower the quality of a picture only when the graphics chip falls behind (`Strain` in `@tupa/controls`). A computer that saves its battery shows 30 frames a second, and a coarser picture would not help it.
- What moves with the scroll or by itself never changes the layout. In the iPhone apps, only a modifier or `visualEffect` follows the scroll, never the view that builds the page, and the glass of a card lies behind its words, not around them. A plane that moved by its position once had its whole card measured in every frame, and a trip scrolled at half speed.
- With reduced motion, everything still works. Pages change with a fade of 0.12 s and nothing glides.

## Words

- **Owner.** English is the default. Others are translations. The language follows the browser or device, can be changed only in the settings, and is never offered in a footer.
- Name the thing and what happens next: “This server is yours”, not “Welcome to the future of data”.
- **Owner.** Where a screen explains itself, say nothing. A microphone and an example in the field already tell what to do, so no line below repeats it. Keep a note only for what people cannot see: what a choice costs or erases, who sees something, where data goes, or what went wrong.
- Short sentences. No slogans, or words such as seamless, powerful and unlock. An exclamation mark belongs only in a greeting.
- Say only what is true today. An idea is called an idea, and sample data is called sample data.
- **Owner.** Ask people for their name. Do not guess it from an email address.

## Before you show it

1. Cover the logo. Could this only be Tupa?
2. Where is the light, and what does it mean?
3. Does every line, shape and color come from this guide?
4. Is every screen finished in light and dark, in English and Chinese, with a photo and without one, at each size under [Layout](#layout)? On a MacBook, are the title and the main cards in full view?
5. Does moving in and out of it feel natural, and still work with reduced motion?
6. Cover each note and hint. If the screen is as clear without it, delete it. Does any word touch a field, or a short name take two lines?
7. Look for three seconds, then look away. Can you say how things stand, without having opened anything?
8. Which small detail would make someone smile, and is it true?
9. Read only the strong words. Do they carry the message?
10. Put it next to the website and the home page. Do they look like one house?

Attach light and dark screenshots to the pull request, and name anything that is not covered here.
