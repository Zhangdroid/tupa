# Photos

It is public like the code, so nothing private belongs here.

## In one sentence

My photos and films are on my own server, already sorted by trip and month, and I find any of them in seconds.

## Why it works this way

How, and when not to, is in [the guide](../../docs/build/reasons.md).

### Look at everything

- **Someone wants to** see their photos, mostly the latest, sometimes “the ones from Iceland”.
- **Ways:** (A) One wall by date, as phones do. Nothing to set up, but a trip is only a pile of days. (B) Albums that people make and fill. Exactly what they want, and most people never do it. (C) One wall whose chapters come from what Tupa knows already: a trip in Trip names its days, every other photo belongs to its month.
- **Chosen:** C, because Trip and Photos share one server, so the name is there without asking. Nobody picks a trip for a photo. Someone without Trip gets A.
- **Ten times more:** the wall draws only what is near the window. The sheet “Months and trips” leads to any chapter in two taps, and a search narrows it.

### Add photos

- **Someone wants to** put photos in and be done.
- **Ways:** (A) A form with a caption, day and place for each. (B) Choose any number of files and read the rest from them.
- **Chosen:** B. Day, time, place and size are in the file. What is there already is noticed and not kept twice. Files that are neither photo nor film are named and left out, because the home page of Tupa takes them.
- **Ten times more:** sending goes on while someone looks around, and again after the page was closed. New photos stand in a chapter of their own on top during that visit, because a photo of last year would be lost far down the wall.

### Look at one

- **Someone wants to** see it large, then the next one, and know when and where it was.
- **Ways:** (A) Facts behind an “i”, as most apps do. (B) Facts below the photo, always.
- **Chosen:** B. Three facts fit in two lines. The photo keeps the rest of the window and nothing lies on it.

### Say where it was

- **Someone wants to** find it by place, but the camera did not know it.
- **Ways:** (A) A pin on a map. (B) A city from the list that Tupa has offline.
- **Chosen:** B, because people remember “Prague” and not a street, and it works on a train.
- The name of a city is found on the device. No server of anyone hears where the photos were taken.

### Delete

- **Ways:** (A) Ask first. (B) Do it and offer the way back for 8 seconds, then keep it in the bin of the home page.
- **Chosen:** B, as everywhere in Tupa.

## At a glance

| Screen | The question people come with | What answers it in three seconds                                   | What carries the answer besides words |
| ------ | ----------------------------- | ------------------------------------------------------------------ | ------------------------------------- |
| Home   | What is new, what was then?   | The sentence, one photo from a year ago or the last trip, the wall | The photos                            |
| Photo  | What is this, when and where? | The photo, and its caption, day, city and trip below               | The photo                             |
| Places | Where have I been?            | Photos on the map, and how many have no place                      | The photos are the signs of the map   |

## States

| Screen | One entry                | Many entries                                    | A fact is missing                                    | Very long words               | Nothing yet                                   |
| ------ | ------------------------ | ----------------------------------------------- | ---------------------------------------------------- | ----------------------------- | --------------------------------------------- |
| Home   | One chapter, no jump     | Rows that end on both edges, months share a row | Without a day it stands where it was added           | A title goes to a second line | The arch, a sentence and the button to add    |
| Photo  | No arrows                | Arrows, a swipe, the keys                       | “Added December 23”, no gap for the place            | The caption wraps             | A deleted one says so and leads to all photos |
| Places | The map stands around it | Neighbors share a sign with their number        | The line at the top says how many, and leads to them | Does not occur                | A line says so                                |

## What moves

| When someone                   | What moves                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------- |
| Opens a photo                  | It grows out of its place on the wall, and goes back there                      |
| Swipes, pinches, drags it down | The photo follows the finger. Dragged down, it lets the wall through and closes |
| Chooses favorites, or deletes  | The photos that stay glide to their new places                                  |
| Adds photos                    | A card grows with what is being sent, and the wall makes room                   |

## The small surprise

“A year ago this week”: the photo that the page brings back belongs to this day, or to the days around it. Without one it is the last trip, and without a trip the sentence stands alone. During a trip the page knows it: “Day 2 of Seven days in Kyoto. 4 photos so far.”

## What must not get lost

Compared with Apple Photos, Google Photos and Immich.

| Where it comes from | What it does well                        | Flow or reason                                                                                        |
| ------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| All three           | A photo opens out of its place           | look-back                                                                                             |
| All three           | Swipe, pinch, double tap, drag to close  | A finger can only be tried on a phone. `gestures.ts` holds it                                         |
| All three           | Favorites, films, map                    | favorite, places                                                                                      |
| All three           | A memory of this day                     | look-back                                                                                             |
| Google Photos       | Find by place                            | find-a-photo                                                                                          |
| Google Photos       | Choose many at once, albums, share       | Left out of the first version. One photo can be saved and deleted. Next, after the owner has tried it |
| Google Photos       | Find by what a photo shows               | Left out. The home page of Tupa finds text in photos; objects would need a model                      |
| All three           | Send new photos of a phone by themselves | Needs the iPhone and Android apps, which come after the web                                           |
| Apple Photos        | Crop, light, filters                     | Left out. The phone that took the photo does it better, and the original stays as it is               |

## What the critic said

Two rounds at most, as in [the guide](../../docs/testing/critic.md).

| Round | Worst finding                                              | What was done                                                                                                        |
| ----- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1     | The chosen pill of the wall shone through the open photo   | The control draws nothing while something covers it, in every app                                                    |
| 1     | Undo brought a photo back, but not into sight              | The photo stands there again, large, or the wall goes to it                                                          |
| 1     | On a phone the photos came last on the first screen        | Places and the list of months are two buttons beside the search, and the card is lower. More than one row is in view |
| 1     | The greeting said what the first chapter says              | It says which day of the trip it is                                                                                  |
| 1     | A choice such as the favorites left most of the wall empty | With few photos in each month, a year is one chapter                                                                 |
| 1     | Places named how many photos have no place, but not which  | The line leads to them                                                                                               |
| 1     | The empty page has a door, not a picture about photos      | Kept. A new scene needs the yes of the owner                                                                         |
| 1     | A single photo of a month stands alone in a wide window    | Kept where the next chapter fills a row. Months are not mixed                                                        |

**Still weak, or seen by nobody yet:** how swiping, pinching and dragging feel on a real phone, a library of thousands of photos on a slow phone, and the map with its streets, because the computer that built it could not reach the map service. There was no second round.
