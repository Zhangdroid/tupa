import { AwsClient } from 'aws4fetch';
import { objectBindings, type StorageEnv } from './config.ts';
import type { ObjectAdapter } from './contracts';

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
  async function call(method: string, key: string, body?: ArrayBuffer) {
    if (!/^(assets\/)?[a-f0-9-]{36}\/[a-f0-9]{64}(\/[a-f0-9]{64})?$/.test(key))
      throw Error('invalid_key');
    const signed = await client.sign(origin + '/' + bucket + '/' + key, {
      method,
      ...(body ? { body } : {}),
      ...(method === 'PUT' && createOnly ? { headers: { 'If-None-Match': '*' } } : {}),
      redirect: 'manual',
    });
    const res = await send(signed, {
      redirect: 'manual',
      credentials: 'omit',
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 404 && method === 'GET') return null;
      throw Error('object_request_failed');
    }
    if (method === 'GET') return res.arrayBuffer();
    await res.body?.cancel();
    return null;
  }
  return {
    protocol: 'tupa.objects.v1',
    name: origin.endsWith('.backblazeb2.com') ? 'Backblaze B2' : 'S3',
    ...(limit ? { limit: async () => limit * 1e9 } : {}),
    storage: {
      get: (key) => call('GET', key),
      async put(key, data) {
        await call('PUT', key, data);
      },
      async delete(key) {
        await call('DELETE', key);
      },
    },
  };
}
