import { hash, uuid } from '@tupa/schemas';
import { assetHash } from './assets';
import { CloudError } from './index';

export interface AssetEndpoint {
  origin: string;
  zoneId: string;
  token: string;
  signal?: AbortSignal;
  fetch?: typeof fetch;
}

export interface AssetInfo {
  hash: string;
  size: number;
}

function session({ origin, zoneId, token, signal, fetch: transport = fetch }: AssetEndpoint) {
  const base = new URL(origin);
  if (
    (base.protocol !== 'https:' &&
      !(
        base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
      )) ||
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    base.username ||
    base.password ||
    !token.trim()
  )
    throw Error('invalid_origin');
  uuid.parse(zoneId);
  return async (
    path: string,
    method = 'GET',
    body?: string | ArrayBuffer,
    headers?: Record<string, string>,
  ) => {
    signal?.throwIfAborted();
    const response = await transport(new URL('/v1/assets/' + path, base), {
      method,
      redirect: 'error',
      ...(signal ? { signal } : {}),
      ...(body === undefined ? {} : { body }),
      headers: {
        Authorization: 'Bearer ' + token,
        'X-Zone-Id': zoneId,
        ...(body === undefined
          ? {}
          : {
              'Content-Type':
                typeof body === 'string' ? 'application/json' : 'application/octet-stream',
            }),
        ...headers,
      },
    });
    if (!response.ok) {
      const details = (await response.json().catch(() => null)) as { error?: unknown } | null;
      throw new CloudError(
        response.status,
        typeof details?.error === 'string' ? details.error : 'asset_request_failed',
      );
    }
    return response;
  };
}

function check({ hash: digest, size }: AssetInfo) {
  hash.parse(digest);
  if (!Number.isSafeInteger(size) || size < 0) throw Error('invalid_asset_size');
}

export async function assetCapabilities(endpoint: AssetEndpoint) {
  const c = (await (await session(endpoint)('capabilities')).json()) as {
    directMaxBytes: number;
    multipartMaxBytes: number;
    partSize: number;
    range: boolean;
    streaming: boolean;
  };
  if (
    ![c.directMaxBytes, c.multipartMaxBytes, c.partSize].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    c.partSize > 32 * 1024 * 1024 ||
    typeof c.range !== 'boolean' ||
    typeof c.streaming !== 'boolean'
  )
    throw Error('invalid_asset_capabilities');
  return c;
}

/** Re-run with the same digest and immutable source to resume a server reservation. */
export async function uploadAsset(
  endpoint: AssetEndpoint,
  { hash: digest, size }: AssetInfo,
  read: (start: number, endExclusive: number) => Promise<ArrayBuffer>,
) {
  check({ hash: digest, size });
  const request = session(endpoint);
  const capabilities = await assetCapabilities(endpoint);
  if (size > capabilities.multipartMaxBytes) throw Error('asset_too_large');
  const start = await request('uploads', 'POST', JSON.stringify({ hash: digest, size }));
  const info = (await start.json()) as AssetInfo & {
    id: string;
    partSize: number;
    parts: number[];
    complete?: boolean;
  };
  if (info.hash !== digest || info.size !== size) throw Error('invalid_upload_receipt');
  if (info.complete === true) return { hash: digest, size };
  const id = uuid.parse(info.id);
  const count = Math.ceil(size / info.partSize);
  if (
    info.partSize !== capabilities.partSize ||
    !Array.isArray(info.parts) ||
    info.parts.some((n) => !Number.isSafeInteger(n) || n < 1 || n > count)
  )
    throw Error('invalid_upload_receipt');
  const received = new Set(info.parts);
  for (let part = 1; part <= count; part++) {
    if (received.has(part)) continue;
    const start = (part - 1) * info.partSize,
      end = Math.min(size, start + info.partSize);
    const bytes = await read(start, end);
    if (bytes.byteLength !== end - start) throw Error('invalid_part_size');
    const expected = await assetHash(bytes);
    const response = await request('uploads/' + id + '/parts/' + part, 'PUT', bytes, {
      'X-Part-SHA256': expected,
    });
    const receipt = (await response.json()) as { part: number; hash: string };
    if (receipt.part !== part || receipt.hash !== expected) throw Error('invalid_part_receipt');
  }
  let done: Response;
  let checkpoint = 0;
  for (;;) {
    done = await request('uploads/' + id + '/complete', 'POST');
    if (done.status !== 202) break;
    const step = (await done.json()) as { received: number };
    if (
      !Number.isSafeInteger(step.received) ||
      step.received <= checkpoint ||
      step.received >= count
    )
      throw Error('invalid_upload_receipt');
    checkpoint = step.received;
  }
  const result = (await done.json()) as AssetInfo;
  if (result.hash !== digest || result.size !== size) throw Error('invalid_upload_receipt');
  return { hash: digest, size };
}

/** One streaming request. Persist each offset after the sink has accepted its bytes. */
export async function downloadAsset(
  endpoint: AssetEndpoint,
  { hash: digest, size }: AssetInfo,
  write: (chunk: Uint8Array, offset: number) => Promise<void>,
  offset = 0,
) {
  check({ hash: digest, size });
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > size) throw Error('invalid_offset');
  const request = session(endpoint);
  if (offset === size && offset > 0) return offset;
  const response = await request(
    digest,
    'GET',
    undefined,
    offset ? { Range: 'bytes=' + offset + '-' } : {},
  );
  if (
    response.status !== (offset ? 206 : 200) ||
    !response.body ||
    response.headers.get('content-length') !== String(size - offset) ||
    (offset && response.headers.get('content-range') !== `bytes ${offset}-${size - 1}/${size}`)
  ) {
    await response.body?.cancel();
    throw Error('invalid_download_response');
  }
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > size) throw Error('invalid_asset_size');
      await write(value, offset);
      offset += value.length;
    }
    if (offset !== size) throw Error('incomplete_download');
    return offset;
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}
