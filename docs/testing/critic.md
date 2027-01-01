# Let someone else find the faults

Whoever builds a screen sees what they meant. The checks see what can be measured. What is left, such as a dull page, an odd word or a picture that says nothing, needs eyes that have not seen the work. So every new app, and every page that matters, goes to a critic before the project owner sees it.

## Who

A fresh agent that did not build it and does not know how it was built. It gets files, never an explanation: a page that has to be explained is not finished. The critic only looks and writes, and judges the screen, not the idea behind it. [Someone else doubts the idea](../build/reasons.md#let-someone-doubt-it), before the screen exists. Whoever built the screen decides about each finding and may disagree, with a reason in `APP.md`.

## What it gets

```sh
node scripts/build-web.mjs --demo
pnpm check:screens reading --pictures /tmp/critic
pnpm check:flows reading --film /tmp/critic/films
node scripts/verify/film.mjs /tmp/critic/films/reading-<flow>     # for each flow
```

- the pictures, and `sheet.jpg` of each film with single frames of what moves
- the [design language](../../packages/shared/design/language.md)
- a picture of the first screen of the website, of `/server` and of Trip, as the level to reach
- the part “At a glance” of `APP.md`, but only after the critic has written down what each screen says to them

## What to ask

Give these words to the critic, with the paths filled in.

> You see this app for the first time. You are picky, you use the best apps every day, and you have not much time. Look at every picture in <folder>, light and dark, phone and MacBook. Do not read the code and do not ask how it was made.
>
> First write down, for each screen, what it told you in three seconds. Then read “At a glance” in <APP.md> and say where your answer differs.
>
> Then find what the owner of this product would send back. These came back most often before, so look for them first:
>
> 1. Too plain. Would it pass as a finished product beside the pictures of <level>? A list of equal cards with a title and a line is a start, not a design.
> 2. Something that people came for waits behind a tap, or a fact is missing that a good app for this would show.
> 3. The page does not fill its window well: an empty half, a picture that pushes the content away, parts that stand on different edges, uneven room.
> 4. A change without a motion, or parts that come apart on the way.
> 5. Words: a hint nobody needs, a title or fact said twice, a word only a developer would use, an odd phrase, a name that does not say what happens.
> 6. An icon, control, color, line or shadow that does not come from the design language.
> 7. A picture or decoration that says nothing about this content. Cover the words: would you still know what the app is for?
> 8. Something that looks as if it could be touched and cannot, or the other way round.
> 9. A person saves or deletes something and cannot see what happened to it.
>
> Write at most ten findings, the worst first. For each: the file, what you see and where, why it bothers a person, and what you would do. Do not praise and do not fill the list. If you are not sure, say so. End with one line: would the owner send this back, yes or no?

## Two rounds

1. Fix the worst findings, not all of them. A finding that a computer could have seen becomes a check in `scripts/verify`, so that the next app cannot make it.
2. Show the old and the new pictures to another fresh critic as A and B, without saying which one is new. Check that both folders are complete. Keep the new one only where it wins, and take the rest back.
3. Stop after two rounds. Write what is still weak, and what nobody could look at, into `APP.md` and into the report to the owner. More rounds change taste, not quality.
