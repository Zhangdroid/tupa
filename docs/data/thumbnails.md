# Local image previews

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
