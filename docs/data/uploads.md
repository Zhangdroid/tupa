# Add photos and files

The plus on the page [Your data](inventory.md) takes any number of files at once, of any kind. So does dropping files or whole folders on the page. It asks where a file comes from, never what it is, so a new kind of file needs no new button. On the web that is one file chooser. An iPhone keeps things in two places: the plus opens on the photo library, with a button for the Files app above it. iOS shows the library by itself, so the app sees only what was chosen and asks for no permission.

- Each file is kept unchanged in the personal zone, and sorts itself. A picture becomes a `tupa.photo`, a film a `tupa.video`, a sound a `tupa.audio`, and text, tables, slides and books a `tupa.file` under Documents. Everything else is taken too, as a `app.home.other`. A document does not become a `tupa.document`, because an assistant that may read notes may read those as well. The first bytes decide. The ending of the name helps where they say nothing, from the list in [formats.json](../../packages/shared/upload-formats/formats.json) that both apps read.
- A file from a dropped folder keeps the name of that folder in `folder`, so search finds it. After adding, Undo puts the new things into the bin and leaves alone what was there before.
- When the server is full, the files wait. The page leads to the bin, whose content still takes space, and goes on by itself once something is erased.
- **Kind** in the details puts a file under another kind. The type of a record never changes, so a new record takes over its content and source, and the old one is erased. Its earlier versions go with it.
- A photo brings the time and the place from its camera notes into `takenAt` and `location`. The time zone comes from the notes, else from the satellite time in them, else from this device. A picture without notes, such as a screenshot, stands under the day it was added.
- The same bytes are kept once. The record carries `source: "upload:<SHA-256>"`, so adding a folder again adds only what is new, whatever kind a file was given since. A file that was deleted before comes back as the same record.
- Every file is first copied into this browser, in the database `tupa.files.<account>`. Closing the page, a lost connection or a full server loses nothing: the rest goes on at the next visit to any page of the home app. When the device has no room for the copies, the page says that it has to stay open. Deleting the account erases the copies too.
- Three files travel at a time. Two open tabs share the work.

A file may be as large as [the storage of the server](cloud-assets.md#large-assets-and-range-downloads) takes: up to 128 GiB on the built-in disk, R2 and S3 adapters, subject to available storage, account limits and host resources. Larger ones are listed by name and left out.

## Photos of an iPhone

iPhones write HEIC, which only Safari can show. For other browsers `readPicture` and `showable` from `@tupa/app-web/photo/readable` decode it in a worker. The decoder is about 2 MB, comes from the same server, and loads only when a browser needs it. Photos chosen in Trip use it too. The kept file stays HEIC.

The decoder is [libheif](https://github.com/strukturag/libheif) as built by [libheif-js](https://github.com/catdad-experiments/libheif-js), under the LGPL 3.0. It is a file of its own, `heic.worker`, so it can be replaced. Camera notes are read with [exifr](https://github.com/MikeKovarik/exifr), under the MIT license.
