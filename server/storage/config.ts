export const s3Keys = [
  'TUPA_S3_BUCKET',
  'TUPA_S3_REGION',
  'TUPA_S3_ACCESS_KEY_ID',
  'TUPA_S3_SECRET_ACCESS_KEY',
  'TUPA_S3_SESSION_TOKEN',
  'TUPA_S3_ENDPOINT',
  'TUPA_S3_STORAGE_CLASS',
  'TUPA_FILES_LIMIT_GB',
] as const;
export type StorageEnv = Partial<
  Record<'TUPA_OBJECTS' | (typeof s3Keys)[number], string | undefined>
>;
/**
 * How much the owner lets the bucket hold, since it cannot tell and a bill has no other brake.
 * B2 starts below its free 10 GB: https://www.backblaze.com/cloud-storage/pricing
 */
function filesLimit(env: StorageEnv) {
  const text = env.TUPA_FILES_LIMIT_GB || (env.TUPA_OBJECTS === 'b2' ? '9' : '');
  if (text && !/^[1-9]\d{0,5}$/.test(text))
    throw Error('TUPA_FILES_LIMIT_GB must be a whole number of gigabytes, such as 200.');
  return text;
}
/** Services that speak S3, by the name an operator chooses. The region tells the address. */
const services: Record<string, ((region: string) => string) | undefined> = {
  s3: undefined,
  ovh: (region) => 'https://s3.' + region + '.io.cloud.ovh.net',
  b2: (region) => 'https://s3.' + region + '.backblazeb2.com',
};
export const externalObjects = (env: StorageEnv) => Object.hasOwn(services, env.TUPA_OBJECTS ?? '');
export function objectPlan(env: StorageEnv) {
  const driver = env.TUPA_OBJECTS || 'default';
  if (driver === 'default') return { driver, required: [], missing: [] };
  if (!externalObjects(env))
    throw Error('Unknown TUPA_OBJECTS. Use default, s3, ovh, b2 or a host extension.');
  const required = s3Keys.slice(0, 4);
  const missing = required.filter((k) => !env[k]?.trim());
  if (env.TUPA_S3_BUCKET && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(env.TUPA_S3_BUCKET))
    throw Error('Invalid S3 bucket name.');
  if (env.TUPA_S3_REGION && !/^[a-z0-9-]{1,63}$/.test(env.TUPA_S3_REGION))
    throw Error('Invalid S3 region.');
  if (env.TUPA_S3_STORAGE_CLASS && (env.TUPA_S3_STORAGE_CLASS !== 'STANDARD_IA' || driver === 'b2'))
    throw Error('Use STANDARD_IA with an S3 provider that supports it.');
  if (driver === 'b2' && env.TUPA_S3_ENDPOINT)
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
  const limit = filesLimit(env);
  return { driver, required, missing, ...(limit ? { limitGB: Number(limit) } : {}) };
}
export function objectBindings(env: StorageEnv): Record<string, string> {
  const { driver, missing } = objectPlan(env);
  if (driver === 'default') return {};
  if (missing.length) throw Error('Missing ' + missing.join(', '));
  const limit = filesLimit(env);
  const endpoint = env.TUPA_S3_ENDPOINT || services[driver]?.(env.TUPA_S3_REGION!);
  return {
    TUPA_OBJECTS: 's3',
    ...Object.fromEntries(s3Keys.filter((k) => env[k]).map((k) => [k, env[k]!])),
    ...(limit ? { TUPA_FILES_LIMIT_GB: limit } : {}),
    ...(endpoint ? { TUPA_S3_ENDPOINT: endpoint } : {}),
  };
}
