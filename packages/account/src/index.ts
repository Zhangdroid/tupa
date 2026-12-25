import { CloudError, TupaClient, type Credentials } from '@tupa/sdk';

export interface AccountUser {
  id: string;
  email: string;
  name: string;
  zoneId: string;
  /** Null without one, and missing when the server is too old to keep photos. */
  photo?: AccountPhoto | null;
  /** Runs this server. Missing in a sign-in remembered by an earlier version. */
  admin?: boolean;
}
export interface AccountPhoto {
  /** Another one for every new photo. */
  id: string;
  /** The picture itself, so it shows offline and from the first frame. */
  url: string;
}
export type AccountState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  /**
   * `offline` means the server has not confirmed the sign-in yet. While it is being asked for the
   * first time, `asking` is set too, so that a page does not call a slow server unreachable.
   */
  | { status: 'signed-in'; user: AccountUser; offline: boolean; asking?: boolean };

export interface AccountOptions {
  /** The server. A web app is served by it, so the page's own address is the default. */
  origin?: string;
  transport?: typeof fetch;
  /** Remembers who is signed in for offline starts. It never receives a credential. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;
  /** Tells the other open Tupa apps about a sign-in or sign-out. */
  channel?: Pick<BroadcastChannel, 'postMessage' | 'addEventListener' | 'close'> | undefined;
  /** The name of this browser in the owner's list of devices. */
  label?: string;
}
/** Lets someone create an account: the link of a new server, or an invitation from its owner. */
export type AccountInvitation = { ticket: string } | { join: string };
const proofOf = (from: AccountInvitation) =>
  'join' in from ? { join: from.join } : { bootstrap: 'setup_' + from.ticket };

const storageKey = 'tupa.account';

const refused = (error: unknown) => error instanceof CloudError && error.status === 401;

/**
 * The sign-in that every Tupa web app on one server shares. The device key
 * stays in an HttpOnly cookie. This page holds only a short-lived access token.
 */
export class Account {
  readonly origin: string;
  /** Requests renew their access token by themselves. */
  readonly client: TupaClient;
  private current: AccountState = { status: 'loading' };
  private listeners = new Set<() => void>();
  private generation = 0;
  private storage: AccountOptions['storage'];
  private channel: AccountOptions['channel'];
  private label: string | undefined;

  constructor(options: AccountOptions = {}) {
    this.origin = options.origin ?? location.origin;
    this.storage = 'storage' in options ? options.storage : globalThis.localStorage;
    this.channel =
      'channel' in options
        ? options.channel
        : typeof BroadcastChannel === 'undefined'
          ? undefined
          : new BroadcastChannel(storageKey);
    this.label = options.label;
    this.client = new TupaClient(
      this.origin,
      undefined,
      options.transport ?? ((url, init) => fetch(url, init)),
      () => this.renew(),
    );
    this.channel?.addEventListener('message', () => void this.restore());
  }

  get state() {
    return this.current;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Finds the sign-in left by any Tupa app on this server. Call it when the page opens. */
  async restore() {
    const generation = ++this.generation;
    const last = this.current.status === 'loading' ? this.remembered() : undefined;
    // What this browser keeps opens at once. A slow server must not hold it back.
    if (last) this.set({ status: 'signed-in', user: last, offline: true, asking: true });
    try {
      // The client asks for access itself, and shares it with whatever else the page asks for.
      if (last) return await this.finish(generation);
      const session = await this.client.deviceSession();
      if (generation !== this.generation) return;
      // Replacing the credentials would interrupt a sync that is still valid.
      if (this.current.status === 'signed-in' && this.current.user.zoneId === session.zoneId) {
        this.online();
        // Another app may have changed the name or the photo.
        return await this.finish(generation);
      }
      this.client.credentials = session;
      await this.finish(generation);
    } catch (error) {
      if (generation !== this.generation) return;
      if (refused(error)) return this.forget();
      const user = this.remembered();
      if (user) this.set({ status: 'signed-in', user, offline: true });
      else if (this.current.status === 'loading') this.set({ status: 'signed-out' });
    }
  }

  /** Also asks for the passkey when the account requires both. */
  async signIn(input: { email: string; password: string }) {
    const generation = ++this.generation;
    const step = await this.client.login(input.email, input.password);
    if ('next' in step) await this.usePasskey(step.transaction, step.options);
    await this.keep(generation);
  }

  async signInWithPasskey() {
    const generation = ++this.generation;
    const step = await this.client.passkeyLogin();
    await this.usePasskey(step.transaction, step.options);
    await this.keep(generation);
  }

  /** Creates an account and signs in. */
  async setUp(input: AccountInvitation & { name: string; email: string; password: string }) {
    const generation = ++this.generation;
    await this.client.register(input.email, input.password, {
      name: input.name,
      ...proofOf(input),
    });
    await this.keep(generation);
  }

  /**
   * Creates an account with a passkey and no password. Show the returned
   * recovery codes to the person, because the server cannot show them again.
   */
  async setUpWithPasskey(input: AccountInvitation & { name: string; email: string }) {
    const generation = ++this.generation;
    const { name, email } = input;
    const applicant = { name, email, ...proofOf(input) };
    const { transaction, options } = await this.client.passkeySignup(applicant);
    const response = await createPasskey(options);
    const { recoveryCodes } = await this.client.finishPasskeySignup(
      applicant,
      transaction,
      response,
      this.label,
    );
    // The account exists now. A lost connection must not hide the codes, and the
    // person can sign in with the new passkey later.
    await this.keep(generation).catch(() => {});
    return recoveryCodes;
  }

  /** Signs in once with a recovery code. The person should add a new passkey next. */
  async recover(input: { email: string; code: string }) {
    const generation = ++this.generation;
    await this.client.signInWithRecoveryCode(input.email, input.code);
    await this.keep(generation);
  }

  /** Signs in with the code that another device shows. It replaces an earlier sign-in. */
  async pair(code: string) {
    const generation = ++this.generation;
    await this.client.claimDevice(code, this.label, { cookie: true });
    const session = await this.client.deviceSession();
    if (generation !== this.generation) return;
    this.client.credentials = session;
    await this.finish(generation);
    this.channel?.postMessage('changed');
  }

  async rename(name: string) {
    const generation = this.generation;
    await this.client.renameAccount(name);
    await this.finish(generation);
    this.channel?.postMessage('changed');
  }

  /** A square JPEG, PNG or WebP of at most 256 KiB. */
  async setPhoto(photo: Blob) {
    const generation = this.generation;
    const data = await photo.arrayBuffer();
    const id = await this.client.setAccountPhoto(data);
    this.showPhoto(generation, { id, url: dataUrl(photo.type, data) });
    this.channel?.postMessage('changed');
  }

  async removePhoto() {
    const generation = this.generation;
    await this.client.removeAccountPhoto();
    this.showPhoto(generation, null);
    this.channel?.postMessage('changed');
  }

  /** Leave out the password for an account that has none. */
  async addPasskey(password?: string) {
    const { transaction, options } = await this.confirmed(password, () =>
      this.client.enroll(password),
    );
    const response = await createPasskey(options);
    await this.client.finishEnrollment(transaction, response, this.label);
  }

  /** Replaces every earlier recovery code. */
  async createRecoveryCodes(password?: string) {
    const { recoveryCodes } = await this.confirmed(password, () =>
      this.client.createRecoveryCodes(password),
    );
    return recoveryCodes;
  }

  /** Sets a first password too, for an account that has only passkeys. */
  changePassword(next: string, password?: string) {
    return this.confirmed(password, () => this.client.changePassword(next, password));
  }

  /** Erases this person's data on the server, and then what the apps keep in this browser. */
  async deleteAccount(password?: string) {
    if (this.current.status !== 'signed-in') throw Error('signed_out');
    const { id } = this.current.user;
    await this.confirmed(password, () => this.client.deleteAccount(password));
    this.generation++;
    this.forget();
    this.channel?.postMessage('changed');
    void eraseLocalCopies(id);
  }

  /** Erases the account of someone else and all they own. Only for the server's administrator. */
  removePerson(id: string, password?: string) {
    return this.confirmed(password, () => this.client.removePerson(id, password));
  }

  /** Erases a test server. The result starts its setup again. */
  async resetSandbox() {
    this.generation++;
    const ticket = await this.client.resetSandbox();
    this.forget();
    this.channel?.postMessage('changed');
    return ticket;
  }

  /** Signs out every Tupa app in this browser. It needs the server, which ends the sign-in. */
  async signOut() {
    this.generation++;
    try {
      this.client.credentials = await this.client.deviceSession();
      await this.client.logout();
    } catch (error) {
      if (!refused(error)) throw error;
    }
    this.forget();
    this.channel?.postMessage('changed');
  }

  close() {
    this.generation++;
    this.channel?.close();
    this.listeners.clear();
  }

  /** Signs in again when the server wants a login from the last ten minutes. */
  private async confirmed<T>(password: string | undefined, action: () => Promise<T>) {
    try {
      return await action();
    } catch (error) {
      const stale = error instanceof CloudError && error.message === 'recent_login_required';
      if (!stale || this.current.status !== 'signed-in') throw error;
      const { email, id } = this.current.user;
      if (password === undefined) await this.signInWithPasskey();
      else await this.signIn({ email, password });
      // The person may have picked the passkey of another account.
      if (this.current.user.id !== id) throw Error('account_changed', { cause: error });
      return action();
    }
  }

  private async usePasskey(transaction: string, options: PublicKeyCredentialRequestOptionsJSON) {
    const credential = await navigator.credentials.get({
      publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
    });
    if (!credential) throw Error('passkey_cancelled');
    await this.client.finishLogin(
      transaction,
      (credential as PublicKeyCredential).toJSON() as AuthenticationResponseJSON,
    );
  }

  private async keep(generation: number) {
    await this.client.rememberDevice({
      cookie: true,
      ...(this.label ? { label: this.label } : {}),
    });
    await this.finish(generation);
    this.channel?.postMessage('changed');
  }

  private async finish(generation: number) {
    const { id, email, name, zoneId, photo, admin } = await this.client.account();
    // A newer sign-in or sign-out has already replaced this one.
    if (generation !== this.generation) return;
    const last = this.current.status === 'signed-in' ? this.current.user : this.remembered();
    const known = last?.id === id ? last.photo : undefined;
    const user: AccountUser = { id, email, name, zoneId, admin };
    // The earlier photo stays until the new one is here.
    if (photo !== undefined) user.photo = photo === null ? null : (known ?? null);
    this.remember(user);
    this.set({ status: 'signed-in', user, offline: false });
    if (photo && known?.id !== photo) void this.loadPhoto(generation, photo);
  }

  private async loadPhoto(generation: number, id: string) {
    try {
      const photo = await this.client.accountPhoto();
      this.showPhoto(generation, { id, url: dataUrl(photo.type, await photo.arrayBuffer()) });
    } catch {
      // The letter stands in. The next visit tries again.
    }
  }

  private showPhoto(generation: number, photo: AccountPhoto | null) {
    if (generation !== this.generation || this.current.status !== 'signed-in') return;
    const user = { ...this.current.user, photo };
    this.remember(user);
    this.set({ ...this.current, user });
  }

  private remember(user: AccountUser) {
    try {
      this.storage?.setItem(storageKey, JSON.stringify(user));
    } catch {
      // The storage is full or refused. The person signs in from the server next time.
    }
  }

  private async renew(): Promise<Credentials> {
    const expected = this.current.status === 'signed-in' ? this.current.user.zoneId : undefined;
    let session;
    try {
      session = await this.client.deviceSession();
    } catch (error) {
      if (refused(error)) this.forget();
      throw error;
    }
    // Another app may have signed in as someone else. Never send this person's
    // pending changes with that person's access.
    if (expected && session.zoneId !== expected) {
      void this.restore();
      throw Error('account_changed');
    }
    // The client takes the session once this returns. Whoever waits for the server may ask then.
    setTimeout(() => this.online());
    return session;
  }

  private online() {
    if (this.current.status === 'signed-in' && this.current.offline)
      this.set({ status: 'signed-in', user: this.current.user, offline: false });
  }

  private forget() {
    // The last answers of the server, which the main app keeps for a time without a connection.
    const user = this.remembered();
    if (user) globalThis.indexedDB?.deleteDatabase(`tupa.answers.${user.id}`);
    this.client.credentials = { accessToken: '' };
    this.storage?.removeItem(storageKey);
    this.set({ status: 'signed-out' });
  }

  private remembered(): AccountUser | undefined {
    try {
      const user = JSON.parse(this.storage?.getItem(storageKey) ?? 'null') as AccountUser | null;
      return typeof user?.id === 'string' && typeof user.zoneId === 'string' ? user : undefined;
    } catch {
      return undefined;
    }
  }

  private set(state: AccountState) {
    this.current = state;
    for (const listener of this.listeners) listener();
  }
}

/** The server names the type by looking at the bytes, and only sends formats that hold pictures. */
function dataUrl(type: string, data: ArrayBuffer) {
  let text = '';
  const bytes = new Uint8Array(data);
  // One call cannot take an argument for every byte of a photo.
  for (let at = 0; at < bytes.length; at += 8192)
    text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return `data:${type};base64,${btoa(text)}`;
}

async function createPasskey(options: PublicKeyCredentialCreationOptionsJSON) {
  const credential = await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
  });
  if (!credential) throw Error('passkey_cancelled');
  return (credential as PublicKeyCredential).toJSON() as RegistrationResponseJSON;
}

/** The records of every app for one person. An app still holds them until it has closed. */
async function eraseLocalCopies(user: string) {
  // Files that still wait for their upload.
  globalThis.indexedDB?.deleteDatabase(`tupa.files.${user}`);
  const root = await globalThis.navigator?.storage?.getDirectory?.().catch(() => undefined);
  if (!root) return;
  for (let attempt = 0; attempt < 10; attempt++) {
    let left = 0;
    for await (const name of root.keys())
      if (name.startsWith('tupa.') && name.endsWith('.' + user))
        await root.removeEntry(name, { recursive: true }).catch(() => left++);
    if (!left) return;
    await new Promise((done) => setTimeout(done, 300));
  }
}

export function createAccount(options?: AccountOptions) {
  const account = new Account(options);
  void account.restore();
  return account;
}
