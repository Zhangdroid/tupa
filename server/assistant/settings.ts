import {
  assistantSettingsInput,
  type AssistantModelChoice,
  type AssistantModels,
  type AssistantProvider,
  type AssistantSettings,
} from '@tupa/schemas/assistant';
import { bytes, Failure, requireThat, type Platform, type Principal } from '../core/platform';
import { hosted, hostedModels, ownModels, ProviderError } from './providers';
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
type Row = Omit<Choice, 'key' | 'models'> & { key: string | null; models: string | null };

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

export async function readChoice(platform: Platform, user: string): Promise<Choice | undefined> {
  const [row] = await platform.db.all<Row>(
    'SELECT provider,protocol,endpoint,model,models,key FROM assistant_settings WHERE user=?',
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

export const shown = ({ provider, model, models, endpoint, key }: Choice): AssistantSettings => ({
  provider,
  model,
  models,
  hasKey: key !== undefined,
  host: new URL(endpoint).host,
  ...(provider === 'own' ? { endpoint: endpoint.replace(/(\/api|\/v1)\/.*$/, '') } : {}),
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
    const base = endpoint.replace(/(\/api|\/v1)\/.*$/, '');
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
    if (before?.provider === 'own' && shown(before).host === hostOf(address)) key ??= before.key;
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
  await platform.db.run(
    `INSERT INTO assistant_settings(user,provider,protocol,endpoint,model,models,key,updated)
     VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user) DO UPDATE SET provider=excluded.provider,
       protocol=excluded.protocol,endpoint=excluded.endpoint,model=excluded.model,
       models=excluded.models,key=excluded.key,updated=excluded.updated`,
    p.user,
    provider,
    protocol,
    endpoint,
    model,
    JSON.stringify(chosen),
    stored,
    Date.now(),
  );
  return shown({ provider, protocol, endpoint, model, models: chosen, key });
}

const hostOf = (address: string) => {
  try {
    return new URL(address).host;
  } catch {
    return undefined;
  }
};

export const forgetChoice = (platform: Platform, user: string) =>
  platform.db.run('DELETE FROM assistant_settings WHERE user=?', user);
