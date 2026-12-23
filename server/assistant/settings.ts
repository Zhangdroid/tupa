import {
  assistantAgreement,
  assistantSettingsInput,
  type AssistantModelChoice,
  type AssistantModels,
  type AssistantProvider,
  type AssistantSettings,
  type AssistantState,
} from '@tupa/schemas/assistant';
import { bytes, Failure, requireThat, type Platform, type Principal } from '../core/platform';
import { hosted, hostedModels, ownModels, providerBase, ProviderError } from './providers';
import { candidates, chosenFrom } from './models';
import type { Protocol } from './wire';

export interface Choice {
  provider: AssistantProvider;
  protocol: Protocol;
  endpoint: string;
  /** One that the key can use, for everyday questions. */
  model: string;
  models: AssistantModelChoice;
  key: string | undefined;
}
type SavedChoice = Choice & { updated: number };
type Row = Omit<SavedChoice, 'key' | 'models'> & { key: string | null; models: string | null };

/** Before there were kinds of work, one model did everything. These were chosen by Tupa. */
const formerDefaults = ['claude-opus-5-6', 'gpt-6.2-sol', 'gpt-6.1-sol', 'deepseek-flash'];
const always = (model: string): AssistantModelChoice => ({
  quick: model,
  daily: model,
  deep: model,
});

/** Keys are encrypted with a secret that is not in the database, so a copy of it reveals none. */
async function vault(platform: Platform, user: string) {
  const secret = platform.pepper || platform.bootstrap;
  requireThat(secret, 503, 'key_storage_unavailable');
  const source = await crypto.subtle.importKey('raw', bytes(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: bytes(user), info: bytes('tupa.assistant.key.v1') },
    source,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const decode = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function lock(platform: Platform, user: string, key: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await vault(platform, user),
    bytes(key),
  );
  return `v1.${encode(iv)}.${encode(new Uint8Array(data))}`;
}
/** Undefined after the server's secret changed. The person then enters the key again. */
async function unlock(platform: Platform, user: string, stored: string) {
  const [version, iv, data] = stored.split('.');
  if (version !== 'v1' || !iv || !data) return undefined;
  try {
    const key = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(iv) },
      await vault(platform, user),
      decode(data),
    );
    return new TextDecoder().decode(key);
  } catch {
    return undefined;
  }
}

export async function readChoice(
  platform: Platform,
  user: string,
): Promise<SavedChoice | undefined> {
  const [row] = await platform.db.all<Row>(
    'SELECT provider,protocol,endpoint,model,models,key,updated FROM assistant_settings WHERE user=?',
    user,
  );
  if (!row) return;
  const models = row.models
    ? (JSON.parse(row.models) as AssistantModelChoice)
    : formerDefaults.includes(row.model) || row.provider === 'own'
      ? {}
      : always(row.model);
  return { ...row, models, key: row.key ? await unlock(platform, user, row.key) : undefined };
}

const savedBase = (endpoint: string) =>
  endpoint.replace(/\/(?:api\/chat|v1\/chat\/completions)$/, '');

export const shown = ({ provider, model, models, endpoint, key }: Choice): AssistantSettings => ({
  provider,
  model,
  models,
  hasKey: key !== undefined,
  host: new URL(endpoint).host,
  ...(provider === 'own' ? { endpoint: savedBase(endpoint) } : {}),
});

/** A server's own address can reach things on its network, so only its owner may enter one. */
export const mayUseOwnAddress = (p: Principal) => p.admin === 1;

const refused = (error: unknown): never => {
  if (error instanceof ProviderError) throw new Failure(422, error.failure);
  if (error instanceof Error && error.message === 'invalid_endpoint')
    throw new Failure(422, 'invalid_endpoint');
  throw error;
};

/** The models that this key or address offers now, and which of them Tupa would use. */
export async function models(platform: Platform, choice: Choice): Promise<AssistantModels> {
  const transport = platform.assistantFetch ?? fetch;
  const { provider, key, endpoint } = choice;
  let items;
  if (provider !== 'own') {
    requireThat(key, 422, 'key_rejected');
    items = await hostedModels(transport, provider, key).catch(refused);
  } else {
    const base = savedBase(endpoint);
    ({ items } = await ownModels(transport, base, key).catch(refused));
  }
  return { items, recommended: chosenFrom({ ...choice, models: {} }, items) };
}

export async function saveChoice(platform: Platform, p: Principal, raw: unknown) {
  const input = assistantSettingsInput.parse(raw);
  const transport = platform.assistantFetch ?? fetch;
  const before = await readChoice(platform, p.user);
  const { provider } = input;
  let found;
  let { key } = input;
  if (provider === 'own') {
    requireThat(mayUseOwnAddress(p), 403, 'owner_required');
    const address = input.endpoint ?? (before?.provider === 'own' && shown(before).endpoint);
    requireThat(address, 422, 'invalid_endpoint');
    // A saved key belongs to the address it was entered for.
    if (before?.provider === 'own' && shown(before).endpoint === normalizedBase(address))
      key ??= before.key;
    found = await ownModels(transport, address, key).catch(refused);
  } else {
    if (before?.provider === provider) key ??= before.key;
    requireThat(key, 422, 'key_rejected');
    const { protocol, endpoint } = hosted[provider];
    found = {
      protocol,
      endpoint,
      items: await hostedModels(transport, provider, key).catch(refused),
    };
  }
  const { items, protocol, endpoint } = found;
  // Another provider has other models, so what was chosen before means nothing there.
  const kept = before?.provider === provider ? before : undefined;
  const wanted = input.models ?? (input.model ? always(input.model) : (kept?.models ?? {}));
  const missing = (name: string | undefined) => name !== undefined && !items.includes(name);
  const asked = input.model || input.models;
  requireThat(!asked || !Object.values(wanted).some(missing), 422, 'model_missing');
  // A model that the provider retired since then makes way for the recommended one.
  const chosen = Object.fromEntries(
    Object.entries(wanted).filter(([, name]) => name && !missing(name)),
  ) as AssistantModelChoice;
  const last = kept && items.includes(kept.model) ? kept.model : items[0];
  requireThat(last, 422, 'model_missing');
  const model =
    candidates({ provider, model: last, models: chosen }, 'daily').find((name) =>
      items.includes(name),
    ) ?? last;
  const stored = key ? await lock(platform, p.user, key) : null;
  // A slow model listing must not restore settings removed in another window.
  const saved = await platform.db.run(
    `INSERT INTO assistant_settings(user,provider,protocol,endpoint,model,models,key,updated)
     SELECT ?,?,?,?,?,?,?,?
     WHERE (SELECT updated FROM assistant_settings WHERE user=?) IS ?
       AND EXISTS(SELECT 1 FROM sessions a JOIN users u ON u.id=a.user
         WHERE a.token=? AND a.user=? AND a.scope='session' AND u.deleting=0
         AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000)
     ON CONFLICT(user) DO UPDATE SET provider=excluded.provider,
       protocol=excluded.protocol,endpoint=excluded.endpoint,model=excluded.model,
       models=excluded.models,key=excluded.key,updated=excluded.updated`,
    p.user,
    provider,
    protocol,
    endpoint,
    model,
    JSON.stringify(chosen),
    stored,
    Math.max(Date.now(), (before?.updated ?? 0) + 1),
    p.user,
    before?.updated ?? null,
    p.token,
    p.user,
  );
  requireThat(saved, 409, 'settings_changed');
  return shown({ provider, protocol, endpoint, model, models: chosen, key });
}

const normalizedBase = (address: string) => {
  try {
    return providerBase(address);
  } catch {
    return undefined;
  }
};

export const forgetChoice = (platform: Platform, user: string) =>
  platform.db.run('DELETE FROM assistant_settings WHERE user=?', user);

interface Agreement {
  agreed: number;
  updated: number;
}
/** What the person said about the company that runs the small model now. */
const agreement = async ({ db, smallModel }: Platform, user: string) =>
  smallModel &&
  (
    await db.all<Agreement>(
      'SELECT agreed,updated FROM assistant_agreements WHERE user=? AND host=?',
      user,
      smallModel.host,
    )
  )[0];

/** The model that the server brings along, for a person who agreed to it and chose no other. */
export async function smallModelFor(platform: Platform, user: string, choice: Choice | undefined) {
  if (choice) return undefined;
  return (await agreement(platform, user))?.agreed ? platform.smallModel : undefined;
}

export async function stateOf(platform: Platform, p: Principal): Promise<AssistantState> {
  const choice = await readChoice(platform, p.user);
  const said = await agreement(platform, p.user);
  const state = {
    settings: choice ? shown(choice) : null,
    ownAddress: mayUseOwnAddress(p),
    server: null,
    offer: null,
  };
  if (!platform.smallModel) return state;
  const { model, host, company, terms } = platform.smallModel;
  if (!said?.agreed)
    return { ...state, offer: { model, host, company, terms, refused: Boolean(said) } };
  const agreedAt = new Date(said.updated).toISOString();
  const renewsAt = platform.smallModel.renews().toISOString();
  return { ...state, server: { model, host, company, renewsAt, agreedAt } };
}

export async function saveAgreement(platform: Platform, p: Principal, raw: unknown) {
  const { host, agreed } = assistantAgreement.parse(raw);
  const small = platform.smallModel;
  requireThat(small, 409, 'assistant_off');
  // They agreed to the company they were shown. It may be another one by now.
  requireThat(host === small.host, 409, 'settings_changed');
  await platform.db.run(
    `INSERT INTO assistant_agreements(user,host,agreed,updated) VALUES (?,?,?,?)
     ON CONFLICT(user) DO UPDATE SET host=excluded.host,agreed=excluded.agreed,
       updated=excluded.updated`,
    p.user,
    host,
    agreed ? 1 : 0,
    Date.now(),
  );
  return stateOf(platform, p);
}

// Recheck before another model request or tool call. An older question can
// also have been stopped by a new one, or its conversation removed.
export async function currentChoice(
  platform: Platform,
  p: Principal,
  choice: SavedChoice | undefined,
  answer?: string,
) {
  const [row] = await platform.db.all(
    `SELECT 1 FROM users u JOIN sessions a ON a.user=u.id
     LEFT JOIN assistant_settings s ON s.user=u.id
     WHERE u.id=? AND s.updated IS ? AND s.provider IS ? AND s.endpoint IS ? AND s.model IS ?
       AND a.token=? AND a.scope='session' AND u.deleting=0
       AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000
       AND (s.user IS NOT NULL OR EXISTS(
         SELECT 1 FROM assistant_agreements g WHERE g.user=u.id AND g.host=? AND g.agreed=1))
       AND (? IS NULL OR EXISTS(SELECT 1 FROM assistant_messages WHERE id=? AND state='running'))`,
    p.user,
    choice?.updated ?? null,
    choice?.provider ?? null,
    choice?.endpoint ?? null,
    choice?.model ?? null,
    p.token,
    platform.smallModel?.host ?? null,
    answer ?? null,
    answer ?? null,
  );
  return !!row;
}
