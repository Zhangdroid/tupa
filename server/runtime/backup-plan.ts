// Operator input only. No browser can choose a repository, source or credential.
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { isAbsolute, relative, sep } from 'node:path';
import { backupPolicy, defaultBackupPolicy, targetId } from '@tupa/schemas/backups';

const path = z.string().refine(isAbsolute);
const common = {
  id: targetId,
  passwordFile: path,
  policy: backupPolicy.partial().optional(),
};
const remote = {
  ...common,
  bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
  credentialsFile: path,
};
const schema = z.strictObject({
  version: z.literal(1),
  source: z.enum(['local', 's3', 'd1']),
  targets: z
    .array(
      z.discriminatedUnion('kind', [
        z.strictObject({ ...common, kind: z.literal('local'), directory: path }),
        z.strictObject({
          ...remote,
          kind: z.literal('r2'),
          account: z.string().regex(/^[a-f0-9]{32}$/),
        }),
        z.strictObject({
          ...remote,
          kind: z.literal('s3'),
          region: z.string().regex(/^[a-z0-9-]{1,63}$/),
          endpoint: z.string().refine((value) => {
            const u = URL.parse(value);
            return (
              u &&
              u.origin === value &&
              (u.protocol === 'https:' ||
                (u.protocol === 'http:' &&
                  ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname)))
            );
          }),
        }),
      ]),
    )
    .min(1),
});
export const credentials = z.strictObject({
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
  AWS_SESSION_TOKEN: z.string().min(1).optional(),
});
export function contains(root: string, file: string) {
  const diff = relative(root, file);
  return !isAbsolute(diff) && diff !== '..' && !diff.startsWith('..' + sep);
}

export function parsePlan(value: unknown, env: NodeJS.ProcessEnv = {}) {
  const plan = schema.parse(value);
  const sourceIdentity =
    plan.source === 'd1' ? [env.CLOUDFLARE_ACCOUNT_ID, env.TUPA_D1_DATABASE_ID] : [env.TUPA_DATA];
  if (plan.source !== 'local')
    sourceIdentity.push(env.TUPA_S3_BUCKET, env.TUPA_S3_ENDPOINT, env.TUPA_S3_REGION);
  const ids = new Set<string>();
  const locations = new Set<string>();
  const targets = plan.targets.map((t) => {
    const endpoint =
      t.kind === 'r2'
        ? 'https://' + t.account + '.r2.cloudflarestorage.com'
        : t.kind === 's3'
          ? t.endpoint
          : null;
    const location = t.kind === 'local' ? t.directory : 's3:' + endpoint + '/' + t.bucket;
    if (ids.has(t.id) || locations.has(location)) throw Error('duplicate_destination');
    ids.add(t.id);
    locations.add(location);
    return {
      ...t,
      location,
      policy: backupPolicy.parse({ ...defaultBackupPolicy, ...t.policy }),
      binding: createHash('sha256')
        .update(JSON.stringify([plan.source, sourceIdentity, t.kind, location]))
        .digest('hex'),
    };
  });
  return { source: plan.source, targets };
}
