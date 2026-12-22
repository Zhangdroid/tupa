import { hash, uuid } from '@tupa/schemas';
import {
  projectionAutomationAccess,
  type ProjectionAutomationAccess,
} from '@tupa/schemas/automation';
import { draftContent } from '@tupa/schemas/reviewed-drafts';
import { assetHash } from './assets';
import { canonicalScope } from './access-lock';
import { uuid7 } from './uuid';
import type { TupaClient } from './index';
import type { OfflineReplica, ReplicaScope } from './offline';
import type { ProjectionCache } from './projections';

type Current = (ruleId: string, key: string) => ProjectionAutomationAccess | undefined;
type Entry = { key: string; revision: string; values: Record<string, string | number | boolean> };
export interface ProjectionTaskPreview {
  ruleId: string;
  appId: string;
  key: string;
  revision: string;
  title: string;
  fingerprint: string;
}
type Review = { access: string; preview: string; source: string };
function digest(value: unknown) {
  return assetHash(new TextEncoder().encode(JSON.stringify(value)).buffer);
}

// Trusted host only. Live view access, a separate exact local rule and the
// final confirmation are each necessary. A recipient never gets a login.
export class ProjectionAutomation {
  readonly #owner: TupaClient;
  readonly #session;
  readonly #token;
  readonly #replica: OfflineReplica;
  readonly #cache: ProjectionCache<Entry>;
  readonly #current: Current;
  readonly #scope: ReplicaScope;
  #generation = 0;
  readonly #reviews = new Map<string, Review>();

  constructor(
    owner: TupaClient,
    replica: OfflineReplica,
    cache: ProjectionCache<Entry>,
    scope: ReplicaScope,
    current: Current,
  ) {
    this.#scope = canonicalScope(scope);
    if (scope.grantId !== undefined) throw Error('invalid_automation_scope');
    replica.assertScope(this.#scope);
    // Reject host mismatch before ever reading an entry.
    if (owner.homeOrigin !== this.#scope.origin) throw Error('invalid_automation_scope');
    this.#owner = owner;
    this.#session = owner.credentials;
    this.#token = this.#session.accessToken;
    this.#replica = replica;
    this.#cache = cache;
    this.#current = current;
  }

  clear() {
    this.#generation++;
    this.#reviews.clear();
  }
  cancel(preview: ProjectionTaskPreview) {
    this.#reviews.delete(preview.fingerprint);
  }

  #permission(ruleId: string, key: string) {
    const access = projectionAutomationAccess.safeParse(this.#current(ruleId, key)).data;
    if (
      !access ||
      access.expiresAt <= Date.now() ||
      access.origin !== this.#scope.origin ||
      access.accountId !== this.#scope.accountId ||
      access.zoneId !== this.#scope.zoneId ||
      access.key !== key ||
      access.rule.id !== ruleId ||
      this.#owner.credentials !== this.#session ||
      this.#session.accessToken !== this.#token
    )
      throw Error('automation_access_denied');
    return access;
  }
  #check(access: ProjectionAutomationAccess) {
    if (JSON.stringify(this.#permission(access.rule.id, access.key)) !== JSON.stringify(access))
      throw Error('review_changed');
    const snapshot = this.#cache.verified({
      id: access.grantId,
      scope: access.scope,
      purpose: access.purpose,
      expiresAt: access.expiresAt,
    });
    if (!snapshot) throw Error('automation_access_denied');
    const entry = snapshot.items.find((row) => row.key === access.key);
    return entry && entry.values[access.rule.field] === access.rule.equals
      ? entry.revision
      : undefined;
  }

  async #refresh(access: ProjectionAutomationAccess) {
    const [personal, { items }] = await Promise.all([
      this.#owner.account(),
      this.#owner.projectionGrants(),
    ]);
    if (personal.id !== access.accountId || personal.zoneId !== access.zoneId)
      throw Error('automation_access_denied');
    await this.#cache.refresh();
    if (
      !items.some(
        (grant) =>
          grant.id === access.grantId &&
          grant.appId === access.appId &&
          grant.scope === access.scope &&
          grant.purpose === access.purpose &&
          grant.expiresAt > Date.now(),
      )
    )
      throw Error('automation_access_denied');
    return this.#check(access);
  }

  async preview(ruleId: string, key: string) {
    const generation = this.#generation;
    const access = this.#permission(uuid.parse(ruleId), hash.parse(key));
    const revision = await this.#refresh(access);
    if (!revision) return { state: 'ineligible' as const };
    const { appId, rule } = access;
    const draft = draftContent.parse({ type: 'tupa.task', payload: { title: rule.title } });
    if (draft.type !== 'tupa.task') throw Error('invalid_automation_output');
    // Stable across edits and same-scope renewal. No caller-controlled title,
    // identifier or source text is included in the stored provenance.
    const source =
      'projection-task:v1:' + (await digest([access.zoneId, appId, access.scope, ruleId, key]));
    const fingerprint = await digest([uuid7(), access, revision, source]);
    if (this.#check(access) !== revision || generation !== this.#generation)
      throw Error('review_changed');
    const existing = this.#replica.derivedId(rule.target, source);
    if (existing) return { state: 'existing' as const, id: existing };
    const preview = { ruleId, appId, key, revision, title: draft.payload.title, fingerprint };
    this.#reviews.set(fingerprint, {
      access: JSON.stringify(access),
      preview: JSON.stringify(preview),
      source,
    });
    return { state: 'review' as const, preview };
  }

  async approve(
    preview: ProjectionTaskPreview,
    decision: { action: 'create'; confirm: true; fingerprint: string },
  ) {
    if (
      decision?.action !== 'create' ||
      decision.confirm !== true ||
      decision.fingerprint !== preview.fingerprint
    )
      throw Error('automation_confirmation_required');
    const { fingerprint } = decision;
    const saved = this.#reviews.get(fingerprint);
    if (!saved || saved.preview !== JSON.stringify(preview)) throw Error('review_changed');
    const { ruleId, key, title, revision } = JSON.parse(saved.preview) as ProjectionTaskPreview;
    try {
      const access = this.#permission(ruleId, key);
      if (saved.access !== JSON.stringify(access) || (await this.#refresh(access)) !== revision)
        throw Error('review_changed');
      return this.#replica.createProjectedTaskOnce(title, saved.source, () => {
        if (this.#check(access) !== revision || this.#reviews.get(fingerprint) !== saved)
          throw Error('review_changed');
      });
    } catch (error) {
      this.#reviews.delete(fingerprint);
      throw error;
    }
  }
}
