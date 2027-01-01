import { lookup } from 'node:dns';
import { request as http, type IncomingMessage, type RequestOptions } from 'node:http';
import { request as https } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { isPublicIp } from '../world/addresses';
import { PageError } from '../world/contracts';

type Lookup = NonNullable<RequestOptions['lookup']>;
type Find = (
  name: string,
  options: { all: true },
  done: (error: NodeJS.ErrnoException | null, found: { address: string; family: number }[]) => void,
) => void;

/**
 * Finds the computer behind a name, and only gives it away when it stands on the public web. The
 * connection is made to that very address, so a name that changes in between leads nowhere else.
 */
const publicLookup =
  (find: Find): Lookup =>
  (name, options, done) => {
    find(name, { all: true }, (error, found) => {
      const fail = (reason: Error) => done(reason as NodeJS.ErrnoException, '', 0);
      if (error) return fail(error);
      // One private address among public ones is an attack or a mistake, and wrong in both cases.
      if (!found.length || !found.every(({ address }) => isPublicIp(address)))
        return fail(new PageError('page_private'));
      if (options.all) (done as unknown as (error: null, all: typeof found) => void)(null, found);
      else done(null, found[0]!.address, found[0]!.family);
    });
  };

const unpack = {
  gzip: createGunzip,
  'x-gzip': createGunzip,
  deflate: createInflate,
  br: createBrotliDecompress,
};

/**
 * Reaches the public web from a computer that may stand in a private network. It reads and nothing
 * else, never follows a redirect, and keeps no connection open.
 */
export function outsideFetch(
  find: Find = lookup as Find,
  /** Only a test replaces them. */
  ask: { 'http:': typeof http; 'https:': typeof https } = { 'http:': http, 'https:': https },
): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const name = url.hostname.replace(/^\[|\]$/g, '');
    // An address in numbers is never looked up.
    if (isIP(name) && !isPublicIp(name)) throw new PageError('page_private');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new PageError('page_private');
    const answer = await new Promise<IncomingMessage>((done, failed) => {
      const request = ask[url.protocol as 'http:'](
        url,
        {
          headers: {
            ...Object.fromEntries(new Headers(init?.headers)),
            'Accept-Encoding': 'gzip, deflate, br',
          },
          lookup: publicLookup(find),
          agent: false,
          ...(init?.signal && { signal: init.signal }),
        },
        done,
      );
      request.on('error', failed);
      request.end();
    });
    const headers = new Headers();
    for (const [key, value] of Object.entries(answer.headers))
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    const packed = headers.get('content-encoding')?.trim().toLowerCase();
    const open = packed && Object.hasOwn(unpack, packed) && unpack[packed as keyof typeof unpack];
    let body: Readable = answer;
    if (open) {
      const opened = open();
      // What breaks on one side ends the other.
      answer.on('error', (error) => opened.destroy(error));
      opened.on('close', () => answer.destroy());
      body = answer.pipe(opened);
      // The size was that of the packed page.
      headers.delete('content-length');
      headers.delete('content-encoding');
    }
    const status = answer.statusCode ?? 502;
    const hasBody = status >= 200 && ![204, 205, 304].includes(status);
    if (!hasBody) answer.resume();
    return new Response(hasBody ? (Readable.toWeb(body) as ReadableStream) : null, {
      status: status < 200 ? 502 : status,
      headers,
    });
  };
}
