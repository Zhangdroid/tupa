import type { RecordTypeDeclaration } from '@tupa/schemas/apps';
import { installedManifest } from '../apps/declarations';
import {
  digest,
  requireThat,
  type Arg,
  type Platform,
  type Principal,
  type Statement,
} from '../core/platform';
import type { AppToolSet, Write } from './contracts';

// Only the built-in assistant can plan these writes. There is no matching
// OAuth permission and owners cannot use this path to target a shared zone.
export function personalSet(app: string, types: string[]): AppToolSet {
  return {
    app,
    header: null,
    label: app,
    types: types.filter((type) => type.startsWith(app + '.') && !type.startsWith('tupa.')),
    tools: [],
  };
}

export const fingerprint = (spec: RecordTypeDeclaration) => digest(JSON.stringify(spec));

// Match the SDK's oldest live directory, including after concurrent offline
// creation. The model never selects a zone. Guest-shared lists are ineligible.
const destination = `SELECT z.id FROM zones z WHERE z.space=? AND
  CASE WHEN ? IS NULL THEN z.name='Personal' ELSE EXISTS(
    SELECT 1 FROM records r WHERE r.zone=z.id AND r.type=? AND r.deleted=0) END
  ORDER BY z.id LIMIT 1`;

export async function home(platform: Platform, p: Principal, directory?: string) {
  const [row] = await platform.db.all<{ id: string }>(
    destination,
    p.space,
    directory ?? null,
    directory ?? null,
  );
  requireThat(row || directory, 404, 'zone_not_found');
  return row?.id;
}

export const editableFields = (spec: RecordTypeDeclaration) =>
  spec.creates?.fields.filter((key) => spec.suggests.includes(key)) ?? [];

// A link that nobody has used yet counts too, because someone can join at any moment.
const unshared = `NOT EXISTS(SELECT 1 FROM (SELECT ? AS zone) here WHERE
  EXISTS(SELECT 1 FROM grants g WHERE g.zone=here.zone AND g.expires>unixepoch('subsec')*1000)
  OR EXISTS(SELECT 1 FROM zone_members m WHERE m.zone=here.zone)
  OR EXISTS(SELECT 1 FROM zone_invites i WHERE i.zone=here.zone AND i.expires>unixepoch('subsec')*1000))`;

async function checkedGuard(
  platform: Platform,
  condition: string,
  params: Arg[],
): Promise<Statement> {
  const [row] = await platform.db.all<{ valid: number }>(
    'SELECT ' + condition + ' AS valid',
    ...params,
  );
  requireThat(row?.valid, 409, 'changed_since');
  return ['INSERT INTO change_set_guard(valid) SELECT ' + condition, ...params];
}

// Restoring previous private values is an owner action, even after uninstall.
// A new share must not expose those values to guests or members.
export const checkPrivateUndo = (platform: Platform, zone: string) =>
  checkedGuard(platform, unshared, [zone]);

export async function checkDeclaration(
  platform: Platform,
  p: Principal,
  app: string,
  type: string,
  edits: Extract<Write, { kind: 'create' | 'update' }>[],
  zone: string,
  header?: string,
): Promise<Statement> {
  const installed = await installedManifest(platform.db, p.user, app);
  const spec = installed?.manifest.types[type];
  const revision = spec && (await fingerprint(spec));
  requireThat(
    installed && spec?.creates && edits.every((edit) => edit.declaration === revision),
    409,
    'changed_since',
  );
  const editable = editableFields(spec);
  for (const edit of edits) {
    const allowed = edit.kind === 'create' ? spec.creates.fields : editable;
    const keys =
      edit.kind === 'create'
        ? Object.keys(edit.payload)
        : [...Object.keys(edit.patch), ...edit.unset];
    requireThat(keys.length && keys.every((key) => allowed.includes(key)), 422, 'field_forbidden');
  }
  const directory = spec.creates.directory ?? null;
  requireThat(!header || header === directory, 409, 'changed_since');
  const condition = `EXISTS(SELECT 1 FROM apps WHERE owner=? AND app=? AND manifest=?)
    AND (${destination}) IS ?
    AND ${unshared}`;
  const params = [
    p.user,
    app,
    installed.raw,
    p.space,
    directory,
    directory,
    header ? null : zone,
    zone,
  ];
  return checkedGuard(platform, condition, params);
}
