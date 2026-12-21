import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import type { WebFiles } from '../web/apps';

const types: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

/** Reads built apps from a folder. `webApps` has already checked the path. */
export function localWebFiles(root: string): WebFiles {
  return async (path, request) => {
    const file = join(root, path);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) return;
    const etag = `"${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}"`;
    if (request.headers.get('If-None-Match') === etag)
      return new Response(null, { status: 304, headers: { ETag: etag } });
    return new Response(
      request.method === 'HEAD'
        ? null
        : (Readable.toWeb(createReadStream(file)) as unknown as ReadableStream),
      {
        headers: {
          ETag: etag,
          'Content-Length': String(info.size),
          'Content-Type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
        },
      },
    );
  };
}
