# Add photos and files

The plus on the page [Your data](inventory.md) takes any number of photos and files at once. So does dropping files or whole folders on the page.

- Each file is kept unchanged. A picture becomes a `tupa.photo`, a film a `tupa.video`, a sound a `tupa.audio`, and anything else a `tupa.file`, in the personal zone. The first bytes decide, not the name.
- A photo brings the time and the place from its camera notes into `takenAt` and `location`. The time zone comes from the notes, else from the satellite time in them, else from this device. A picture without notes, such as a screenshot, stands under the day it was added.
- The same bytes are kept once. The record carries `source: "upload:<SHA-256>"`, so adding a folder again adds only what is new. A file that was deleted before comes back as the same record.
- Every file is first copied into this browser, in the database `tupa.files.<account>`. Closing the page, a lost connection or a full server loses nothing: the rest goes on at the next visit to any page of the home app. When the device has no room for the copies, the page says that it has to stay open. Deleting the account erases the copies too.
- Three files travel at a time. Two open tabs share the work.

A file may be as large as [the storage of the server](cloud-assets.md#large-assets-and-range-downloads) takes: 32 MiB on Cloudflare and other S3 storage, 4 GiB on a server that keeps files on its own disk. Larger ones are listed by name and left out.

## Photos of an iPhone

iPhones write HEIC, which only Safari can show. For other browsers `readPicture` and `showable` from `@tupa/app-web/photo/readable` decode it in a worker. The decoder is about 2 MB, comes from the same server, and loads only when a browser needs it. Photos chosen in Trip use it too. The kept file stays HEIC.

The decoder is [libheif](https://github.com/strukturag/libheif) as built by [libheif-js](https://github.com/catdad-experiments/libheif-js), under the LGPL 3.0. It is a file of its own, `heic.worker`, so it can be replaced. Camera notes are read with [exifr](https://github.com/MikeKovarik/exifr), under the MIT license.
