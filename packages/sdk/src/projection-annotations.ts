import {
  annotationFields,
  projectionNote,
  type AnnotationFields,
} from '@tupa/schemas/projection-annotations';
import { entryHeader, type ProjectionGrant } from '@tupa/schemas/projections';
import type { CloudRecord, Payload } from '@tupa/schemas';
import { assetHash } from './assets';
import type { TupaClient } from './index';
import { OfflineReplica, type OfflineSQLite } from './offline';
import type { ProjectionCache } from './projections';

const type = 'tupa.projectionNote';
type Entry = { key: string; revision: string };
type Identity = { origin: string; accountId: string; appId: string; grantId: string };
function digest(value: unknown) {
  return assetHash(new TextEncoder().encode(JSON.stringify(value)).buffer);
}
type Selected = { id: string; updatedAt: string };
export type AnnotationStatus = Selected & {
  state: 'attached' | 'changed' | 'detached' | 'previous-scope';
  pending: boolean;
  scope: string;
};
export type AnnotationCopy = {
  source: Selected & { scope: string };
  target: Entry;
  fingerprint: string;
};
type Review = Selected & { priorRevision: string; confirm: true };

function fields(input: AnnotationFields) {
  const result: Payload = {};
  for (const [key, value] of Object.entries(annotationFields.parse(input)))
    if (value !== undefined) result[key] = value;
  if (!Object.keys(result).length) throw Error('empty_annotation');
  return result;
}

/** Account-side companion. Only the host's projection fetcher receives a view bearer.
 * The owner client and the Personal replica must stay out of the recipient app. */
export class ProjectionAnnotations<T extends Entry> {
  readonly #owner: TupaClient;
  readonly #session;
  readonly #token;
  readonly #cache: ProjectionCache<T>;
  readonly #replica: OfflineReplica;
  readonly #namespace: string;
  readonly #identity: readonly string[];
  readonly #grant: ProjectionGrant;
  private constructor(
    owner: TupaClient,
    cache: ProjectionCache<T>,
    replica: OfflineReplica,
    namespace: string,
    identity: readonly string[],
    grant: ProjectionGrant,
  ) {
    this.#owner = owner;
    this.#session = owner.credentials;
    this.#token = owner.credentials.accessToken;
    this.#cache = cache;
    this.#replica = replica;
    this.#namespace = namespace;
    this.#identity = identity;
    this.#grant = grant;
  }
  static async open<T extends Entry>(
    db: OfflineSQLite,
    owner: TupaClient,
    cache: ProjectionCache<T>,
    identity: Identity,
  ) {
    const { origin, accountId, appId, grantId } = identity;
    const session = owner.credentials;
    const token = session.accessToken;
    const personal = await owner.account();
    if (personal.id !== accountId) throw Error('annotation_account_mismatch');
    const grant = (await owner.projectionGrants()).items.find(
      (g) => g.id === grantId && g.appId === appId,
    );
    if (!grant || grant.expiresAt <= Date.now()) throw Error('annotation_grant_unavailable');
    const scope = { origin, accountId, zoneId: personal.zoneId };
    // TupaClient pins host, account and session here. /me always resolves Personal.
    const replica = new OfflineReplica(db, scope, owner);
    const base = [
      'annotation:v1',
      new URL(origin).origin,
      accountId,
      personal.zoneId,
      appId,
      grant.purpose,
    ];
    const namespace = await digest([...base, grant.scope]);
    if (owner.credentials !== session || owner.credentials.accessToken !== token)
      throw Error('session_changed');
    return new ProjectionAnnotations(owner, cache, replica, namespace, base, grant);
  }
  private check() {
    if (
      this.#owner.credentials !== this.#session ||
      this.#owner.credentials.accessToken !== this.#token
    )
      throw Error('session_changed');
  }
  private current() {
    this.check();
    const page = this.#cache.verified(this.#grant);
    if (!page) throw Error('annotation_grant_unavailable');
    return page;
  }
  private entry(input: Entry) {
    const { key, revision } = entryHeader.parse({ key: input.key, revision: input.revision });
    if (!this.current().items.some((row) => row.key === key && row.revision === revision))
      throw Error('annotation_entry_changed');
    return { key, revision };
  }
  private extract(record: CloudRecord, namespace = this.#namespace) {
    if (record.deleted || record.type !== type) return;
    const parsed = projectionNote.safeParse(record.payload).data;
    if (!parsed || parsed.annotationV1?.namespace !== namespace) return;
    const { key, annotationV1 } = parsed;
    return {
      key,
      id: record.id,
      updatedAt: record.updatedAt,
      priorRevision: annotationV1.revision,
      values: annotationV1.values,
    };
  }
  private selected(entry: Entry, expected: Selected) {
    const { key } = this.entry(entry);
    const record = this.#replica.get(expected.id);
    const note = record && this.extract(record);
    if (!note || note.key !== key || note.updatedAt !== expected.updatedAt)
      throw Error('annotation_changed');
    return note;
  }
  private async verify() {
    this.check();
    await this.#cache.refresh();
    const { items } = await this.#owner.projectionGrants();
    this.check();
    const { id, appId, scope, purpose } = this.#grant;
    if (
      !items.some(
        (g) =>
          g.id === id &&
          g.appId === appId &&
          g.scope === scope &&
          g.purpose === purpose &&
          g.expiresAt > Date.now(),
      )
    )
      throw Error('annotation_grant_unavailable');
    return this.current();
  }
  private async namespaceFor(scope: string) {
    return digest([...this.#identity, entryHeader.shape.key.parse(scope)]);
  }

  private *local(namespace: string) {
    const pending = new Set(this.#replica.pending().map((edit) => edit.id));
    let after = '';
    for (;;) {
      const batch = this.#replica.list({ type, after, limit: 100 });
      for (const row of batch) {
        const note = this.extract(row, namespace);
        if (note) yield { ...note, pending: pending.has(note.id) };
      }
      if (batch.length < 100) break;
      after = batch.at(-1)!.id;
    }
  }

  // Compare Personal notes to one complete, freshly verified destination.
  // Only the original account, host, app and purpose can name an old namespace.
  async health(scope = this.#grant.scope): Promise<AnnotationStatus[]> {
    const namespace = await this.namespaceFor(scope);
    const page = await this.verify();
    const current = new Map(page.items.map((item) => [item.key, item.revision]));
    const result: AnnotationStatus[] = [];
    for (const { id, updatedAt, pending, key, priorRevision } of this.local(namespace)) {
      const revision = current.get(key);
      let state: AnnotationStatus['state'] = 'attached';
      if (namespace !== this.#namespace) state = 'previous-scope';
      else if (revision === undefined) state = 'detached';
      else if (revision !== priorRevision) state = 'changed';
      result.push({ scope, id, updatedAt, pending, state });
    }
    this.current();
    return result;
  }

  private async prepare(source: AnnotationCopy['source'], target: Entry) {
    const { scope, id, updatedAt } = source;
    const destination = entryHeader.parse({ key: target.key, revision: target.revision });
    const namespace = await this.namespaceFor(scope);
    await this.verify();
    const record = this.#replica.get(id);
    const note = record && this.extract(record, namespace);
    if (!record || !note || note.updatedAt !== updatedAt) throw Error('annotation_changed');
    const check = () => {
      this.entry(destination);
      if (
        namespace === this.#namespace &&
        this.current().items.some((item) => item.key === note.key)
      )
        throw Error('annotation_still_attached');
    };
    const fingerprint = await digest([
      'annotation-copy:v1',
      this.#namespace,
      this.#grant.id,
      record,
      destination,
    ]);
    check();
    if (JSON.stringify(this.#replica.get(id)) !== JSON.stringify(record))
      throw Error('annotation_changed');
    return {
      record,
      values: note.values,
      check,
      preview: { source: { scope, id, updatedAt }, target: destination, fingerprint },
    };
  }
  async previewCopy(source: AnnotationCopy['source'], target: Entry): Promise<AnnotationCopy> {
    return (await this.prepare(source, target)).preview;
  }
  async copy(preview: AnnotationCopy, decision: { confirm: true; fingerprint: string }) {
    const { confirm, fingerprint } = decision;
    if (confirm !== true || fingerprint !== preview.fingerprint)
      throw Error('annotation_confirmation_required');
    const plan = await this.prepare(preview.source, preview.target);
    if (plan.preview.fingerprint !== fingerprint) throw Error('annotation_changed');
    const { key, revision } = plan.preview.target;
    return this.#replica.createDerivedOnce(
      plan.record,
      {
        type,
        source: 'annotation-copy:v1:' + fingerprint,
        payload: {
          key,
          annotationV1: { namespace: this.#namespace, revision, values: fields(plan.values) },
        },
      },
      plan.check,
    );
  }

  /** Joined display requires fresh online checks. Never cache these results. */
  async view() {
    const page = await this.verify();
    const items = page.items.map(({ key, revision }) => ({
      key,
      revision,
      notes: [] as (Selected & { pending: boolean; values: AnnotationFields })[],
      review: [] as (Selected & { pending: boolean; priorRevision: string })[],
    }));
    const byKey = new Map(items.map((item) => [item.key, item]));
    for (const note of this.local(this.#namespace)) {
      const item = byKey.get(note.key);
      if (!item) continue;
      const { id, updatedAt, pending, priorRevision, values } = note;
      const state = { id, updatedAt, pending };
      if (item.revision === priorRevision) item.notes.push({ ...state, values });
      else item.review.push({ ...state, priorRevision });
    }
    this.current();
    return items;
  }
  /** Local writes stay queued on transport failure or loss of the source grant. */
  create(entry: Entry, values: AnnotationFields) {
    const { key, revision } = this.entry(entry);
    return this.#replica.create(type, {
      key,
      annotationV1: { namespace: this.#namespace, revision, values: fields(values) },
    }).id;
  }
  replace(entry: Entry, expected: Selected, values: AnnotationFields) {
    const note = this.selected(entry, expected);
    if (note.priorRevision !== entry.revision) throw Error('annotation_review_required');
    this.#replica.update(note.id, {
      annotationV1: {
        namespace: this.#namespace,
        revision: entry.revision,
        values: fields(values),
      },
    });
  }
  async inspect(entry: Entry, expected: Selected) {
    await this.verify();
    const note = this.selected(entry, expected);
    return { priorRevision: note.priorRevision, values: note.values };
  }
  async reaffirm(entry: Entry, review: Review) {
    await this.verify();
    const note = this.selected(entry, review);
    if (review.confirm !== true || review.priorRevision !== note.priorRevision)
      throw Error('annotation_review_required');
    this.#replica.update(note.id, {
      annotationV1: {
        namespace: this.#namespace,
        revision: entry.revision,
        values: fields(note.values),
      },
    });
  }
  remove(entry: Entry, expected: Selected) {
    this.#replica.delete(this.selected(entry, expected).id);
  }
  sync() {
    this.check();
    return this.#replica.sync();
  }
}
