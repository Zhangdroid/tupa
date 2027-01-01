# Book

It is public like the code, so nothing private belongs here.

## In one sentence

I read my own books here, the way I like a page to look, on any device from the same line on.

It is a reader and nothing else. The first versions also kept a log: paper books, pages noted by hand, wishes, and years of finished books. The owner found that this made it an app about books instead of an app to read them, so it is gone. Every book on the shelf opens. A book that another app only knows by its name is not shown here.

## Why it works this way

How, and when not to, is in [the guide](../../docs/build/reasons.md).

### Open my own book

- **Someone wants to** read a file they have, an EPUB or a TXT.
- **Ways:** (A) A form that asks for title, author and file. (B) Choose the file and read. Title, author, cover and chapters come from the file.
- **Chosen:** B. The plus opens the files of the device, files can also be dropped on the page, and one file opens at once. What the file got wrong is corrected with “Edit” on the shelf.
- **Ten times more:** several files at once go on the shelf together. A file of a book that is there already goes with that book.
- **A TXT has no chapters of its own.** The reader finds them: 第一章, 卷二, 楔子, Chapter 3, or numbers that go on through the whole file. A list of contents at the start is left out. The writing of old files (GB18030, Big5, Shift JIS, EUC-KR, Windows-1252) is found by trying which one gives common words.

### Read

- **The place is a letter, not a page.** So another size of letters, another way to turn, another window or another device opens at the same words. A page of the book is about 1700 letters, or 500 in Chinese, so its number hardly changes between devices. Beside it stands how many turns are left in the chapter.
- **The bars** hold everything one can do. On a phone they cover some lines, so the first page turned puts them away, and a tap in the middle brings them back. A wide window has room for them, and they stay.
- **Looking something up** in the contents, the search or with the line below does not lose the place: a button leads back.
- **Marking:** select words, and mark them, write a thought, copy them, or have them read from there. A press on a marked line opens its note. A click of a mouse on the text waits a quarter of a second, because a second click marks the word instead of turning the page.
- **The end** is a moment of its own: turning past the last page says so, and offers to start again or to go to the shelf.
- **The reader is our own.** It has no other package behind it. A book comes from anywhere, so its text is built again from a short list of elements, without scripts, styles or addresses.

### Turn a page

- **Someone wants to** read as they are used to, from paper, from a phone or from the web.
- **Ways:** (A) One way that we find best. Nothing to choose, and wrong for half of the people. (B) The five that readers know: slide, cover, paper that bends, one long page to scroll, and none for tired eyes and slow screens.
- **Chosen:** B, with sliding at first. The page follows the finger in the first three, a short quick swipe is enough, and letting go halfway lets the page fall back. The setting is kept for each device, because a phone and a large screen are held differently.
- **One hand:** the left side can turn on too. **A wide window** shows two pages side by side, or one.

### How the page looks

- **Ways:** (A) Follow the design of all apps: one typeface, one page. (B) Size, four typefaces, room between lines and at the sides, and six papers.
- **Chosen:** B, asked for by the owner. design: these typefaces and papers appear nowhere else in Tupa, and only below a long text. “Auto” keeps the page of the app. The sheets over a dark paper are dark too.
- These settings and their sheet know nothing about books. They lie in `packages/app-web/src/reading`, for every app with long texts.

### Listen, and turn by itself

- **Ways:** (A) Voices of a service: they sound better, cost money, and the text leaves the server. (B) The voices of the device.
- **Chosen:** B. The sentence that is read has a light on it, and the pages follow. A device without a voice for the language says so.
- **Turning by itself** counts the letters on the page, so a page with a title only goes sooner. Five speeds, and a touch pauses it.

### Tidy the shelf

- **Ways:** (A) A small button on each cover. Quick, and it stands on the picture. (B) Hold a cover. Nobody finds it. (C) “Edit” above the shelf: then a press changes a book instead of opening it.
- **Chosen:** C. The page of a book, reached from its contents, has the same form.

### Find the next book on a long shelf

- **Someone wants to** see what is still unread, or the books of one author together.
- **Ways:** (A) Tabs for each state. (B) Two menus above the shelf: which books, and in what order. (C) Collections that someone fills by hand.
- **Chosen:** B. Nothing has to be sorted in advance. The menus say what they show, and appear once there are a few books. A book that was read on paper is marked in its form.
- **Ten times more:** the search finds a title faster than any order. Collections are left out until someone misses them.

### A cover from a photo

- **Someone wants to** use a photo of the paper book as its cover.
- **Ways:** (A) Cut out the middle. (B) Ask which part, with a frame in the shape of a book.
- **Chosen:** B, as with a face. A picture that has the shape already needs one tap.
- **Ten times more:** covers from the file need no choice at all.

### Take the file along

- **Someone wants to** have the book as a file again.
- **Ways:** (A) Only through the copy of all data. (B) A button on the page of the book.
- **Chosen:** B. It is the file as it came, byte by byte.
- **Ten times more:** the copy in the settings holds all books at once.

## At a glance

| Screen | The question people come with | What answers it in three seconds                                        | What carries the answer besides words           |
| ------ | ----------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| Home   | Where was I?                  | One sentence with the page, one button, and the three books opened last | The covers, each with how far it is             |
| Reader | What comes next?              | The words, the chapter above and the page below                         | The line along the lower bar: where in the book |
| Book   | What did I keep of it?        | How far it is, and every marked line with its thought                   | The cover, and the way through the book         |

## States

| Screen | One entry                               | Many entries                                                | A fact is missing                                                                 | Very long words                                  | Nothing yet                                                       |
| ------ | --------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------- |
| Reader | A text without chapters is one long one | 1200 chapters: the contents open at the present one         | A file that is not here yet, or cannot be opened, says so and offers to try again | A long chapter title is shortened above the page | Not possible: every book has a file                               |
| Home   | Its cover stands beside the sentence    | A search from four books on, over titles, authors and notes | Without a cover the book is bound in cloth                                        | A title wraps on the cloth                       | A lit window with books, a sentence and the button to open a file |
| Book   | One note                                | A plain list along the book                                 | No author, no line for it                                                         | A note wraps                                     | Without notes only the button to read                             |

## What moves

| When someone       | What moves                                                             |
| ------------------ | ---------------------------------------------------------------------- |
| Turns a page       | What they chose: it slides, uncovers the next one, bends over, or cuts |
| Drags a page       | It follows the finger, and falls to the nearer side                    |
| Taps in the middle | The bars come in from above and below                                  |
| Marks a line       | Its light stays, and a short message offers to undo it                 |
| Listens            | The light goes on to the next sentence                                 |
| Changes the shelf  | The books that stay glide together                                     |

## The small surprise

The sentence on the first screen is what a friend would say who knows the book: “_38 pages_ left. Maybe tonight?” near the end, and “Where were we? _Page 214_.” after a week without it. And a page of paper bends where the finger holds it.

## What must not get lost

Compared with WeRead, Apple Books and Kindle.

| What they do well                          | Flow or reason                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| Open an EPUB or TXT, find its chapters     | open-a-file                                                            |
| Open files that were made carelessly       | open-an-odd-file                                                       |
| A note at its sign, a picture up close     | open-an-odd-file                                                       |
| Contents, and back to the page             | read-a-book                                                            |
| Size, typeface, room, paper, ways to turn  | set-the-page                                                           |
| Search inside the book                     | search-in-a-book                                                       |
| Marks and thoughts, all copied at once     | mark-a-line                                                            |
| Read aloud                                 | listen-to-a-book                                                       |
| Turn by itself                             | hands-free                                                             |
| Go on elsewhere, and without a connection  | read-offline                                                           |
| Find and tidy                              | find-a-book, delete-and-undo                                           |
| Look up a word                             | Left out. Phones and Macs offer it for selected words                  |
| PDF                                        | Left out. Its pages do not fit a phone                                 |
| Marks at a page                            | Left out. The place is kept by itself, and a marked line does the rest |
| A shop, friends, reading time and rankings | Left out. It is the shelf of one person, and nobody should be behind   |

## What the critic said

| Round | Worst finding                                                   | What was done                                                  |
| ----- | --------------------------------------------------------------- | -------------------------------------------------------------- |
| Doubt | A line noted from an earlier page moved the bookmark back       | A smaller page with words is only a note                       |
| Doubt | A book read again left the year it was first read in            | It stands in each year it was read                             |
| 1     | Another title kept the cover and year of the book chosen before | They go away with the title                                    |
| 1     | The empty page could belong to any app                          | Books in a window of the wall, beside the words                |
| 1     | The form began with empty fields                                | Author, pages and cover come once there is a title             |
| 1     | The list said little and was half empty                         | Two columns, progress, number of pages, a letter on the cloth  |
| 1     | “Note a page” sounded like writing                              | “Save my place”                                                |
| 1     | The book’s page did not say when it will be done                | It does, beside the pages that are left                        |
| 2     | The list and the notes had lost their layout                    | They have it back. A new part had taken the name of an old one |
| 2     | A turned page still said the same number                        | The turns left in the chapter stand first                      |
| 2     | A marked line was hard to see by day                            | Its light is stronger, and so is a selection                   |
| 2     | Notes were out of reach while reading                           | They stand beside the contents                                 |
| 3     | Turning by the arrows of the open bars on a phone skipped lines | There the arrows go by chapters. Pages turn on the page itself |
| 3     | The first page of two gave its number, home gave the second     | Both numbers stand below two pages                             |
| 3     | Settings hid and darkened the page that they change             | They stand at the side, and the page keeps its light           |
| 3     | A message about damage was cut, the last line looked out below  | It is short, and the last line goes while a message stands     |
| 3     | “The left side goes on too”, “The usual one”, “No book fits”    | Plain words                                                    |
| 3     | A deleted book did not say which one                            | Its title stands in the message                                |

Rounds 1 and 2 looked at the version that still had the log, round 3 at the reader. Not followed in round 3: a larger book on the first screen, because the owner knows the present one and should choose, and taking away the dashed place on the shelf, because people look for the next book there. Still open: a Chinese headline may break inside a word, and a book opens over a short empty page.

## Files that were made carelessly

Most books that people have were not made by a publisher. The reader opens what can be opened and says what it can't.

| The file                                          | What the reader does                                         |
| ------------------------------------------------- | ------------------------------------------------------------ |
| A part is damaged or missing                      | Opens the others and says how many parts are missing         |
| A bare “&”, no container, hidden files of a Mac   | Reads the list anyway                                        |
| The list of parts is empty                        | Takes the pages in the order in which the file names them    |
| No contents, or only the cover in it              | Finds the titles in the text                                 |
| A whole novel in one page                         | Cuts it into pieces, so that turning a page stays quick      |
| Lines instead of paragraphs, or no lines at all   | Makes paragraphs, at wide spaces or at the end of a sentence |
| Titles with stars, brackets and lines around them | Takes the decoration away                                    |
| A wrong language                                  | Looks at the words instead                                   |

The other way was to refuse such files. A person can't mend them, and another reader would open them.

**Still weak, or seen by nobody yet:** The reader opens EPUB and TXT, not PDF, MOBI or AZW3, and no EPUB that a shop has locked. A file may have 32 MB. Books with fixed pages, such as comics, lose their layout. Page numbers are estimates, not those of the printed edition. Swiping was tried with touches that a program made, not on a real phone. No real voice was heard: the test browser has none, and a stand-in counted the sentences. Phones stop the voice when the screen is locked. The typefaces, papers and the colors of the cloth for books without a cover are new, and the owner has not seen all of them.
