import { AwsClient } from 'aws4fetch';
import { objectBindings, type StorageEnv } from './config.ts';
import type { ObjectAdapter } from './contracts';

function escapeXml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// An existing private bucket, independent of the compute host and metadata store.
export function s3(
  env: StorageEnv,
  send: typeof fetch = globalThis.fetch,
  createOnly = false,
): ObjectAdapter {
  const cfg = objectBindings(env);
  if (!cfg.TUPA_OBJECTS) throw Error('s3_not_configured');
  const region = cfg.TUPA_S3_REGION!,
    bucket = cfg.TUPA_S3_BUCKET!;
  const origin = cfg.TUPA_S3_ENDPOINT || 'https://s3.' + region + '.amazonaws.com';
  const limit = Number(cfg.TUPA_FILES_LIMIT_GB ?? 0);
  const client = new AwsClient({
    accessKeyId: cfg.TUPA_S3_ACCESS_KEY_ID!,
    secretAccessKey: cfg.TUPA_S3_SECRET_ACCESS_KEY!,
    service: 's3',
    region,
    ...(cfg.TUPA_S3_SESSION_TOKEN ? { sessionToken: cfg.TUPA_S3_SESSION_TOKEN } : {}),
  });
  const conditional: Record<string, string> = createOnly ? { 'If-None-Match': '*' } : {};
  async function request(
    method: string,
    key: string,
    query = '',
    body?: ArrayBuffer | string,
    headers: Record<string, string> = {},
    signal?: AbortSignal,
  ) {
    if (!/^(assets\/)?[a-f0-9-]{36}\/[a-f0-9]{64}(\/[a-f0-9]{64})?$/.test(key))
      throw Error('invalid_key');
    const signed = await client.sign(origin + '/' + bucket + '/' + key + query, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      redirect: 'manual',
    });
    const res = await send(signed, {
      redirect: 'manual',
      credentials: 'omit',
      signal: signal ?? AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 404 && method === 'GET') return null;
      throw Error('object_request_failed');
    }
    return res;
  }
  const upload = (id: string) => '?uploadId=' + encodeURIComponent(id);
  return {
    protocol: 'tupa.objects.v1',
    name: origin.endsWith('.backblazeb2.com')
      ? 'Backblaze B2'
      : origin.endsWith('.io.cloud.ovh.net') || origin.endsWith('.io.cloud.ovh.us')
        ? 'OVHcloud'
        : 'S3',
    ...(limit ? { limit: async () => limit * 1e9 } : {}),
    storage: {
      async get(key) {
        const res = await request('GET', key);
        if (!res) return null;
        if (Number(res.headers.get('Content-Length')) > 32 * 1024 * 1024) {
          await res.body?.cancel();
          throw Error('use_streaming_read');
        }
        return res.arrayBuffer();
      },
      async put(key, data, purpose) {
        const headers =
          purpose === 'original' && cfg.TUPA_S3_STORAGE_CLASS
            ? { ...conditional, 'x-amz-storage-class': cfg.TUPA_S3_STORAGE_CLASS }
            : conditional;
        await (await request('PUT', key, '', data, headers))?.body?.cancel();
      },
      async delete(key) {
        await (await request('DELETE', key))?.body?.cancel();
      },
      async range(key, size, start, end, signal) {
        const res = await request(
          'GET',
          key,
          '',
          undefined,
          { Range: 'bytes=' + start + '-' + (end - 1) },
          signal,
        );
        if (!res) return null;
        if (
          res.status !== 206 ||
          res.headers.get('content-range') !== 'bytes ' + start + '-' + (end - 1) + '/' + size ||
          !res.body
        ) {
          await res.body?.cancel();
          throw Error('invalid_range_response');
        }
        return res.body;
      },
      multipart: {
        async start(key) {
          const res = await request(
            'POST',
            key,
            '?uploads=',
            undefined,
            cfg.TUPA_S3_STORAGE_CLASS ? { 'x-amz-storage-class': cfg.TUPA_S3_STORAGE_CLASS } : {},
          );
          const id = /<UploadId>([^<]+)<\/UploadId>/.exec(await res!.text())?.[1];
          if (!id) throw Error('invalid_multipart_response');
          return id.replaceAll('&amp;', '&');
        },
        async part(key, id, number, data) {
          const res = await request(
            'PUT',
            key,
            upload(id) + '&partNumber=' + number,
            data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
              ? data.buffer
              : data.slice().buffer,
          );
          const tag = res!.headers.get('etag');
          await res!.body?.cancel();
          if (!tag) throw Error('missing_part_etag');
          return tag;
        },
        async complete(key, id, tags) {
          const xml =
            '<CompleteMultipartUpload>' +
            tags
              .map(
                (tag, i) =>
                  '<Part><PartNumber>' +
                  (i + 1) +
                  '</PartNumber><ETag>' +
                  escapeXml(tag) +
                  '</ETag></Part>',
              )
              .join('') +
            '</CompleteMultipartUpload>';
          const res = await request('POST', key, upload(id), xml, {
            'Content-Type': 'application/xml',
            ...conditional,
          });
          // S3 can report an error in a successful HTTP response.
          const reply = await res!.text();
          if (!/<CompleteMultipartUploadResult[\s>]/.test(reply) || /<Error[\s>]/.test(reply))
            throw Error('multipart_completion_failed');
        },
        async abort(key, id) {
          await (await request('DELETE', key, upload(id)))?.body?.cancel();
        },
      },
    },
  };
}
