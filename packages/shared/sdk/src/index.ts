import { uuid7 } from './uuid';
import {
  createdZoneInvite,
  joined,
  joinPreview,
  zoneInvites,
  zoneMembers,
  type JoinedZones,
  type MemberRole,
  type ZoneInviteInput,
} from '@tupa/schemas/members';
import { serverPeople } from '@tupa/schemas/people';
import { backupCommand, backupReport, type BackupCommand } from '@tupa/schemas/backups';
import {
  copyView,
  copyChange,
  copyPreview,
  type CopyQuery,
  type CopyChange,
} from '@tupa/schemas/copies';
import { recoveryStatus, serverCheck, serverStatus } from '@tupa/schemas/server-status';
import { type ProblemReport, problemReports, problems } from '@tupa/schemas/problems';
import { userSettings, type UserSettingsChange } from '@tupa/schemas/profile';
import {
  worldCapabilities,
  worldFlights,
  worldLandmarks,
  worldPhotos,
  worldPlaces,
  type WorldRateQuery,
  worldRates,
  worldWeather,
  worldWeatherDays,
} from '@tupa/schemas/world';
import { changeSetPage, changeSetResult } from '@tupa/schemas/change-sets';
import {
  type AssistantAgreement,
  assistantConversation,
  assistantConversations,
  assistantEvent,
  assistantModels,
  type AssistantQuestion,
  assistantSettings,
  type AssistantSettingsInput,
  assistantState,
} from '@tupa/schemas/assistant';
import {
  understandingState,
  understandOutput,
  type UnderstandInput,
} from '@tupa/schemas/understanding';
import {
  eraseResult,
  inventory,
  inventoryPage,
  type BinQuery,
  type EraseInput,
  type InventoryQuery,
} from '@tupa/schemas/inventory';
import {
  connectionApproved,
  connectionPreview,
  type ConnectionApprovalInput,
  type ConnectionChangeInput,
  type ConnectionRequest,
} from '@tupa/schemas/connections';
import {
  appIdentity,
  appMemoryPage,
  appMigrationPage,
  type AppMigrationInput,
  installedApp,
  installedApps,
  sharedPage,
  type AppCredential,
  type AppCredentialInput,
  type AppDeclarationInput,
} from '@tupa/schemas/apps';
export type {
  AppAccess,
  AppMigrationInput,
  AppCredential,
  AppCredentialInput,
  AppDeclaration,
  AppDeclarationInput,
  InstalledApp,
  RecordTypeDeclaration,
  SharedPage,
} from '@tupa/schemas/apps';
import {
  personGraphInput,
  personGraph,
  isolatePerson,
  type PersonGraphInput,
  type IsolatePerson,
} from '@tupa/schemas/person-graph';
import type {
  MemoryRules,
  MemorySelection,
  MemoryRuleInput,
  PersonalMemoryPage,
} from '@tupa/schemas/personal-memory';
import { knowledgeGraph, type KnowledgeQuery } from '@tupa/schemas/knowledge-graph';
import { entityCluster, type EntityClusterQuery } from '@tupa/schemas/entity-cluster';
import {
  indexRecordRetry,
  indexRecordPage,
  indexRetryReceipt,
  type IndexRecordQuery,
  type IndexRecordRetry,
} from '@tupa/schemas/index-diagnostics';
export {
  planAppLifecycle,
  type AppRelease,
  type AppLifecyclePlan,
} from '@tupa/schemas/app-lifecycle';
import {
  planDraft,
  approvedDraft,
  approvedLink,
  checkedReceipt,
  type DraftPreview,
  type DraftConfirmation,
  type DraftLinkPreview,
} from './reviewed-drafts';
export {
  previewDraftSource,
  type DraftPreview,
  type DraftSource,
  type DraftConfirmation,
  type DraftLinkPreview,
} from './reviewed-drafts';
import {
  deviceClaim,
  devicePreview,
  devicePairing,
  deviceSession,
  deviceSignIn,
} from '@tupa/schemas/device-sign-in';
import { setupState, setupTicket } from '@tupa/schemas/setup';
import { sessionId, loginSessions, authorizationImpact } from '@tupa/schemas/sessions';
import {
  proposalPreview,
  proposalReview,
  type ProposalPreviewInput,
  type ProposalReviewInput,
} from '@tupa/schemas/proposal-batch';
export {
  prepareProposalReview,
  type ProposalPreview,
  type ProposalReview,
  type ProposalPreviewInput,
  type ProposalReviewInput,
} from './proposal-batch';
import {
  historyPage,
  type HistoryQuery,
  type HistoryPage,
  multiZoneHistoryQuery,
  multiZoneHistoryPage,
  type MultiZoneHistoryQuery,
  type MultiZoneHistoryPage,
} from '@tupa/schemas/timeline';
import {
  duplicatePreview,
  type DuplicatePreviewInput,
  type DuplicatePreview,
} from '@tupa/schemas/duplicate-preview';
import {
  reindexJob,
  reindexPage,
  resumeReindex,
  submitReindex,
  type ReindexQuery,
  type ReindexJob,
} from '@tupa/schemas/reindex';
import { validateAppCatalog } from './app-manifests';
export {
  validateAppManifest,
  validateBuiltinAppManifest,
  type AppManifest,
  type AppManifestCatalog,
} from './app-manifests';
import type { Authorizations } from '@tupa/schemas/authorizations';
import type { SyncWatchResult } from '@tupa/schemas/sync-watch';
import type {
  ProposalGrantInput,
  ProposalGrant,
  ProposalInput,
  ProposalReceipt,
  ProposalDetail,
  ProposalPage,
  ProposalSummary,
  ProposalQuery,
} from '@tupa/schemas/proposals';
import type { ProjectionDeltaInput, ProjectionDeltaPage } from '@tupa/schemas/projection-delta';
import type { AccessAuditPage, AccessAuditQuery } from '@tupa/schemas/access-audit';
import type {
  EntityGraphPage,
  EntityIdentityQuery,
  EntityRelationsQuery,
  EntityTimelineQuery,
} from '@tupa/schemas/entity-graph';
import { entityGraphPath } from './entity-graph';
import type { ReferenceInput, ReferencePage, ReferenceQuery } from '@tupa/schemas/references';
import type { DuplicateCandidate, DuplicateConfirmation } from '@tupa/schemas/entities';
import { assetHash } from './assets';
import type {
  Binding,
  ProjectionPage,
  ProjectionGrant,
  ProjectionRequest,
} from '@tupa/schemas/projections';
import type { ReplicaScope } from './offline';
import type {
  AppGrant,
  AppGrantInput,
  Evidence,
  EvidencePolicyDescriptor,
  AppGrantPreviewInput,
} from '@tupa/schemas/evidence';
import {
  backgroundStatus,
  inferencePlan,
  type PlanInput,
  type Invocation,
  type ModelProfile,
} from '@tupa/schemas/inference';
import type { CloudRecord, Mutation, Payload } from '@tupa/schemas';
export class CloudError extends Error {
  constructor(
    public readonly status: number,
    code: string,
    public readonly failedOperation?: { index: number; id: string; op: string },
  ) {
    super(code);
  }
}
export interface PasskeyStep {
  next: 'passkey';
  transaction: string;
  options: PublicKeyCredentialRequestOptionsJSON;
}
/**
 * Who wants an account. A new server needs `bootstrap`, and later people need `invite`, or `join`
 * with the secret of a link into a zone.
 */
export interface Applicant {
  email: string;
  name?: string;
  invite?: string;
  join?: string;
  bootstrap?: string;
  device?: string;
}
export interface SharedZone {
  zoneId: string;
  name: string;
  role: 'view' | 'edit';
  expires: number;
}
export interface Credentials {
  accessToken: string;
  refreshToken?: string;
  zoneId?: string;
}
export interface Feed {
  checkpoint?: string | null;
  zoneId: string;
  items: Array<{ seq: number; record: CloudRecord }>;
  cursor: number;
  hasMore: boolean;
}
interface Session {
  key: symbol;
  credentials: Credentials;
  accessToken: string;
  refreshToken: string | undefined;
  refreshing?: Promise<void> | undefined;
  /** Whose session it is. The server is asked once, however many zones it opens. */
  account?: Promise<string> | undefined;
}
export interface SyncProvider {
  syncProvider?(scope: ReplicaScope): SyncProvider;
  assertScope?(scope: ReplicaScope): void;
  pull(cursor?: number, limit?: number, checkpoint?: string): Promise<Feed>;
  connectorTarget?(source: string, type: string): Promise<{ record: CloudRecord; op: string }>;
  ensureZone?(name: string): Promise<{ id: string; name: string }>;
  upload?(hash: string, data: ArrayBuffer): Promise<void>;
  push(operations: Mutation[], checkpoint?: string): Promise<{ items: CloudRecord[] }>;
}
export interface MemoryContext {
  version: 1;
  /** `uncertain` sources may be unrelated. `none` means the library has nothing about it. */
  state: 'found' | 'uncertain' | 'none' | 'indexing';
  timeZone: string;
  day?: string;
  answer?: { state: string; recordId?: string; start?: string | null; localTime?: string | null };
  coverage: { pending: number; failed: number; vectors: string };
  sources: Array<{
    number: number;
    relevance: 'likely' | 'possible';
    recordId: string;
    revision: string;
    type: string;
    title: string;
    /** When the record was sent or last changed. Missing if the app cannot read the whole record. */
    date?: string;
    event: { start: string; localTime: string | null; status: string } | null;
    passages: Array<{ anchor: string; excerpt: string }>;
  }>;
  /** The sources and how to use them, ready to place in a prompt. */
  text: string;
}
export class TupaClient implements SyncProvider {
  private url: URL;
  get homeOrigin() {
    return this.url.origin;
  }
  private active?: Session;
  private session() {
    const { accessToken, refreshToken } = this.credentials;
    if (
      this.active?.credentials !== this.credentials ||
      this.active.accessToken !== accessToken ||
      this.active.refreshToken !== refreshToken
    )
      this.active = { key: Symbol(), credentials: this.credentials, accessToken, refreshToken };
    return this.active;
  }
  /** In-memory identity for private caches. Stable through refresh, never a credential. */
  get sessionKey(): symbol {
    return this.session().key;
  }
  constructor(
    origin: string,
    public credentials: Credentials = { accessToken: '' },
    private transport: typeof fetch = fetch,
    /** Gets the next access token when the server has rejected this one. */
    private renew?: (rejected: string) => Promise<Credentials>,
  ) {
    this.url = new URL(origin);
    if (
      this.url.protocol !== 'https:' &&
      !(
        this.url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(this.url.hostname)
      )
    )
      throw Error('https_required');
  }
  private async send(
    path: string,
    method: string,
    body?: unknown,
    retry = true,
    session = this.session(),
    zoneId = this.credentials.zoneId,
    signal?: AbortSignal,
  ): Promise<Pick<Response, 'headers' | 'body' | 'arrayBuffer' | 'blob' | 'json'>> {
    signal?.throwIfAborted();
    const headers = new Headers();
    if (this.session() !== session) throw Error('session_changed');
    const { accessToken, refreshToken } = session;
    const renews = (refreshToken || this.renew) && retry && !path.startsWith('auth/');
    const renewed = async () => {
      session.refreshing ??= (
        refreshToken
          ? this.json<Credentials>('auth/refresh', 'POST', { refreshToken })
          : this.renew!(accessToken)
      )
        .then((next) => {
          if (this.session() !== session) throw Error('session_changed');
          const selected = this.credentials.zoneId;
          this.credentials = { ...next, ...(selected ? { zoneId: selected } : {}) };
          session.credentials = this.credentials;
          session.accessToken = next.accessToken;
          session.refreshToken = next.refreshToken;
        })
        .finally(() => {
          session.refreshing = undefined;
        });
      await session.refreshing;
      return this.send(path, method, body, false, session, zoneId, signal);
    };
    // Without a token the server can only refuse. Asking for one first saves a trip there.
    if (!accessToken && renews) return renewed();
    const proposalToken = accessToken.startsWith('proposal_');
    if (proposalToken && (path !== 'ai/proposals' || method !== 'POST' || zoneId || refreshToken))
      throw Error('proposal_token_scope');
    if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
    if (zoneId) headers.set('X-Zone-Id', zoneId);
    const request: RequestInit = {
      headers,
      redirect: 'error',
      method,
      ...(signal ? { signal } : {}),
    };
    if (body instanceof ArrayBuffer) request.body = body;
    else if (body !== undefined) {
      headers.set('Content-Type', 'application/json');
      request.body = JSON.stringify(body);
    }
    const res = await this.transport(new URL('/v1/' + path, this.url), request);
    if (this.session() !== session) throw Error('session_changed');
    // Preserve a server response to cancellation (e.g. 499), but never renew
    // credentials for a request whose deadline has already passed.
    if (res.status === 401 && renews && !signal?.aborted)
      return this.credentials.accessToken === accessToken
        ? renewed()
        : this.send(path, method, body, false, session, zoneId, signal);
    if (!res.ok) {
      const result = (await res.json().catch(() => null)) as {
        error?: unknown;
        failedIndex?: unknown;
      } | null;
      if (this.session() !== session) throw Error('session_changed');
      const index = result?.failedIndex;
      const change =
        path === 'sync' &&
        method === 'POST' &&
        res.status < 500 &&
        typeof index === 'number' &&
        Number.isInteger(index) &&
        index >= 0 &&
        index < 10
          ? (body as { operations: Mutation[] }).operations[index]
          : undefined;
      throw new CloudError(
        res.status,
        typeof result?.error === 'string' ? result.error : 'request_failed',
        change && typeof index === 'number' ? { index, id: change.id, op: change.op } : undefined,
      );
    }
    // The session can change while the body streams in after headers arrive.
    // Keep the transport response untouched and guard every private decoder.
    const read = async <T>(pending: Promise<T>) => {
      const result = await pending;
      if (this.session() !== session) throw Error('session_changed');
      return result;
    };
    return {
      headers: res.headers,
      body: res.body,
      json: () => read(res.json()),
      blob: () => read(res.blob()),
      arrayBuffer: () => read(res.arrayBuffer()),
    };
  }
  private async json<T>(
    path: string,
    method = 'GET',
    body?: unknown,
    session?: Session,
    zoneId?: string,
  ) {
    const read = async (signal?: AbortSignal) => {
      const response = await this.send(path, method, body, true, session, zoneId, signal);
      return (await response.json()) as T;
    };
    // Ordinary JSON reads, including the two read-only POSTs, and record sync.
    // Leave transfers, long polls, model streams and unrelated writes on their own clocks.
    if (method !== 'GET' && !['me/data/records', 'me/data/bin', 'sync'].includes(path))
      return read();

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // A transport may ignore cancellation or stall after it returned headers.
        // Keep the same offline path as a network failure and never replay the request here.
        const error = new TypeError('request_timeout');
        reject(error);
        controller.abort(error);
      }, 20_000);
    });
    try {
      return await Promise.race([read(controller.signal), deadline]);
    } finally {
      clearTimeout(timer!);
    }
  }
  schema(type: string) {
    return this.json<{ type: string; schemaVersion: number; payload: unknown }>(
      'schemas/' + encodeURIComponent(type),
    );
  }
  /** What this server can look up outside the records. */
  async world() {
    return worldCapabilities.parse(await this.json('world'));
  }
  async photos(q: string) {
    return worldPhotos.parse(await this.json('world/photos?' + new URLSearchParams({ q }))).items;
  }
  /** Call it once when a person keeps a photo. Its source counts how often that happens. */
  async usePhoto(id: string) {
    await this.json('world/photos/used', 'POST', { id });
  }
  async places(query: { q: string; language?: string; latitude?: number; longitude?: number }) {
    const search = new URLSearchParams(
      Object.entries(query).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, String(value)]],
      ),
    );
    return worldPlaces.parse(await this.json('world/places?' + search)).items;
  }
  async weather(latitude: number, longitude: number) {
    const search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
    });
    return worldWeather.parse(await this.json('world/weather?' + search));
  }
  /** Days that `weather` does not reach: how they were, or what the time of the year usually brings. */
  async weatherDays(latitude: number, longitude: number, start: string, end: string) {
    const search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      start,
      end,
    });
    return worldWeatherDays.parse(await this.json('world/weather/days?' + search));
  }
  /** What one unit of `from` was worth in `to` on each day. */
  async rates(query: WorldRateQuery) {
    return worldRates.parse(await this.json('world/rates?' + new URLSearchParams({ ...query })));
  }
  /** The legs of a flight, such as `NH 106`, that leave on this day. */
  async flights(number: string, day: string) {
    return worldFlights.parse(
      await this.json('world/flights?' + new URLSearchParams({ number, day })),
    );
  }
  /** A page of the public web as its site sends it, or a picture on it. */
  async page(url: string, as: 'page' | 'picture' = 'page') {
    const response = await this.send('world/page', 'POST', { url, as });
    return {
      url: decodeURI(response.headers.get('x-page-url') ?? url),
      type: response.headers.get('x-page-type') ?? '',
      body: await response.arrayBuffer(),
    };
  }
  /** A photo of a sight and a few lines about it, or null when none has exactly this name. */
  async landmark(query: { name: string; latitude: number; longitude: number; language?: string }) {
    const search = new URLSearchParams({
      name: query.name,
      latitude: String(query.latitude),
      longitude: String(query.longitude),
      language: query.language ?? 'en',
    });
    return worldLandmarks.parse(await this.json('world/landmark?' + search)).item;
  }
  async backgroundUsage() {
    return backgroundStatus.parse(await this.json('ai/background'));
  }
  models() {
    return this.json<{
      version: 1;
      items: Array<
        ModelProfile & {
          requiresApproval: boolean;
          contracts: Record<string, { input: unknown; output: unknown }>;
        }
      >;
    }>('ai/models');
  }
  /** The assistant inside the apps: its settings, conversations and answers. */
  readonly assistant = {
    state: async () => assistantState.parse(await this.json('assistant')),
    /** Checks the key or address with the provider before it saves anything. */
    save: async (settings: AssistantSettingsInput) =>
      assistantSettings.parse(await this.json('assistant/settings', 'PUT', settings)),
    turnOff: async () => {
      await this.send('assistant/settings', 'DELETE');
    },
    /** Whether the model that the server brings along may receive what this person asks. */
    agree: async (agreement: AssistantAgreement) =>
      assistantState.parse(await this.json('assistant/agreement', 'PUT', agreement)),
    /** What the saved key can use, and what Tupa would take for each kind of work. */
    models: async () => assistantModels.parse(await this.json('assistant/models')),
    /** Who would read a few words now, such as a line that fills a form. */
    understanding: async () => understandingState.parse(await this.json('assistant/understanding')),
    /** Reads a few words into the object that the schema describes. Check it before you use it. */
    understand: async (input: UnderstandInput, signal?: AbortSignal) => {
      const response = await this.send(
        'assistant/understanding',
        'POST',
        input,
        true,
        this.session(),
        this.credentials.zoneId,
        signal,
      );
      return understandOutput.parse(await response.json());
    },
    conversations: async () =>
      assistantConversations.parse(await this.json('assistant/conversations')).items,
    conversation: async (id: string) =>
      assistantConversation.parse(await this.json('assistant/conversations/' + id)),
    remove: async (id: string) => {
      await this.send('assistant/conversations/' + id, 'DELETE');
    },
    /** Yields the answer as it is written. Aborting stops the model and keeps what it wrote. */
    ask: (question: AssistantQuestion, signal?: AbortSignal) =>
      this.answer(this.session(), question, signal),
  };
  private async *answer(session: Session, question: AssistantQuestion, signal?: AbortSignal) {
    const response = await this.send(
      'assistant/questions',
      'POST',
      question,
      true,
      session,
      this.credentials.zoneId,
      signal,
    );
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    try {
      for (;;) {
        if (this.session() !== session) throw Error('session_changed');
        const { done, value } = await reader.read();
        if (this.session() !== session) throw Error('session_changed');
        if (done) return;
        const frames = (buffer + value).split('\n\n');
        buffer = frames.pop()!;
        for (const frame of frames)
          if (frame.startsWith('data: ')) {
            // A newer server may send kinds of events that this client does not know.
            const event = assistantEvent.safeParse(JSON.parse(frame.slice(6)));
            if (this.session() !== session) throw Error('session_changed');
            if (event.success) yield event.data;
          }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  async planInference(request: PlanInput) {
    return inferencePlan.parse(await this.json('ai/plan', 'POST', request));
  }
  async invoke(request: Invocation, options: { signal?: AbortSignal; retry?: boolean } = {}) {
    const response = await this.send(
      'ai/invoke',
      'POST',
      request,
      options.retry,
      undefined,
      undefined,
      options.signal,
    );
    return (await response.json()) as { version: 1; model: string; task: string; output: unknown };
  }
  async register(email: string, password: string, options: Omit<Applicant, 'email'> = {}) {
    this.credentials = await this.json<Credentials>('auth/register', 'POST', {
      email,
      password,
      ...options,
    });
    return this.credentials;
  }
  zones() {
    return this.json<{ items: Array<{ id: string; name: string; space: string }> }>('zones');
  }
  /**
   * Records of one type in every zone of this person. With `shared` also in the zones of others
   * that they joined. `zones` then says which those are. The first page also has `latest`, the last
   * change of every zone, so that a device syncs only those with news. An older server leaves it out.
   */
  ownedRecords(type: string, page: { after?: string; limit?: number; shared?: boolean } = {}) {
    const params = new URLSearchParams({ type });
    if (page.after !== undefined) params.set('after', page.after);
    if (page.limit !== undefined) params.set('limit', String(page.limit));
    if (page.shared) params.set('shared', '1');
    return this.json<{
      items: CloudRecord[];
      next: string | null;
      zones?: JoinedZones;
      latest?: Record<string, number>;
      checkpoints?: Record<string, string>;
    }>('me/records?' + params.toString());
  }
  /** Every zone of this account in numbers: what it holds, how much, and who else can open it. */
  async inventory() {
    return inventory.parse(await this.json('me/data'));
  }
  /** One page of what this account keeps, over all of its zones. */
  async inventoryRecords(query: InventoryQuery = {}) {
    return inventoryPage.parse(await this.json('me/data/records', 'POST', query));
  }
  /** Deleted things that can still come back, the last one first. */
  async bin(query: BinQuery = {}) {
    return inventoryPage.parse(await this.json('me/data/bin', 'POST', query));
  }
  /** Erases one thing in the bin with its earlier versions and its file. Nothing brings it back. */
  async erase(thing: EraseInput) {
    for (;;) {
      const { done } = eraseResult.parse(await this.json('me/data/erase', 'POST', thing));
      if (done) return;
    }
  }
  /**
   * Deletes records of one zone or brings them back, in this order, unless they changed since they
   * were read. Answers with the ones that the server refused, such as a payment that is settled.
   */
  async setDeleted(zoneId: string, records: readonly CloudRecord[], deleted: boolean) {
    const refused: CloudRecord[] = [];
    const session = this.session();
    for (let at = 0; at < records.length;) {
      const batch = records.slice(at, at + 10);
      const operations: Mutation[] = batch.map(({ id, updatedAt }) => ({
        op: uuid7(),
        id,
        deleted,
        expected: updatedAt,
      }));
      try {
        await this.send('sync', 'POST', { operations }, true, session, zoneId);
        at += batch.length;
      } catch (error) {
        const index = error instanceof CloudError ? error.failedOperation?.index : undefined;
        if (index === undefined) throw error;
        // The ones before it are done, and the ones after it were not tried.
        refused.push(batch[index]!);
        at += index + 1;
      }
    }
    return refused;
  }
  async zoneRecords(zoneId: string, filter: Record<string, string> = {}) {
    if (!zoneId) throw Error('zone_required');
    const response = await this.send(
      'records?' + new URLSearchParams(filter).toString(),
      'GET',
      undefined,
      true,
      this.session(),
      zoneId,
    );
    return (await response.json()) as { items: CloudRecord[]; next: number | null };
  }
  createZone(name: string, id?: string) {
    return id === undefined
      ? this.json<{ id: string; name: string }>('zones', 'POST', { name })
      : this.json<{ id: string; name: string }>('zones/' + encodeURIComponent(id), 'PUT', { name });
  }
  storage() {
    return this.json<{
      zone: string;
      assets: number;
      bytes: number;
      account?: { quota: number; used: number };
    }>('storage');
  }
  history(id: string, offset = 0) {
    return this.json<{ items: Feed['items'] }>(
      'records/' + encodeURIComponent(id) + '/history?offset=' + offset,
    );
  }
  restore(id: string, seq: number) {
    return this.json<CloudRecord>('records/' + encodeURIComponent(id) + '/restore', 'POST', {
      seq,
    });
  }
  related(id: string) {
    return this.json<{ items: Array<{ relation: CloudRecord; record: CloudRecord }> }>(
      'records/' + encodeURIComponent(id) + '/related',
    );
  }
  async multiZoneHistory(query: MultiZoneHistoryQuery): Promise<MultiZoneHistoryPage> {
    const input = multiZoneHistoryQuery.parse(query);
    const page = multiZoneHistoryPage.parse(await this.json('timeline/history', 'POST', input));
    if (input.zoneIds.sort().join(',') !== page.zoneIds.join(','))
      throw Error('timeline_scope_changed');
    return page;
  }
  async timelineHistory(query: HistoryQuery = {}): Promise<HistoryPage> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) params.set(key, String(value));
    return historyPage.parse(
      await this.json('timeline/history' + (params.size ? '?' + params : '')),
    );
  }
  timeline(filter: Record<string, string> = {}) {
    return this.json<{ items: CloudRecord[]; next: number | null }>(
      'timeline?' + new URLSearchParams(filter),
    );
  }
  async login(email: string, password: string) {
    const result = await this.json<Credentials | PasskeyStep>('auth/login', 'POST', {
      email,
      password,
    });
    if ('next' in result) {
      this.credentials = { accessToken: '' };
      return result;
    }
    this.credentials = result;
    return result;
  }
  passkeyLogin() {
    return this.json<PasskeyStep>('auth/passkeys/login/options', 'POST', {});
  }
  async finishLogin(transaction: string, response: AuthenticationResponseJSON) {
    this.credentials = await this.json<Credentials>('auth/passkeys/login/verify', 'POST', {
      transaction,
      response,
    });
    return this.credentials;
  }
  /** Leave out the password for an account that has none. Both need a recent login. */
  enroll(password?: string) {
    return this.json<{ transaction: string; options: PublicKeyCredentialCreationOptionsJSON }>(
      'auth/passkeys/register/options',
      'POST',
      { password },
    );
  }
  finishEnrollment(transaction: string, response: RegistrationResponseJSON, label?: string) {
    return this.json<{ id: string }>('auth/passkeys/register/verify', 'POST', {
      transaction,
      response,
      label,
    });
  }
  /** Starts an account that has a passkey and no password. */
  passkeySignup(applicant: Applicant) {
    return this.json<{ transaction: string; options: PublicKeyCredentialCreationOptionsJSON }>(
      'auth/passkeys/signup/options',
      'POST',
      applicant,
    );
  }
  /** Show the recovery codes to the person. The server cannot show them again. */
  async finishPasskeySignup(
    applicant: Applicant,
    transaction: string,
    response: RegistrationResponseJSON,
    label?: string,
  ) {
    const { recoveryCodes, ...credentials } = await this.json<
      Credentials & { recoveryCodes: string[] }
    >('auth/passkeys/signup/verify', 'POST', { ...applicant, transaction, response, label });
    this.credentials = credentials;
    return { recoveryCodes };
  }
  passkeys() {
    return this.json<{
      keys: Array<{ id: string; label: string; created: number }>;
      requireBoth: boolean;
      hasPassword: boolean;
      recoveryCodes: number;
    }>('auth/passkeys');
  }
  /** Replaces every earlier recovery code. */
  /** An account that has only passkeys gets its first password without `current`. */
  async changePassword(password: string, current?: string) {
    await this.send('me/password', 'POST', { currentPassword: current, password });
  }
  /**
   * Erases the account and everything in it. An account that has only passkeys needs a recent login
   * instead of the password. After an answer of 503, the same call finishes what was begun.
   */
  async deleteAccount(password?: string) {
    await this.send('me', 'DELETE', { password });
  }
  /** Everyone with an account on this server. Only its administrator may ask. */
  async people() {
    return serverPeople.parse(await this.json('me/people'));
  }
  /** How the server is doing: space, storage and services. Only its administrator may ask. */
  async serverStatus() {
    return serverStatus.parse(await this.json('me/server'));
  }
  async copies(query: CopyQuery = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
    return copyView.parse(await this.json('copies?' + params));
  }
  async changeCopies(change: CopyChange) {
    return copyPreview.parse(await this.json('copies', 'POST', copyChange.parse(change)));
  }
  async backups() {
    return backupReport.parse(await this.json('me/server/backups'));
  }
  /** A queued job runs on the operator's next poll. */
  async manageBackups(input: BackupCommand) {
    return backupReport.parse(
      await this.json('me/server/backups', 'POST', backupCommand.parse(input)),
    );
  }
  async recoveryStatus() {
    return recoveryStatus.parse(await this.json('me/server/recovery'));
  }
  async checkServer() {
    return serverCheck.parse(await this.json('me/server/check', 'POST', {}));
  }
  /** What broke in the apps and the server, the latest first. Only its administrator may ask. */
  async problems() {
    return problems.parse(await this.json('me/problems'));
  }
  /** Tells the server what broke in an app. */
  async reportProblems(items: ProblemReport[]) {
    await this.send('me/problems', 'POST', problemReports.parse({ items }));
  }
  /** Takes one off the list. It comes back when it happens again. */
  async forgetProblem(id: string) {
    await this.send('me/problems/' + encodeURIComponent(id), 'DELETE');
  }
  /** The picture of someone whose `photo` is set. */
  async personPhoto(id: string) {
    return (await this.send('me/people/' + encodeURIComponent(id) + '/photo', 'GET')).blob();
  }
  /** Erases someone's account and all they own, and ends every link that makes accounts. */
  async removePerson(id: string, password?: string) {
    await this.send('me/people/' + encodeURIComponent(id), 'DELETE', { password });
  }
  createRecoveryCodes(password?: string) {
    return this.json<{ recoveryCodes: string[] }>('auth/recovery-codes', 'POST', { password });
  }
  /** Signs in once with a recovery code. */
  async signInWithRecoveryCode(email: string, code: string) {
    this.credentials = await this.json<Credentials>('auth/recover', 'POST', { email, code });
    return this.credentials;
  }
  async setTwoStep(password: string, requireBoth: boolean) {
    const result = await this.json<{ recoveryCodes: string[] }>('auth/passkeys/policy', 'POST', {
      password,
      requireBoth,
    });
    this.credentials = { accessToken: '' };
    return result;
  }
  async recover(transaction: string, code: string) {
    await this.send('auth/passkeys/recover', 'POST', { transaction, code });
    this.credentials = { accessToken: '' };
  }
  /** Makes a link that brings people into one zone. It is the only time the link can be read. */
  async invite(zoneId: string, input: ZoneInviteInput) {
    return createdZoneInvite.parse(
      await this.json('zones/' + encodeURIComponent(zoneId) + '/invites', 'POST', input),
    );
  }
  async invites(zoneId: string) {
    return zoneInvites.parse(await this.json('zones/' + encodeURIComponent(zoneId) + '/invites'));
  }
  async revokeInvite(zoneId: string, inviteId: string) {
    await this.send(
      'zones/' + encodeURIComponent(zoneId) + '/invites/' + encodeURIComponent(inviteId),
      'DELETE',
    );
  }
  /** What a link leads to. Needs no sign-in. */
  async previewJoin(secret: string) {
    return joinPreview.parse(await this.json('join/preview', 'POST', { secret }));
  }
  /** Joins with the account that is signed in. Doing it again changes nothing. */
  async join(secret: string) {
    return joined.parse(await this.json('join', 'POST', { secret }));
  }
  async members(zoneId: string) {
    return zoneMembers.parse(await this.json('zones/' + encodeURIComponent(zoneId) + '/members'));
  }
  /** The picture of a member whose `photo` is set. */
  async memberPhoto(zoneId: string, userId: string) {
    return (await this.send(this.memberPath(zoneId, userId) + '/photo', 'GET')).blob();
  }
  async setRole(zoneId: string, userId: string, role: MemberRole) {
    await this.send(this.memberPath(zoneId, userId), 'PATCH', { role });
  }
  /** Takes someone out and ends every link into the zone. With your own ID you leave it. */
  async removeMember(zoneId: string, userId: string) {
    await this.send(this.memberPath(zoneId, userId), 'DELETE');
  }
  private memberPath(zoneId: string, userId: string) {
    return 'zones/' + encodeURIComponent(zoneId) + '/members/' + encodeURIComponent(userId);
  }
  /** For someone without an account on this server. `invite` is for people who have or want one. */
  share(zoneId: string, label: string, role: 'view' | 'edit' = 'view', temporary = false) {
    return this.json<{ id: string; link: string; redeemBy: number; expires: number }>(
      'shares',
      'POST',
      { zoneId, label, role, temporary },
    );
  }
  shares() {
    return this.json<{
      items: Array<{
        id: string;
        label: string;
        guestName: string | null;
        state: 'invited' | 'pending' | 'active';
        temporary: 0 | 1;
        expires: number;
        redeemBy: number;
        zoneId: string | null;
        role: 'view' | 'edit' | null;
        grantExpires: number | null;
        name: string | null;
      }>;
    }>('shares');
  }
  async approve(contact: string, code: string) {
    await this.send('shares/' + encodeURIComponent(contact) + '/approve', 'POST', { code });
  }
  async grant(contact: string, zoneId: string, role: 'view' | 'edit' = 'view', days = 30) {
    await this.send('shares/' + encodeURIComponent(contact) + '/grants', 'POST', {
      zoneId,
      role,
      days,
    });
  }
  async revoke(contact: string, zoneId?: string) {
    await this.send(
      'shares/' +
        encodeURIComponent(contact) +
        (zoneId ? '/grants/' + encodeURIComponent(zoneId) : ''),
      'DELETE',
    );
  }
  // Call only after the recipient has reviewed the host. Never reuse a home session.
  static async accept(link: string, name: string, transport: typeof fetch = fetch) {
    const url = new URL(link);
    if (
      url.pathname !== '/share' ||
      url.search ||
      url.username ||
      url.password ||
      !/^#[0-9a-f]{64}$/.test(url.hash)
    )
      throw Error('invalid_invitation');
    const remote = new TupaClient(url.origin, undefined, transport);
    const claim = await remote.json<{
      accessToken: string;
      code?: string;
      id: string;
      expires: number;
    }>('shares/claim', 'POST', { invitation: url.hash.slice(1), name });
    remote.credentials = { accessToken: claim.accessToken };
    return { remote, code: claim.code, contact: claim.id, expires: claim.expires };
  }
  shared() {
    return this.json<{
      id: string;
      owner: string;
      state: 'pending' | 'active';
      items: SharedZone[];
    }>('shared');
  }
  inZone(zoneId: string) {
    if (!this.credentials.accessToken.startsWith('guest_')) throw Error('guest_only');
    return new TupaClient(
      this.url.origin,
      { accessToken: this.credentials.accessToken, zoneId },
      this.transport,
    );
  }
  async leave() {
    await this.send('shared', 'DELETE');
    this.credentials = { accessToken: '' };
  }
  async saveCopy(record: CloudRecord, source: TupaClient) {
    if (record.type === 'tupa.relation' || record.deleted || record.payload.folderId)
      throw Error('copy_requires_independent_record');
    const hash = record.payload.assetId;
    if (typeof hash === 'string') {
      const data = await source.download(hash);
      if (hash !== (await assetHash(data))) throw Error('asset_corrupt');
      await this.upload(hash, data);
    }
    return this.create(record.type, record.payload);
  }
  async logout() {
    await this.send('auth/logout', 'POST', {});
    this.credentials = { accessToken: '' };
  }
  create(type: string, payload: Payload) {
    return this.json<CloudRecord>('records', 'POST', { type, payload });
  }
  get(id: string) {
    return this.json<CloudRecord>('records/' + encodeURIComponent(id));
  }
  update(id: string, patch: Payload) {
    return this.json<CloudRecord>('records/' + encodeURIComponent(id), 'PATCH', { patch });
  }
  delete(id: string) {
    return this.json<CloudRecord>('records/' + encodeURIComponent(id), 'DELETE');
  }
  revise(
    record: Pick<CloudRecord, 'id' | 'updatedAt'>,
    change: { patch?: Payload; deleted?: boolean; expectedOp?: string },
  ) {
    return this.json<CloudRecord>('records/' + encodeURIComponent(record.id), 'PATCH', {
      ...change,
      expected: record.updatedAt,
    });
  }
  bindParticipant(zoneId: string, participantId: string, contactId?: string) {
    return this.json<Binding & { challenge?: string; deadline?: number }>('me/bindings', 'POST', {
      zoneId,
      participantId,
      contactId,
    });
  }
  proveBinding(id: string, challenge: string) {
    if (!this.credentials.accessToken.startsWith('guest_')) throw Error('guest_only');
    return this.json<{ proof: string; zoneId: string; participantId: string }>(
      'shared/bindings/' + encodeURIComponent(id) + '/prove',
      'POST',
      { challenge },
    );
  }
  async acceptBinding(id: string, proof: { proof: string; zoneId: string; participantId: string }) {
    await this.send('me/bindings/' + encodeURIComponent(id) + '/accept', 'POST', proof);
  }
  bindings() {
    return this.json<{ items: Binding[] }>('me/bindings');
  }
  async removeBinding(id: string) {
    await this.send('me/bindings/' + encodeURIComponent(id), 'DELETE');
  }
  projectionPolicies() {
    return this.json<{ items: { zoneId: string; purpose: ProjectionRequest['purpose'] }[] }>(
      'me/projection-policy',
    );
  }
  async setProjectionPolicy(
    zoneId: string,
    purpose: ProjectionRequest['purpose'],
    enabled: boolean,
  ) {
    await this.send('me/projection-policy', 'POST', { zoneId, purpose, enabled });
  }
  createProjectionGrant(input: ProjectionRequest) {
    return this.json<ProjectionGrant & { token: string }>('me/projection-grants', 'POST', input);
  }
  projectionGrants() {
    return this.json<{ items: ProjectionGrant[] }>('me/projection-grants');
  }
  async revokeProjectionGrant(id: string) {
    await this.send('me/projection-grants/' + encodeURIComponent(id), 'DELETE');
  }
  projectionPage(page: { after?: string; snapshot?: string; limit?: number } = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(page))
      if (value !== undefined) params.set(key, String(value));
    return this.json<ProjectionPage>('projections' + (params.size ? '?' + params : ''));
  }
  async previewDuplicates(input: DuplicatePreviewInput): Promise<DuplicatePreview> {
    return duplicatePreview.parse(await this.json('entities/duplicates/preview', 'POST', input));
  }
  duplicateCandidates(id: string, { limit, after }: { limit?: number; after?: string } = {}) {
    const query = new URLSearchParams();
    if (limit !== undefined) query.set('limit', String(limit));
    if (after !== undefined) query.set('after', after);
    return this.json<{ items: DuplicateCandidate[]; next?: string }>(
      'entities/' + encodeURIComponent(id) + '/duplicates' + (query.size ? '?' + query : ''),
    );
  }
  confirmDuplicate(id: string, input: DuplicateConfirmation) {
    return this.json<CloudRecord>(
      'entities/' + encodeURIComponent(id) + '/duplicates',
      'POST',
      input,
    );
  }
  removeDuplicate(id: string, otherId: string) {
    return this.json<CloudRecord>(
      'entities/' + encodeURIComponent(id) + '/duplicates/' + encodeURIComponent(otherId),
      'DELETE',
    );
  }
  private async draftScope() {
    const session = this.session();
    const zone = this.credentials.zoneId;
    const account = await this.account();
    if (this.session() !== session || this.credentials.zoneId !== zone)
      throw Error('session_changed');
    return {
      session,
      scope: { origin: this.url.origin, accountId: account.id, zoneId: zone ?? account.zoneId },
    };
  }
  async previewDraft(input: unknown) {
    const { scope } = await this.draftScope();
    return planDraft(scope, input);
  }
  private async draftSession(plan: DraftPreview) {
    const { session, scope } = await this.draftScope();
    if (
      plan.origin !== scope.origin ||
      plan.accountId !== scope.accountId ||
      plan.zoneId !== scope.zoneId
    )
      throw Error('draft_scope_changed');
    return session;
  }
  async approveDraft(input: DraftPreview, confirmation: DraftConfirmation<'create'>) {
    const plan = await approvedDraft(input, 'create', confirmation);
    const session = await this.draftSession(plan);
    const created = await this.send(
      'records',
      'POST',
      { id: plan.id, op: plan.op, ...plan.draft },
      true,
      session,
      plan.zoneId,
    );
    const receipt = checkedReceipt(plan, await created.json(), false);
    const live = await this.send(
      'records/' + plan.id,
      'GET',
      undefined,
      true,
      session,
      plan.zoneId,
    );
    if (checkedReceipt(plan, await live.json(), false).updatedAt !== receipt.updatedAt)
      throw Error('draft_conflict');
    return receipt;
  }
  async approveDraftSource(input: DraftLinkPreview, confirmation: DraftConfirmation<'link'>) {
    const { target, source } = await approvedLink(input, confirmation);
    const session = await this.draftSession(target);
    const result = await this.send(
      'me/entity-references',
      'POST',
      {
        ...source,
        entityId: target.id,
        zoneId: target.zoneId,
        expectedTargetOp: target.op,
      },
      true,
      session,
      target.zoneId,
    );
    return (await result.json()) as { id: string };
  }
  async undoDraft(input: DraftPreview, confirmation: DraftConfirmation<'undo'>) {
    const plan = await approvedDraft(input, 'undo', confirmation);
    const session = await this.draftSession(plan);
    const path = 'records/' + plan.id;
    const current = await this.send(path, 'GET', undefined, true, session, plan.zoneId);
    const live = (await current.json()) as CloudRecord;
    const before = checkedReceipt(plan, live, live.deleted);
    const result = await this.send(
      path,
      'PATCH',
      {
        op: plan.undoOp,
        expected: before.updatedAt,
        expectedOp: plan.op,
        deleted: true,
      },
      true,
      session,
      plan.zoneId,
    );
    const removed = checkedReceipt(plan, await result.json(), true);
    const latest = await this.send(path, 'GET', undefined, true, session, plan.zoneId);
    if (checkedReceipt(plan, await latest.json(), true).updatedAt !== removed.updatedAt)
      throw Error('draft_conflict');
    return removed;
  }
  enablePersonalMemory(input: MemoryRuleInput) {
    return this.json<{ id: string }>('me/memory-rules', 'POST', input);
  }
  memoryRules() {
    return this.json<MemoryRules>('me/memory-rules');
  }
  personalMemories(input: MemorySelection) {
    return this.json<PersonalMemoryPage>('me/personal-memories/query', 'POST', input);
  }
  async forgetMemory(id: string) {
    await this.send('me/personal-memories/' + encodeURIComponent(id), 'DELETE');
  }
  async revokeMemoryRule(id: string) {
    await this.send('me/memory-rules/' + encodeURIComponent(id), 'DELETE');
  }
  async retryMemoryRule(id: string) {
    await this.send('me/memory-rules/' + encodeURIComponent(id) + '/retry', 'POST');
  }
  addEntityReference(input: ReferenceInput) {
    return this.json<{ id: string }>('me/entity-references', 'POST', input);
  }
  entityReferences(
    zoneId: string,
    entityId: string,
    {
      limit,
      after,
      appId,
      targetType,
    }: Partial<Pick<ReferenceQuery, 'limit' | 'after' | 'appId' | 'targetType'>> = {},
  ) {
    const query = new URLSearchParams({ zoneId, entityId });
    if (appId !== undefined) query.set('appId', appId);
    if (targetType !== undefined) query.set('targetType', targetType);
    if (limit !== undefined) query.set('limit', String(limit));
    if (after !== undefined) query.set('after', after);
    return this.json<ReferencePage>('me/entity-references?' + query);
  }
  async removeEntityReference(id: string) {
    await this.send('me/entity-references/' + encodeURIComponent(id), 'DELETE');
  }
  async entityCluster(id: string, query: EntityClusterQuery = {}) {
    const params = new URLSearchParams();
    if (query.depth !== undefined) params.set('depth', String(query.depth));
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    return entityCluster.parse(
      await this.json(
        'entities/' + encodeURIComponent(id) + '/cluster' + (params.size ? '?' + params : ''),
      ),
    );
  }
  async personGraph(input: PersonGraphInput) {
    const scope = personGraphInput.parse(input);
    const session = this.session();
    const page = personGraph.parse(await this.json('me/people/graph', 'POST', scope));
    const root = page.members[0]!.graph.entity;
    const zones = page.members.map((m) => m.graph.entity.zoneId);
    if (
      this.session() !== session ||
      root.id !== scope.personId ||
      root.zoneId !== scope.zoneId ||
      new Set(zones).size !== zones.length ||
      zones.some((z) => !scope.zoneIds.includes(z)) ||
      page.members.some((m) => m.graph.items.some((e) => e.origin === 'ai'))
    )
      throw Error('graph_scope_changed');
    return page;
  }
  async isolatePerson(input: IsolatePerson) {
    await this.send('me/people/isolation', 'POST', isolatePerson.parse(input));
  }
  async knowledgeGraph(id: string, query: KnowledgeQuery = {}) {
    const params = new URLSearchParams();
    if (query.depth !== undefined) params.set('depth', String(query.depth));
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.includeInferred !== undefined) params.set('includeInferred', query.includeInferred);
    const zoneId = this.credentials.zoneId;
    const graph = knowledgeGraph.parse(
      await this.json(
        'entities/' + encodeURIComponent(id) + '/graph' + (params.size ? '?' + params : ''),
      ),
    );
    if (
      this.credentials.zoneId !== zoneId ||
      (zoneId && graph.entity.zoneId !== zoneId) ||
      graph.entity.id !== id ||
      (query.includeInferred !== 'yes' && graph.items.some((edge) => edge.origin === 'ai'))
    )
      throw Error('graph_scope_changed');
    return graph;
  }
  entityIdentity(id: string, query?: EntityIdentityQuery) {
    return this.json<EntityGraphPage>(entityGraphPath(id, 'identity', query));
  }
  entityRelations(id: string, query?: EntityRelationsQuery) {
    return this.json<EntityGraphPage>(entityGraphPath(id, 'relations', query));
  }
  entityTimeline(id: string, query?: EntityTimelineQuery) {
    return this.json<EntityGraphPage>(entityGraphPath(id, 'timeline', query));
  }
  /** Install or update a declaration. This grants no access by itself. */
  async installApp(manifest: AppDeclarationInput) {
    return installedApp.parse(
      await this.json('me/apps/' + encodeURIComponent(manifest.appId), 'PUT', manifest),
    );
  }
  async apps() {
    return installedApps.parse(await this.json('me/apps'));
  }
  async migrateAppPage(appId: string, input: AppMigrationInput) {
    const page = appMigrationPage.parse(
      await this.json('me/apps/' + encodeURIComponent(appId) + '/migrate', 'POST', input),
    );
    if (
      page.zoneId !== input.zoneId ||
      page.revision !== input.revision ||
      (page.next && page.next <= (input.after ?? ''))
    )
      throw Error('invalid_migration_page');
    return page;
  }
  /** Apply the reviewed revision to one zone. Replaying completed pages is safe. */
  async migrateApp(appId: string, input: AppMigrationInput) {
    const request = { ...input };
    let scanned = 0,
      changed = 0;
    for (;;) {
      const page = await this.migrateAppPage(appId, request);
      scanned += page.scanned;
      changed += page.changed;
      if (!page.next) return { scanned, changed };
      request.after = page.next;
    }
  }
  async uninstallApp(appId: string) {
    await this.send('me/apps/' + encodeURIComponent(appId), 'DELETE');
  }
  createAppCredential(appId: string, input: AppCredentialInput) {
    return this.json<AppCredential & { token: string }>(
      'me/apps/' + encodeURIComponent(appId) + '/credentials',
      'POST',
      input,
    );
  }
  /** Check an AI client's sign-in request before showing it to the owner. */
  async previewConnection(request: ConnectionRequest) {
    return connectionPreview.parse(await this.json('me/connections/preview', 'POST', { request }));
  }
  /** Approve it, then send the browser to redirectUrl within two minutes. */
  async approveConnection(input: ConnectionApprovalInput) {
    return connectionApproved.parse(await this.json('me/connections', 'POST', input));
  }
  /** Replace what a connected AI client may do. It stays signed in. */
  async changeConnection(appId: string, input: ConnectionChangeInput) {
    await this.send('me/connections/' + encodeURIComponent(appId), 'PUT', input);
  }
  /** What assistants suggested and changed, latest first. */
  async changeSets(page: { before?: string; limit?: number } = {}) {
    const query = new URLSearchParams();
    if (page.before) query.set('before', page.before);
    if (page.limit) query.set('limit', String(page.limit));
    return changeSetPage.parse(await this.json('change-sets?' + query));
  }
  async changeSet(id: string) {
    const result = await this.json('change-sets/' + encodeURIComponent(id));
    return changeSetResult.parse(result).changeSet;
  }
  /** Call this only when the person accepted the listed changes. All of them are saved, or none. */
  applyChangeSet(id: string) {
    return this.decideChangeSet(id, 'apply');
  }
  dismissChangeSet(id: string) {
    return this.decideChangeSet(id, 'dismiss');
  }
  /** Refused with `changed_since` when something in the set was edited later. */
  undoChangeSet(id: string) {
    return this.decideChangeSet(id, 'undo');
  }
  private async decideChangeSet(id: string, action: 'apply' | 'dismiss' | 'undo') {
    const path = 'change-sets/' + encodeURIComponent(id) + '/' + action;
    return changeSetResult.parse(await this.json(path, 'POST', {})).changeSet;
  }
  async revokeAppCredential(appId: string, id: string) {
    await this.send(
      'me/apps/' + encodeURIComponent(appId) + '/credentials/' + encodeURIComponent(id),
      'DELETE',
    );
  }
  /** What this app credential may do, and the account a replica belongs to. */
  async appIdentity() {
    return appIdentity.parse(await this.json('app'));
  }
  /** Read the approved fields of another app's record type. */
  async sharedRecords(type: string, page: { after?: string; limit?: number } = {}) {
    const query = new URLSearchParams({ type });
    if (page.after !== undefined) query.set('after', page.after);
    if (page.limit !== undefined) query.set('limit', String(page.limit));
    return sharedPage.parse(await this.json('app/shared?' + query));
  }
  /** Facts a local model extracted from record types this credential can read. */
  async appMemories(page: { after?: string; limit?: number } = {}) {
    const query = new URLSearchParams();
    if (page.after !== undefined) query.set('after', page.after);
    if (page.limit !== undefined) query.set('limit', String(page.limit));
    return appMemoryPage.parse(await this.json('app/memories' + (query.size ? '?' + query : '')));
  }
  async appManifests() {
    return validateAppCatalog(await this.json<unknown>('me/app-manifests'));
  }
  async loginSessions() {
    return loginSessions.parse(await this.json('me/sessions'));
  }
  async revokeSession(id: string) {
    await this.send('me/sessions/' + sessionId.parse(id), 'DELETE');
  }
  async authorizationImpact(appId: string) {
    return authorizationImpact.parse(
      await this.json('me/authorizations/impact', 'POST', { appId }),
    );
  }
  authorizations() {
    return this.json<Authorizations>('me/authorizations');
  }
  async revokeApplication(appId: string) {
    await this.send('me/authorizations/revoke', 'POST', { appId });
  }
  async revokePersonalToken(id: string) {
    await this.send('me/tokens/' + encodeURIComponent(id), 'DELETE');
  }
  accessAudit(query: AccessAuditQuery = {}) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined) params.set(k, String(v));
    return this.json<AccessAuditPage>('me/access-audit' + (params.size ? '?' + params : ''));
  }
  projectionDelta(input: ProjectionDeltaInput) {
    return this.json<ProjectionDeltaPage>('projections/delta', 'POST', input);
  }
  createProposalGrant(input: ProposalGrantInput) {
    return this.json<ProposalGrant & { token: string }>('me/proposal-grants', 'POST', input);
  }
  proposalGrants() {
    return this.json<{ items: ProposalGrant[] }>('me/proposal-grants');
  }
  async revokeProposalGrant(id: string) {
    await this.send('me/proposal-grants/' + encodeURIComponent(id), 'DELETE');
  }
  submitProposal(input: ProposalInput) {
    return this.json<ProposalReceipt>('ai/proposals', 'POST', input);
  }
  async previewProposals(input: ProposalPreviewInput) {
    return proposalPreview.parse(await this.json('me/proposals/preview', 'POST', input));
  }
  async reviewProposals(input: ProposalReviewInput) {
    return proposalReview.parse(await this.json('me/proposals/review', 'POST', input));
  }
  proposals(query: ProposalQuery = {}) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query))
      if (value !== undefined) params.set(name, String(value));
    return this.json<ProposalPage>('me/proposals' + (params.size ? '?' + params : ''));
  }
  proposal(id: string) {
    return this.json<ProposalDetail>('me/proposals/' + encodeURIComponent(id));
  }
  approveProposal(id: string, expectedOp: string) {
    return this.json<ProposalSummary>(
      'me/proposals/' + encodeURIComponent(id) + '/approve',
      'POST',
      { expectedOp },
    );
  }
  rejectProposal(id: string) {
    return this.json<ProposalSummary>(
      'me/proposals/' + encodeURIComponent(id) + '/reject',
      'POST',
      {},
    );
  }
  undoProposal(id: string, expectedOp: string) {
    return this.json<ProposalSummary>('me/proposals/' + encodeURIComponent(id) + '/undo', 'POST', {
      expectedOp,
    });
  }
  async watchSync(cursor = 0, waitMs = 15000, signal?: AbortSignal): Promise<SyncWatchResult> {
    const query = new URLSearchParams({ cursor: String(cursor), waitMs: String(waitMs) });
    const response = await this.send(
      'sync/watch?' + query,
      'GET',
      undefined,
      true,
      this.session(),
      this.credentials.zoneId,
      signal,
    );
    return (await response.json()) as SyncWatchResult;
  }
  appGrantPolicies() {
    return this.json<{ version: 1; items: EvidencePolicyDescriptor[] }>('me/app-grants/policies');
  }
  previewAppGrant(input: AppGrantPreviewInput) {
    return this.json<{ version: 1; items: Evidence[]; next?: string }>(
      'me/app-grants/preview',
      'POST',
      input,
    );
  }
  async revokeAppGrants(appId: string, zoneId: string) {
    await this.send('me/app-grants?' + new URLSearchParams({ appId, zoneId }), 'DELETE');
  }
  createAppGrant(input: AppGrantInput) {
    return this.json<AppGrant & { token: string }>('me/app-grants', 'POST', input);
  }
  appGrants() {
    return this.json<{ items: AppGrant[] }>('me/app-grants');
  }
  async revokeAppGrant(id: string) {
    await this.send('me/app-grants/' + encodeURIComponent(id), 'DELETE');
  }
  listEvidence({ limit, after }: { limit?: number; after?: string } = {}) {
    const query = new URLSearchParams();
    if (limit !== undefined) query.set('limit', String(limit));
    if (after !== undefined) query.set('after', after);
    return this.json<{ version: 1; items: Evidence[]; next?: string }>(
      'memory/evidence' + (query.size ? '?' + query : ''),
    );
  }
  searchMemory(input: {
    inside?: boolean;
    after?: string;
    q: string;
    day?: string;
    timeZone?: string;
    type?: string;
    limit?: number;
    scope?: 'zone' | 'all' | 'selected';
    zoneIds?: string[];
  }) {
    return this.json<{
      coverage: {
        pending: number;
        failed?: number;
        vectors: string;
        locations?: 'limited' | 'ready';
      };
      next?: string | null;
      region?:
        | { state: 'resolved'; id: string; version: string }
        | { state: 'ambiguous' | 'unresolved' | 'limited' };
      day?: string;
      timeZone: string;
      answer?: {
        state: string;
        recordId?: string;
        revision?: string;
        zoneId?: string;
        localTime?: string;
        start?: string;
      };
      items: Array<{
        zoneId: string;
        recordId: string;
        revision: string;
        type: string;
        anchor: string;
        excerpt: string;
        page?: number;
        metadata?: {
          pages?: number;
          processedPages?: number;
          skipped?: string;
          [key: string]: unknown;
        };
        methods: string[];
        evidence?: Evidence[];
        title: string;
        event: {
          status: string;
          timeZone: string;
          localTime: string | null;
          start: string | null;
          drivingTest: boolean;
          evidence: string;
        } | null;
        inDay: boolean;
        partial: boolean;
      }>;
    }>('memory/search', 'POST', input);
  }
  /** What an assistant should read before answering, or a clear statement that nothing fits. */
  memoryContext(input: {
    q: string;
    type?: string;
    day?: string;
    timeZone?: string;
    limit?: number;
  }) {
    return this.json<MemoryContext>('memory/context', 'POST', input);
  }
  memoryStatus() {
    return this.json<{ pending: number; failed: number; indexed: number; deferred?: number }>(
      'memory/status',
    );
  }
  processMemory(limit = 2) {
    return this.json<{ processed: number; failed: number; deferred?: number }>(
      'memory/process',
      'POST',
      { limit },
    );
  }
  async indexRecords(query: IndexRecordQuery = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) params.set(key, String(value));
    return indexRecordPage.parse(
      await this.json('memory/index/records' + (params.size ? '?' + params : '')),
    );
  }
  async retryIndexRecords(input: IndexRecordRetry) {
    return indexRetryReceipt.parse(
      await this.json('memory/index/records/retry', 'POST', indexRecordRetry.parse(input)),
    );
  }
  async reindexJobs(query: ReindexQuery = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) params.set(key, String(value));
    return reindexPage.parse(
      await this.json('memory/reindex/jobs' + (params.size ? '?' + params : '')),
    );
  }
  async resumeReindex(id: string, expectedUpdatedAt: number) {
    return reindexJob.parse(
      await this.json(
        'memory/reindex/jobs/' + reindexJob.shape.id.parse(id) + '/resume',
        'POST',
        resumeReindex.parse({ expectedUpdatedAt }),
      ),
    );
  }
  async scheduleReindex(key: string): Promise<ReindexJob> {
    return reindexJob.parse(
      await this.json('memory/reindex/jobs', 'POST', submitReindex.parse({ key })),
    );
  }
  async reindexStatus(id: string): Promise<ReindexJob> {
    return reindexJob.parse(
      await this.json('memory/reindex/jobs/' + reindexJob.shape.id.parse(id)),
    );
  }
  async cancelReindex(id: string): Promise<ReindexJob> {
    return reindexJob.parse(
      await this.json('memory/reindex/jobs/' + reindexJob.shape.id.parse(id), 'DELETE'),
    );
  }
  reindexMemory() {
    return this.json<{ pending: number }>('memory/reindex', 'POST', {});
  }
  search(filter: Record<string, string>) {
    return this.json<{ items: CloudRecord[]; next: number | null }>(
      'search?' + new URLSearchParams(filter),
    );
  }
  /** Turns a fresh login into one that every app on this device can share. */
  async rememberDevice(options: { cookie?: boolean; label?: string } = {}) {
    const result = deviceSignIn.parse(await this.json('auth/device', 'POST', options));
    // The device key replaces the login's refresh token.
    const { refreshToken: _, ...credentials } = this.credentials;
    this.credentials = credentials;
    return result;
  }
  /** Issues an access token from the device key, or from its cookie in a browser. */
  async deviceSession(deviceKey?: string) {
    return deviceSession.parse(await this.json('auth/device/session', 'POST', { deviceKey }));
  }
  /** A one-time code that signs in another device. Show it as a QR code. */
  async pairDevice() {
    return devicePairing.parse(await this.json('auth/device/pair', 'POST', {}));
  }
  /** Whose account a code signs in to. The code can still be used afterwards. */
  async previewDevice(code: string) {
    return devicePreview.parse(await this.json('auth/device/preview', 'POST', { code }));
  }
  /** Signs this device in with a code from another one. Continue with `deviceSession`. */
  async claimDevice(code: string, label?: string, options: { cookie?: boolean } = {}) {
    return deviceClaim.parse(
      await this.json('auth/device/claim', 'POST', { code, label, ...options }),
    );
  }
  /** Whether the server still waits for its owner, and whether it is only for tests. */
  async setupState() {
    return setupState.parse(await this.json('auth/setup'));
  }
  /** Erases every account and file of a sandbox. Other servers refuse. */
  async resetSandbox() {
    return setupTicket.parse(await this.json('auth/sandbox/reset', 'POST', {}));
  }
  async renameAccount(name: string) {
    await this.send('me', 'PATCH', { name });
  }
  account() {
    return this.json<{
      id: string;
      email: string;
      name: string;
      zoneId: string;
      /** Runs this server. */
      admin: boolean;
      /** Changes with every new photo. A server without photos leaves it out. */
      photo?: string | null;
    }>('me');
  }
  async accountPhoto() {
    return (await this.send('me/photo', 'GET')).blob();
  }
  /** A square JPEG, PNG or WebP of at most 256 KiB. */
  async setAccountPhoto(photo: ArrayBuffer) {
    return (await this.json<{ photo: string }>('me/photo', 'PUT', photo)).photo;
  }
  async removeAccountPhoto() {
    await this.send('me/photo', 'DELETE');
  }
  /** What the person chose for all of their apps. */
  async settings() {
    return userSettings.parse(await this.json('me/settings')).settings;
  }
  /** Changes only the named settings and returns all of them. `null` removes one. */
  async changeSettings(settings: UserSettingsChange) {
    return userSettings.parse(await this.json('me/settings', 'PATCH', { settings })).settings;
  }
  /** A guest contact is the host's local identity for this invitation. */
  guestScope(contactId: string, zoneId: string): ReplicaScope {
    if (!this.credentials.accessToken.startsWith('guest_')) throw Error('guest_only');
    if (!contactId || !zoneId) throw Error('invalid_scope');
    return { origin: this.url.origin, accountId: contactId, grantId: contactId, zoneId };
  }
  /** Pin a replica to one session or guest invitation without a network call. */
  syncProvider({ origin, accountId, zoneId, grantId }: ReplicaScope): SyncProvider {
    const session = this.session();
    const guest = session.accessToken.startsWith('guest_');
    const app = session.accessToken.startsWith('app_');
    if (
      new URL(origin).origin !== this.url.origin ||
      !zoneId ||
      !accountId ||
      (guest ? grantId !== accountId || !!session.refreshToken : grantId !== undefined)
    )
      throw Error('invalid_scope');
    let verified = false;
    const request = async <T>(
      path: string,
      body?: unknown,
      method = body ? 'POST' : 'GET',
    ): Promise<T> => {
      if (this.session() !== session) throw Error('session_changed');
      if (guest && (!verified || method === 'POST')) {
        const contact = await this.shared();
        if (contact.id !== grantId) throw Error('contact_mismatch');
        const zone = contact.items.find((item) => item.zoneId === zoneId);
        if (contact.state !== 'active' || !zone || zone.expires <= Date.now())
          throw new CloudError(403, 'share_unavailable');
        if (method === 'POST' && zone.role !== 'edit') throw new CloudError(403, 'share_forbidden');
        verified = true;
      } else if (app && !verified) {
        const identity = await this.appIdentity();
        if (identity.accountId !== accountId || identity.zoneId !== zoneId)
          throw Error('account_mismatch');
        verified = true;
      } else if (!verified) {
        session.account ??= this.account().then(
          ({ id }) => id,
          (error: unknown) => {
            session.account = undefined;
            throw error;
          },
        );
        if ((await session.account) !== accountId) throw Error('account_mismatch');
        verified = true;
      }
      return this.json<T>(path, method, body, session, path.startsWith('zones/') ? '' : zoneId);
    };
    const provider: SyncProvider = {
      assertScope: (scope) => {
        if (
          new URL(scope.origin).origin !== this.url.origin ||
          scope.accountId !== accountId ||
          scope.zoneId !== zoneId ||
          scope.grantId !== grantId
        )
          throw Error('scope_mismatch');
      },
      pull: (cursor = 0, limit = 30, checkpoint) =>
        request<Feed>(
          'sync?cursor=' +
            cursor +
            '&limit=' +
            limit +
            (guest || app || !checkpoint ? '' : '&checkpoint=' + encodeURIComponent(checkpoint)),
        ),
      push: (operations, checkpoint) =>
        request<{ items: CloudRecord[] }>('sync', { operations, checkpoint }),
    };
    if (!guest && !app) {
      provider.connectorTarget = (source, type) =>
        request<{ record: CloudRecord; op: string }>(
          'records/connector-target?' + new URLSearchParams({ source, type }),
        );
      provider.ensureZone = (name) =>
        request<{ id: string; name: string }>(
          'zones/' + encodeURIComponent(zoneId),
          { name },
          'PUT',
        );
    }
    if (!guest) {
      provider.upload = async (hash, data) => {
        const receipt = await request<{ hash: string; size: number }>(
          'assets/' + encodeURIComponent(hash),
          data,
          'PUT',
        );
        if (receipt.hash !== hash || receipt.size !== data.byteLength)
          throw Error('invalid_asset_receipt');
      };
    }
    return provider;
  }
  pull(cursor = 0, limit = 30) {
    return this.json<Feed>('sync?cursor=' + cursor + '&limit=' + limit);
  }
  push(operations: Mutation[]) {
    return this.json<{ items: CloudRecord[] }>('sync', 'POST', { operations });
  }
  /** Reads all of one space of this account, for a copy that the owner keeps. */
  zoneReader(zoneId: string) {
    const session = this.session();
    const get = (path: string) => this.send(path, 'GET', undefined, true, session, zoneId);
    return {
      pull: async (cursor: number) =>
        (await (await get(`sync?cursor=${cursor}&limit=50`)).json()) as Feed,
      assets: async (after?: string) =>
        (await (await get(after ? `assets?after=${after}` : 'assets')).json()) as {
          items: { hash: string; size: number }[];
          next?: string;
        },
      download: async (hash: string) =>
        (await get('assets/' + encodeURIComponent(hash))).arrayBuffer(),
    };
  }
  async upload(hash: string, data: ArrayBuffer) {
    await this.send('assets/' + encodeURIComponent(hash), 'PUT', data);
  }
  /** A file of one zone of this account. */
  async zoneFile(zoneId: string, hash: string) {
    const path = 'assets/' + encodeURIComponent(hash);
    const response = await this.send(path, 'GET', undefined, true, this.session(), zoneId);
    return response.arrayBuffer();
  }
  /** The small copy of a picture. It answers 404 until a client has made one. */
  async zoneThumbnail(zoneId: string, hash: string) {
    const path = `assets/${encodeURIComponent(hash)}/thumbnail`;
    return (await this.send(path, 'GET', undefined, true, this.session(), zoneId)).blob();
  }
  /** Keeps a small copy beside the original. The first one stays. */
  async putThumbnail(zoneId: string, hash: string, thumbnail: Blob) {
    const path = `assets/${encodeURIComponent(hash)}/thumbnail`;
    const session = this.session();
    const data = await thumbnail.arrayBuffer();
    await this.send(path, 'PUT', data, true, session, zoneId);
  }
  async zoneHistory(zoneId: string, id: string, offset = 0) {
    const path = `records/${encodeURIComponent(id)}/history?offset=${offset}`;
    const response = await this.send(path, 'GET', undefined, true, this.session(), zoneId);
    return (await response.json()) as { items: Feed['items'] };
  }
  /** A temporary link to one original. Never put a session credential in a media URL. */
  async assetLink(zoneId: string, hash: string) {
    const response = await this.send(
      'assets/' + encodeURIComponent(hash) + '/downloads',
      'POST',
      {},
      true,
      this.session(),
      zoneId,
    );
    const { url } = (await response.json()) as { url: string };
    if (typeof url !== 'string' || !/^\/download\/[a-f0-9]{64}$/.test(url))
      throw Error('invalid_download_link');
    return this.homeOrigin + url;
  }
  async download(hash: string) {
    return (await this.send('assets/' + encodeURIComponent(hash), 'GET')).arrayBuffer();
  }
}
