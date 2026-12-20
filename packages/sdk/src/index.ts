import type { Invocation, ModelProfile } from '@tupa/schemas/inference';
import type { CloudRecord, Mutation, Payload } from '@tupa/schemas';
export class CloudError extends Error {
  constructor(
    public readonly status: number,
    code: string,
  ) {
    super(code);
  }
}
export interface PasskeyStep {
  next: 'passkey';
  transaction: string;
  options: PublicKeyCredentialRequestOptionsJSON;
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
  zoneId: string;
  items: Array<{ seq: number; record: CloudRecord }>;
  cursor: number;
  hasMore: boolean;
}
export interface SyncProvider {
  pull(cursor?: number, limit?: number): Promise<Feed>;
  push(operations: Mutation[]): Promise<{ items: CloudRecord[] }>;
}
export class TupaClient implements SyncProvider {
  private url: URL;
  private refreshing: Promise<void> | undefined;
  constructor(
    origin: string,
    public credentials: Credentials = { accessToken: '' },
    private transport: typeof fetch = fetch,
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
  ): Promise<Response> {
    const headers = new Headers();
    const { accessToken, zoneId, refreshToken } = this.credentials;
    if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
    if (zoneId) headers.set('X-Zone-Id', zoneId);
    const request: RequestInit = { headers, redirect: 'error', method };
    if (body instanceof ArrayBuffer) request.body = body;
    else if (body !== undefined) {
      headers.set('Content-Type', 'application/json');
      request.body = JSON.stringify(body);
    }
    const res = await this.transport(new URL('/v1/' + path, this.url), request);
    if (res.status === 401 && refreshToken && retry && !path.startsWith('auth/')) {
      if (this.credentials.accessToken === accessToken) {
        this.refreshing ??= this.json<Credentials>('auth/refresh', 'POST', { refreshToken })
          .then((next) => {
            this.credentials = { ...next, ...(zoneId ? { zoneId } : {}) };
          })
          .finally(() => {
            this.refreshing = undefined;
          });
        await this.refreshing;
      }
      return this.send(path, method, body, false);
    }
    if (!res.ok) {
      const result = (await res.json().catch(() => null)) as { error?: unknown } | null;
      throw new CloudError(
        res.status,
        typeof result?.error === 'string' ? result.error : 'request_failed',
      );
    }
    return res;
  }
  private async json<T>(path: string, method = 'GET', body?: unknown) {
    const response = await this.send(path, method, body);
    return (await response.json()) as T;
  }
  schema(type: string) {
    return this.json<{ type: string; schemaVersion: number; payload: unknown }>(
      'schemas/' + encodeURIComponent(type),
    );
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
  invoke(request: Invocation) {
    return this.json<{ version: 1; model: string; task: string; output: unknown }>(
      'ai/invoke',
      'POST',
      request,
    );
  }
  async register(
    email: string,
    password: string,
    options: { invite?: string; name?: string; bootstrap?: string; device?: string } = {},
  ) {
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
  createZone(name: string) {
    return this.json<{ id: string; name: string }>('zones', 'POST', { name });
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
  enroll(password: string) {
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
  share(zoneId: string, label: string, role: 'view' | 'edit' = 'view', temporary = false) {
    return this.json<{ id: string; link: string; redeemBy: number; expires: number }>(
      'shares',
      'POST',
      { zoneId, label, role, temporary },
    );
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
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
      if (hash !== digest) throw Error('asset_corrupt');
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
  searchMemory(input: {
    q: string;
    day?: string;
    timeZone?: string;
    type?: string;
    limit?: number;
    scope?: 'zone' | 'all';
  }) {
    return this.json<{
      coverage: { pending: number; vectors: string };
      day?: string;
      timeZone: string;
      answer?: {
        state: string;
        recordId?: string;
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
        methods: string[];
        title: string;
        event: {
          status: string;
          start: string | null;
          drivingTest: boolean;
          evidence: string;
        } | null;
        inDay: boolean;
        partial: boolean;
      }>;
    }>('memory/search', 'POST', input);
  }
  memoryStatus() {
    return this.json<{ pending: number; failed: number; indexed: number }>('memory/status');
  }
  processMemory(limit = 2) {
    return this.json<{ processed: number; failed: number }>('memory/process', 'POST', { limit });
  }
  reindexMemory() {
    return this.json<{ pending: number }>('memory/reindex', 'POST', {});
  }
  search(filter: Record<string, string>) {
    return this.json<{ items: CloudRecord[]; next: number | null }>(
      'search?' + new URLSearchParams(filter),
    );
  }
  pull(cursor = 0, limit = 30) {
    return this.json<Feed>('sync?cursor=' + cursor + '&limit=' + limit);
  }
  push(operations: Mutation[]) {
    return this.json<{ items: CloudRecord[] }>('sync', 'POST', { operations });
  }
  async upload(hash: string, data: ArrayBuffer) {
    await this.send('assets/' + encodeURIComponent(hash), 'PUT', data);
  }
  async download(hash: string) {
    return (await this.send('assets/' + encodeURIComponent(hash), 'GET')).arrayBuffer();
  }
}
