export const s3Keys = [
  'TUPA_S3_BUCKET',
  'TUPA_S3_REGION',
  'TUPA_S3_ACCESS_KEY_ID',
  'TUPA_S3_SECRET_ACCESS_KEY',
  'TUPA_S3_SESSION_TOKEN',
  'TUPA_S3_ENDPOINT',
] as const;
export type StorageEnv = Partial<
  Record<'TUPA_OBJECTS' | (typeof s3Keys)[number], string | undefined>
>;
/** Services that speak S3, by the name an operator chooses. The region tells the address. */
const services: Record<string, ((region: string) => string) | undefined> = {
  s3: undefined,
  b2: (region) => 'https://s3.' + region + '.backblazeb2.com',
};
export const externalObjects = (env: StorageEnv) => Object.hasOwn(services, env.TUPA_OBJECTS ?? '');
export function objectPlan(env: StorageEnv) {
  const driver = env.TUPA_OBJECTS || 'default';
  if (driver === 'default') return { driver, required: [], missing: [] };
  if (!externalObjects(env))
    throw Error('Unknown TUPA_OBJECTS. Use default, s3, b2 or a host extension.');
  const required = s3Keys.slice(0, 4);
  const missing = required.filter((k) => !env[k]?.trim());
  if (env.TUPA_S3_BUCKET && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(env.TUPA_S3_BUCKET))
    throw Error('Invalid S3 bucket name.');
  if (env.TUPA_S3_REGION && !/^[a-z0-9-]{1,63}$/.test(env.TUPA_S3_REGION))
    throw Error('Invalid S3 region.');
  if (services[driver] && env.TUPA_S3_ENDPOINT)
    throw Error('Leave TUPA_S3_ENDPOINT empty. The region tells the address of ' + driver + '.');
  if (env.TUPA_S3_ENDPOINT) {
    let u;
    try {
      u = new URL(env.TUPA_S3_ENDPOINT);
    } catch {
      throw Error('Invalid S3 endpoint.');
    }
    if (
      u.origin !== env.TUPA_S3_ENDPOINT ||
      !(
        u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
      )
    )
      throw Error('Use an HTTPS S3 origin without paths or credentials.');
  }
  return { driver, required, missing };
}
export function objectBindings(env: StorageEnv): Record<string, string> {
  const { driver, missing } = objectPlan(env);
  if (driver === 'default') return {};
  if (missing.length) throw Error('Missing ' + missing.join(', '));
  const endpoint = services[driver]?.(env.TUPA_S3_REGION!);
  return {
    TUPA_OBJECTS: 's3',
    ...Object.fromEntries(s3Keys.filter((k) => env[k]).map((k) => [k, env[k]!])),
    ...(endpoint ? { TUPA_S3_ENDPOINT: endpoint } : {}),
  };
}
