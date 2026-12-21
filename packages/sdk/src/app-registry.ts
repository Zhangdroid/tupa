import { uuid } from '@tupa/schemas';
import { appRelease, planAppLifecycle, type AppRelease } from '@tupa/schemas/app-lifecycle';
import { appManifest } from '@tupa/schemas/app-manifests';
import { authorizations, type NamedGrant } from '@tupa/schemas/authorizations';
import { validateBuiltinAppManifest } from './app-manifests';
import { assetHash } from './assets';
import type { Credentials, TupaClient } from './index';
import type { OfflineSQLite } from './offline';

const schema = `CREATE TABLE IF NOT EXISTS tupa_app_registry_v1 (
 profile TEXT NOT NULL, app TEXT NOT NULL, revision INTEGER NOT NULL,
 version TEXT, document TEXT, decision TEXT NOT NULL, reviewed INTEGER NOT NULL,
 PRIMARY KEY(profile,app,revision)
);`;

function release(value: unknown): AppRelease {
  const result = appRelease.safeParse(value);
  if (!result.success) throw Error('invalid_app_release');
  return result.data;
}

function describe(grant: NamedGrant, next: AppRelease | null) {
  if (!next) return 'retained_after_removal';
  const requests = next.manifest.requests;
  // Installed declarations live on the server. See TupaClient.apps().
  if (grant.kind === 'proposal' || grant.kind === 'app') return 'not_described';
  if (grant.kind === 'projection')
    return requests.some((r) => r.kind === 'projection' && r.purpose === grant.purpose)
      ? 'declared'
      : 'outside_declaration';
  if (!('policy' in grant.access)) return 'not_described';
  const policy = grant.access.policy;
  const matched = requests.some(
    (r) =>
      r.kind === 'evidence' &&
      r.policy.kind === policy.kind &&
      (!grant.allowMcp || r.allowMcp) &&
      policy.recordTypes.every((type) => r.policy.recordTypes.some((value) => value === type)),
  );
  return matched ? 'declared' : 'outside_declaration';
}

function digest(data: unknown) {
  return assetHash(new TextEncoder().encode(JSON.stringify(data)).buffer);
}

function entry(row: Record<string, unknown>) {
  const appId = appManifest.shape.appId.parse(row.app);
  if (row.document !== null && typeof row.document !== 'string')
    throw Error('invalid_app_registry');
  const current = row.document === null ? null : release(JSON.parse(row.document));
  if (current && current.manifest.appId !== appId) throw Error('invalid_app_registry');
  return { appId, revision: Number(row.revision), reviewedAt: Number(row.reviewed), current };
}

export type AppReview = Awaited<ReturnType<AppRegistry['preview']>>;

/** Private local declarations only. Never loads code, manages grants or touches app records. */
export class AppRegistry {
  readonly #owner: TupaClient;
  readonly #db: OfflineSQLite;
  readonly #credentials: Credentials;
  readonly #token: string;
  readonly #profile: string;

  private constructor(db: OfflineSQLite, owner: TupaClient, accountId: string) {
    this.#db = db;
    this.#owner = owner;
    this.#profile = JSON.stringify([owner.homeOrigin, accountId]);
    this.#credentials = owner.credentials;
    this.#token = owner.credentials.accessToken;
    db.exec(schema);
  }
  static async open(db: OfflineSQLite, owner: TupaClient) {
    const session = owner.credentials;
    const token = session.accessToken;
    const { id } = await owner.account();
    if (session !== owner.credentials || token !== session.accessToken)
      throw Error('session_changed');
    return new AppRegistry(db, owner, uuid.parse(id));
  }
  #check() {
    if (
      this.#owner.credentials !== this.#credentials ||
      this.#credentials.accessToken !== this.#token
    )
      throw Error('session_changed');
  }
  #latest(appId: string) {
    this.#check();
    return this.#db.all(
      'SELECT * FROM tupa_app_registry_v1 WHERE profile=? AND app=? ORDER BY revision DESC LIMIT 1',
      this.#profile,
      appId,
    )[0];
  }

  installed() {
    this.#check();
    return this.#db
      .all(
        `SELECT * FROM tupa_app_registry_v1 a WHERE profile=? AND document IS NOT NULL
      AND revision=(SELECT max(revision) FROM tupa_app_registry_v1 b WHERE b.profile=a.profile AND b.app=a.app)
      ORDER BY app`,
        this.#profile,
      )
      .map(entry);
  }
  history(appId: string, before = Number.MAX_SAFE_INTEGER) {
    this.#check();
    if (!Number.isSafeInteger(before) || before <= 0) throw Error('invalid_revision');
    return this.#db
      .all(
        `SELECT * FROM tupa_app_registry_v1 WHERE profile=? AND app=? AND revision<?
      ORDER BY revision DESC LIMIT 30`,
        this.#profile,
        appManifest.shape.appId.parse(appId),
        before,
      )
      .map(entry);
  }

  async preview(appId: string, candidate: unknown) {
    const id = appManifest.shape.appId.parse(appId);
    const next = candidate === null ? null : release(candidate);
    if (next && next.manifest.appId !== id) throw Error('app_id_mismatch');
    if (next && id.startsWith('tupa.')) validateBuiltinAppManifest(next.manifest);
    const row = this.#latest(id);
    const previous = row ? entry(row).current : null;
    const revision = row ? Number(row.revision) : 0;
    const plan = planAppLifecycle(previous, next);
    if (next && !plan.blocked.includes('release_reused')) {
      // A removal or intervening release must not allow changed access to be
      // smuggled back under a previously approved version.
      const [known] = this.#db.all(
        'SELECT * FROM tupa_app_registry_v1 WHERE profile=? AND app=? AND version=? LIMIT 1',
        this.#profile,
        id,
        next.metadata.release,
      );
      if (
        known &&
        planAppLifecycle(entry(known).current, next).blocked.includes('release_reused')
      ) {
        plan.status = 'blocked';
        plan.blocked.push('release_reused');
      }
    }
    const inventory = authorizations.parse(await this.#owner.authorizations());
    const grants = inventory.apps
      .filter((app) => app.appId === id)
      .flatMap((app) => app.grants)
      .map((grant) => ({ grant, coverage: describe(grant, next) }));
    const review = { version: 1 as const, appId: id, revision, previous, next, plan, grants };
    const fingerprint = await digest([this.#profile, review]);
    if (Number(this.#latest(id)?.revision ?? 0) !== revision) throw Error('app_review_changed');
    return { ...review, fingerprint };
  }

  async confirm(input: AppReview, decision: { confirm: true; fingerprint: string }) {
    this.#check();
    const { fingerprint, ...visible } = input;
    if (
      decision?.confirm !== true ||
      decision.fingerprint !== fingerprint ||
      (await digest([this.#profile, visible])) !== fingerprint
    )
      throw Error('app_confirmation_required');
    const row = this.#latest(visible.appId);
    if (row?.decision === fingerprint) return entry(row);
    const fresh = await this.preview(visible.appId, visible.next);
    if (fresh.fingerprint !== fingerprint) throw Error('app_review_changed');
    if (fresh.plan.status !== 'review') throw Error('app_change_unavailable');
    const { appId, revision, next } = fresh;
    this.#check();
    this.#db.run(
      `INSERT OR IGNORE INTO tupa_app_registry_v1(profile,app,revision,version,document,decision,reviewed)
      SELECT ?,?,?,nullif(?,''),nullif(?,''),?,? WHERE (SELECT coalesce(max(revision),0) FROM tupa_app_registry_v1 WHERE profile=? AND app=?)=?`,
      this.#profile,
      appId,
      revision + 1,
      next?.metadata.release ?? '',
      next ? JSON.stringify(next) : '',
      fingerprint,
      Date.now(),
      this.#profile,
      appId,
      revision,
    );
    const saved = this.#latest(appId);
    if (saved?.decision !== fingerprint) throw Error('app_review_changed');
    return entry(saved);
  }
}
