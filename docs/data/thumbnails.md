# Thumbnails

A server keeps one small copy beside each photo, so a long list of photos loads fast. The original is never changed.

| Method and path                  | Body or result                                                              |
| -------------------------------- | --------------------------------------------------------------------------- |
| `PUT /v1/assets/:hash/thumbnail` | A JPEG, PNG or WebP of up to 64 KiB, smaller than the original. Answers 204 |
| `GET /v1/assets/:hash/thumbnail` | The small copy, or 404 when there is none yet                               |

A client makes the copy, because no image decoder runs on every host. The first one stays, and a second `PUT` changes nothing. It takes no quota, leaves with its original, and is not part of an archive, since it can be made again. Guests, zone members, apps and temporary links cannot read it.

An app that adds photos in the browser should make the copy right after the upload:

```ts
import { browserThumbnail } from '@tupa/sdk/browser-thumbnail';

const { file } = await browserThumbnail(photo);
await client.putThumbnail(zoneId, hash, file);
```

It turns the picture the right way up and drops everything else in the file, such as where it was taken. It fails for a format that the browser cannot read. Pass the bitmap of `readPicture` instead to cover [photos of an iPhone](uploads.md#photos-of-an-iphone). For a photo of up to 64 KiB no copy is needed.

Photos that came without one get it on the page [Your data](inventory.md). It makes the copies of the photos in view first, then the missing ones in the background, newest first, up to 300 MB of originals in one visit. It pauses on a mobile connection where the browser says so, and with data saving on. To list what is missing, send `thumbnail: false` to `POST /v1/me/data/records`.

## Without a server

With FFmpeg on a trusted PATH, import `nodeThumbnail` from `@tupa/sdk/node-thumbnail`.
Pass a verified, authorized JPEG or PNG ArrayBuffer and an optional integer
long-edge limit (16 to 1024 pixels, default 320). The result is a PNG ArrayBuffer.
The decoder fits without enlarging, does not copy source metadata, and accepts
only bytes via pipes. No remote fallback is used. Other platforms can implement
the same function with their native image decoders.

The adapter rejects files over 32 MiB and limits source decoding to 32 million
pixels. Run under ordinary user privileges, bound concurrent work and handle
unavailable or failed decoders by showing a placeholder. The process limits
are not a sandbox. Previews can still reveal sensitive content. Keep them in
the same private scope as the original and invalidate them on lost access.
This helper never uploads, persists or deletes files.
