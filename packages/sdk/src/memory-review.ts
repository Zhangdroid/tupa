import {
  citedAnswer,
  memoryQuestion,
  type MemoryQuestion,
  type CitedAnswer,
  type MemoryAnswer,
} from '@tupa/schemas/memory-answer';
import { memoryLayers, type MemoryLayers } from '@tupa/schemas/memory-layers';
import { memoryDocument, type MemoryDocument } from '@tupa/schemas/memory-document';
import { evidenceRef, type Evidence, type EvidenceRef } from '@tupa/schemas/evidence';
import {
  memoryCandidate,
  memoryClaim,
  memoryDecision,
  memoryEvidencePage,
  memoryReviewScope,
  type MemoryCandidate,
  type MemoryDecision,
  type MemoryReviewScope,
} from '@tupa/schemas/memory-review';
import type { TupaClient } from './index';
import { assetHash } from './assets';
import { uuid7 } from './uuid';

export type {
  MemoryCandidate,
  MemoryDecision,
  MemoryReviewScope,
  MemoryQuestion,
  CitedAnswer,
  MemoryAnswer,
  MemoryLayers,
};
export type { MemoryDocument, MemoryProvenance } from '@tupa/schemas/memory-document';

function abstain(reason: Extract<MemoryAnswer, { state: 'abstained' }>['reason']): MemoryAnswer {
  return { version: 1, state: 'abstained', reason };
}

type Candidate = MemoryCandidate & {
  id: string;
  createdAt: number;
  restagedFrom?: string;
  replaces?: string;
  supersededBy?: string;
  state: 'pending' | 'confirmed' | 'withdrawn' | 'superseded';
};
export interface VisibleMemory extends Omit<MemoryCandidate, 'sources'> {
  id: string;
  state: 'pending' | 'confirmed';
  origin: 'inference' | 'correction';
  replaces?: string;
  evidence: Evidence[];
  conflicts: string[];
  fingerprint: string;
}
export type MemoryItem =
  | VisibleMemory
  | {
      id: string;
      state: 'stale' | 'unavailable' | 'expired' | 'withdrawn' | 'superseded';
    };

function hash(value: unknown) {
  return assetHash(new TextEncoder().encode(JSON.stringify(value)).buffer);
}
const keys = evidenceRef.keyof().options;
function matches(sources: EvidenceRef[], ref: EvidenceRef) {
  return sources.some((source) => keys.every((key) => source[key] === ref[key]));
}
function pin(client: TupaClient, scope: MemoryReviewScope) {
  const { origin, accountId, zoneId } = scope;
  client.syncProvider({ origin, accountId, zoneId });
  const session = client.credentials;
  const token = session.accessToken;
  return () => client.credentials === session && !!token && session.accessToken === token;
}

// Keep this on the trusted owner's side. The private draft set is never synced,
// logged, submitted to a model or used as an authorization cache.
export class MemoryReview {
  readonly #scope: MemoryReviewScope;
  readonly #owner: TupaClient;
  readonly #reader: TupaClient;
  readonly #current: () => boolean;
  readonly #sources: EvidenceRef[];
  readonly #grantExpiresAt: number;
  readonly #candidates = new Map<string, Candidate>();
  #revision = 0;
  private constructor(
    scope: MemoryReviewScope,
    owner: TupaClient,
    reader: TupaClient,
    current: () => boolean,
    sources: EvidenceRef[],
    grantExpiresAt: number,
  ) {
    this.#scope = scope;
    this.#owner = owner;
    this.#reader = reader;
    this.#current = current;
    this.#sources = sources;
    this.#grantExpiresAt = grantExpiresAt;
  }
  static async open(owner: TupaClient, reader: TupaClient, input: MemoryReviewScope) {
    const scope = memoryReviewScope.parse(input);
    const ownerCurrent = pin(owner, scope);
    const readerCurrent = pin(reader, scope);
    const current = () => ownerCurrent() && readerCurrent();
    if (!current() || (await owner.account()).id !== scope.accountId || !current())
      throw Error('memory_scope_changed');
    const grant = await selection(owner, scope);
    if (!current()) throw Error('memory_scope_changed');
    return new MemoryReview(scope, owner, reader, current, grant.sources, grant.expiresAt);
  }

  propose(input: MemoryCandidate) {
    const candidate = memoryCandidate.safeParse(input);
    if (
      !this.#current() ||
      !candidate.success ||
      !candidate.data.sources.every((ref) => matches(this.#sources, ref))
    )
      throw Error('invalid_memory_candidate');
    const id = uuid7();
    this.#candidates.set(id, { ...candidate.data, id, createdAt: Date.now(), state: 'pending' });
    this.#revision++;
    return id;
  }

  /** Return portable claim metadata after checking the exact live sources.
   * The caller controls persistence. A document carries no approval. */
  async document(id: string): Promise<MemoryDocument> {
    const revision = this.#revision;
    const candidate = this.#candidates.get(id);
    if (!candidate || candidate.state === 'withdrawn' || candidate.state === 'superseded')
      throw Error('memory_unavailable');
    const { createdAt, topic, claim, sources, replaces, restagedFrom, expiresAt } = candidate;
    const visible = (await this.inspect()).find((item) => item.id === id);
    if (
      !this.#current() ||
      this.#revision !== revision ||
      !visible ||
      !('evidence' in visible) ||
      (expiresAt !== undefined && expiresAt <= Date.now())
    )
      throw Error('memory_unavailable');
    return memoryDocument.parse({
      version: 1,
      id,
      createdAt,
      topic,
      claim,
      ...(expiresAt !== undefined && { expiresAt }),
      lineage: replaces
        ? { kind: 'correction', previous: replaces }
        : restagedFrom
          ? { kind: 'restaged', previous: restagedFrom }
          : { kind: 'inference' },
      provenance: { version: 1, scope: this.#scope, sources },
    });
  }

  /** A document is untrusted input. Reusing an ID or importing a decision
   * would let an old or forged copy overwrite the current review. */
  async restage(input: unknown) {
    const parsed = memoryDocument.safeParse(input);
    if (!parsed.success) throw Error('invalid_memory_document');
    const {
      id,
      claim,
      topic,
      provenance: { scope, sources },
      expiresAt,
    } = parsed.data;
    const revision = this.#revision;
    if (
      !this.#current() ||
      JSON.stringify(scope) !== JSON.stringify(this.#scope) ||
      !sources.every((ref) => matches(this.#sources, ref)) ||
      (expiresAt !== undefined && expiresAt <= Date.now())
    )
      throw Error('memory_unavailable');
    const live = await this.#resolve().catch(() => undefined);
    if (
      !live ||
      !this.#current() ||
      this.#revision !== revision ||
      live.expiresAt <= Date.now() ||
      (expiresAt !== undefined && expiresAt <= Date.now()) ||
      !sources.every((ref) => live.byDigest.has(ref.digest))
    )
      throw Error('memory_unavailable');
    const next = this.propose({
      claim,
      topic,
      sources,
      ...(expiresAt !== undefined && { expiresAt }),
    });
    this.#candidates.get(next)!.restagedFrom = id;
    return next;
  }

  // A correction keeps the reviewed topic, exact sources and expiry. Changing
  // evidence requires a new proposal. The old decision survives a cancelled edit.
  correct(id: string, claim: string) {
    const original = this.#candidates.get(id);
    const value = memoryClaim.safeParse(claim);
    if (
      !this.#current() ||
      !original ||
      !value.success ||
      value.data === original.claim ||
      (original.state === 'pending' && !!original.replaces) ||
      (original.state !== 'confirmed' && original.state !== 'pending')
    )
      throw Error('invalid_memory_correction');
    const next = uuid7();
    this.#candidates.set(next, {
      ...original,
      id: next,
      createdAt: Date.now(),
      claim: value.data,
      state: 'pending',
      replaces: id,
    });
    this.#revision++;
    return next;
  }

  withdraw(id: string) {
    const row = this.#candidates.get(id);
    if (!this.#current() || !row || row.state === 'superseded') throw Error('memory_unavailable');
    row.state = 'withdrawn';
    this.#revision++;
  }
  reconsider(id: string) {
    const row = this.#candidates.get(id);
    if (!this.#current() || row?.state !== 'withdrawn') throw Error('memory_unavailable');
    row.state = 'pending';
    this.#revision++;
  }

  async #resolve() {
    if (!this.#current()) return;
    const grant = await selection(this.#owner, this.#scope);
    if (
      !this.#current() ||
      grant.expiresAt !== this.#grantExpiresAt ||
      grant.sources.length !== this.#sources.length ||
      !grant.sources.every((source) => matches(this.#sources, source))
    )
      return;
    const { items } = memoryEvidencePage.parse(await this.#reader.listEvidence());
    const byDigest = new Map<string, Evidence>();
    for (const item of items) {
      const { ref, value } = item;
      if (
        !matches(this.#sources, ref) ||
        byDigest.has(ref.digest) ||
        ref.digest !==
          (await hash([
            1,
            ref.zoneId,
            ref.recordId,
            ref.revision,
            ref.kind,
            ref.anchor,
            ref.method,
            value,
          ]))
      )
        return;
      byDigest.set(ref.digest, item);
    }
    // A reader request or digest verification may outlive the original grant.
    if (!this.#current()) return;
    const latest = await selection(this.#owner, this.#scope);
    if (
      !this.#current() ||
      latest.expiresAt !== grant.expiresAt ||
      latest.sources.length !== this.#sources.length ||
      !latest.sources.every((source) => matches(this.#sources, source))
    )
      return;
    return { byDigest, expiresAt: grant.expiresAt };
  }

  async inspect(): Promise<MemoryItem[]> {
    const revision = this.#revision;
    const candidates = Array.from(this.#candidates.values());
    const requestedAt = Date.now();
    const needsEvidence = candidates.some(
      (row) =>
        (row.state === 'pending' || row.state === 'confirmed') &&
        (row.expiresAt === undefined || row.expiresAt > requestedAt),
    );
    const live = needsEvidence ? await this.#resolve().catch(() => undefined) : undefined;
    const fingerprints = await Promise.all(
      candidates.map((row) => hash([1, this.#scope, revision, row])),
    );
    if (this.#revision !== revision) throw Error('memory_review_changed');
    const now = Date.now();
    const rows = candidates.map((row, i): MemoryItem => {
      const { id, state, sources, replaces, claim, topic, expiresAt } = row;
      const fields = { claim, topic, ...(expiresAt !== undefined && { expiresAt }) };
      if (state === 'withdrawn' || state === 'superseded') return { id, state };
      if (fields.expiresAt !== undefined && fields.expiresAt <= now)
        return { id, state: 'expired' };
      if (!this.#current() || !live || live.expiresAt <= now) return { id, state: 'unavailable' };
      const evidence: Evidence[] = [];
      for (const ref of sources) {
        const item = live.byDigest.get(ref.digest);
        if (!item) return { id, state: 'stale' };
        evidence.push(item);
      }
      return {
        ...fields,
        id,
        state,
        ...(replaces
          ? { replaces, origin: 'correction' as const }
          : { origin: 'inference' as const }),
        evidence,
        conflicts: [],
        fingerprint: fingerprints[i]!,
      };
    });
    const topics = new Map<string, VisibleMemory[]>();
    for (const row of rows) {
      if (!('evidence' in row)) continue;
      const group = topics.get(row.topic) ?? [];
      for (const other of group) {
        if (other.claim === row.claim) continue;
        row.conflicts.push(other.id);
        other.conflicts.push(row.id);
      }
      group.push(row);
      topics.set(row.topic, group);
    }
    return rows;
  }

  /** A private, live, read-only separation of source values and interpretations. */
  async layers(): Promise<MemoryLayers> {
    const revision = this.#revision;
    const rows = await this.inspect();
    if (this.#revision !== revision || (!this.#current() && rows.some((row) => 'evidence' in row)))
      throw Error('memory_review_changed');
    const view: MemoryLayers = { version: 1, facts: [], confirmed: [], pending: [], hidden: [] };
    const seen = new Set<string>();
    for (const row of rows) {
      if (!('evidence' in row)) {
        view.hidden.push(row);
        continue;
      }
      const { id, origin, replaces, topic, claim, evidence, conflicts, expiresAt } = row;
      for (const item of evidence) {
        if (seen.has(item.ref.digest)) continue;
        seen.add(item.ref.digest);
        view.facts.push({ ...item, basis: item.ref.method === 'field' ? 'field' : 'extraction' });
      }
      const interpretation = {
        id,
        origin,
        topic,
        claim,
        conflicts,
        sources: evidence.map((item) => item.ref.digest),
        ...(replaces && { replaces }),
        ...(expiresAt !== undefined && { expiresAt }),
      };
      if (row.state === 'confirmed')
        view.confirmed.push({
          ...interpretation,
          disposition: conflicts.length ? 'conflict' : 'eligible',
        });
      else
        view.pending.push({
          ...interpretation,
          disposition: conflicts.length ? 'conflict' : 'awaiting_confirmation',
        });
    }
    return memoryLayers.parse(view);
  }

  /** Assemble only owner-selected, confirmed statements, in the requested order.
   * A question is a local label. It is never searched for or sent to a model. */
  async answer(input: MemoryQuestion): Promise<MemoryAnswer> {
    const request = memoryQuestion.safeParse(input);
    if (!request.success || request.data.ids.some((id) => !this.#candidates.has(id)))
      return abstain('invalid_selection');
    const revision = this.#revision;
    const rows = await this.inspect().catch(() => undefined);
    if (!rows || this.#revision !== revision) return abstain('review_changed');
    if (!this.#current() || this.#grantExpiresAt <= Date.now()) return abstain('unavailable');
    const statements: CitedAnswer['statements'] = [];
    const evidence = new Map<string, Evidence>();
    for (const id of request.data.ids) {
      const row = rows.find((item) => item.id === id);
      if (!row) return abstain('invalid_selection');
      if (!('evidence' in row)) return abstain(row.state);
      if (row.expiresAt !== undefined && row.expiresAt <= Date.now()) return abstain('expired');
      if (row.conflicts.length) return abstain('conflict');
      if (row.state !== 'confirmed') return abstain('pending');
      for (const item of row.evidence) evidence.set(item.ref.digest, item);
      statements.push({
        id,
        topic: row.topic,
        claim: row.claim,
        fingerprint: row.fingerprint,
        citations: row.evidence.map((item) => item.ref.digest),
      });
    }
    return citedAnswer.parse({
      version: 1,
      state: 'answered',
      question: request.data.question,
      statements,
      evidence: [...evidence.values()],
    });
  }

  // Compare canonical, strictly parsed data to a fresh rendering of the
  // original trusted selection. Never resolve a reference supplied by a packet.
  async #verify(input: MemoryQuestion, packet: unknown) {
    const parsed = citedAnswer.safeParse(packet);
    if (!parsed.success) return;
    const current = await this.answer(input);
    if (current.state !== 'answered' || JSON.stringify(current) !== JSON.stringify(parsed.data))
      return;
    return current;
  }

  #stillCurrent(verified: CitedAnswer | undefined, revision: number): verified is CitedAnswer {
    const now = Date.now();
    return (
      !!verified &&
      this.#current() &&
      this.#revision === revision &&
      this.#grantExpiresAt > now &&
      verified.statements.every(({ id }) => {
        const row = this.#candidates.get(id);
        return row?.state === 'confirmed' && (row.expiresAt === undefined || row.expiresAt > now);
      })
    );
  }

  async verifyAnswer(input: MemoryQuestion, packet: unknown): Promise<boolean> {
    const revision = this.#revision;
    const verified = await this.#verify(input, packet);
    return this.#stillCurrent(verified, revision);
  }

  async resolveCitation(
    input: MemoryQuestion,
    packet: unknown,
    digest: string,
  ): Promise<Evidence | undefined> {
    const revision = this.#revision;
    const verified = await this.#verify(input, packet);
    if (this.#stillCurrent(verified, revision))
      return verified.evidence.find((item) => item.ref.digest === digest);
  }

  async confirm(input: MemoryDecision) {
    const decision = memoryDecision.safeParse(input);
    if (!decision.success) throw Error('memory_confirmation_required');
    const { id, action, fingerprint } = decision.data;
    const revision = this.#revision;
    const row = (await this.inspect()).find((item) => item.id === id);
    if (
      this.#revision !== revision ||
      !this.#current() ||
      !row ||
      row.state !== 'pending' ||
      row.fingerprint !== fingerprint ||
      action !== (row.replaces ? 'correct' : 'confirm')
    )
      throw Error('memory_review_changed');
    if (row.conflicts.some((other) => other !== row.replaces)) throw Error('memory_conflict');
    if (row.replaces) {
      const original = this.#candidates.get(row.replaces);
      if (
        !original ||
        original.state === 'withdrawn' ||
        (original.state === 'superseded' && original.supersededBy !== id)
      )
        throw Error('memory_review_changed');
      original.state = 'superseded';
      original.supersededBy = id;
    }
    this.#candidates.get(id)!.state = 'confirmed';
    this.#revision++;
  }

  async usable(): Promise<VisibleMemory[]> {
    const revision = this.#revision;
    const page = await this.inspect();
    if (!this.#current() || this.#revision !== revision) return [];
    return page.filter(
      (row): row is VisibleMemory => row.state === 'confirmed' && row.conflicts.length === 0,
    );
  }
}

async function selection(owner: TupaClient, scope: MemoryReviewScope) {
  const grant = (await owner.appGrants()).items.find(
    (item) =>
      item.id === scope.grantId && item.zoneId === scope.zoneId && item.appId === scope.appId,
  );
  if (
    !grant ||
    !('sources' in grant) ||
    !Number.isSafeInteger(grant.expiresAt) ||
    grant.expiresAt <= Date.now() ||
    !grant.sources.every((ref) => ref.zoneId === scope.zoneId)
  )
    throw Error('memory_grant_unavailable');
  return grant;
}
