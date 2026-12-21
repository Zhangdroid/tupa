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
type Selected = { id: string; updatedAt: string };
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
  readonly #grant: ProjectionGrant;
  private constructor(
    owner: TupaClient,
    cache: ProjectionCache<T>,
    replica: OfflineReplica,
    namespace: string,
    grant: ProjectionGrant,
  ) {
    this.#owner = owner;
    this.#session = owner.credentials;
    this.#token = owner.credentials.accessToken;
    this.#cache = cache;
    this.#replica = replica;
    this.#namespace = namespace;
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
    const namespace = await assetHash(
      new TextEncoder().encode(
        JSON.stringify([
          'annotation:v1',
          new URL(origin).origin,
          accountId,
          personal.zoneId,
          appId,
          grant.purpose,
          grant.scope,
        ]),
      ).buffer,
    );
    if (owner.credentials !== session || owner.credentials.accessToken !== token)
      throw Error('session_changed');
    return new ProjectionAnnotations(owner, cache, replica, namespace, grant);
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
  private extract(record: CloudRecord) {
    if (record.deleted || record.type !== type) return;
    const parsed = projectionNote.safeParse(record.payload).data;
    if (!parsed || parsed.annotationV1?.namespace !== this.#namespace) return;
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
  /** Joined display requires fresh online checks. Never cache these results. */
  async view() {
    const page = await this.verify();
    const pending = new Set(this.#replica.pending().map((edit) => edit.id));
    const items = page.items.map(({ key, revision }) => ({
      key,
      revision,
      notes: [] as (Selected & { pending: boolean; values: AnnotationFields })[],
      review: [] as (Selected & { pending: boolean; priorRevision: string })[],
    }));
    const byKey = new Map(items.map((item) => [item.key, item]));
    let after = '';
    for (;;) {
      const batch = this.#replica.list({ type, after, limit: 100 });
      for (const row of batch) {
        const note = this.extract(row);
        if (!note) continue;
        const item = byKey.get(note.key);
        if (!item) continue;
        const { id, updatedAt, priorRevision, values } = note;
        const state = { id, updatedAt, pending: pending.has(id) };
        if (item.revision === priorRevision) item.notes.push({ ...state, values });
        else item.review.push({ ...state, priorRevision });
      }
      if (batch.length < 100) break;
      after = batch.at(-1)!.id;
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
