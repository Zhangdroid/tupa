import { demoPerson, type DemoVisit } from '@tupa/account/demo';
import { TupaClient } from '@tupa/sdk';
import type { Engine } from './engine';
import type { Say } from './examples';

const day = 24 * 3_600_000;
export const sayIn =
  (locale: string): Say =>
  (english, chinese) =>
    locale.startsWith('zh') ? chinese : english;

const transportTo =
  ({ request }: Engine): typeof fetch =>
  (url, init) => {
    const { pathname, search } = new URL(url instanceof Request ? url.url : url);
    return request(pathname + search, init);
  };

/** Someone who signs in to this server, and stays signed in however the clock is set. */
export async function join(engine: Engine, origin: string, person: Person, proof?: object) {
  const transport = transportTo(engine);
  const client = new TupaClient(origin, undefined, transport);
  const { name, email, password } = person;
  if (proof) await client.register(email, password, { name, ...proof });
  else await client.login(email, password);
  const far = Date.now() + 4000 * day;
  await engine.platform.db.run(
    "UPDATE sessions SET expires=?,until_ms=? WHERE scope='session' AND label IS NULL",
    far,
    far,
  );
  const { accessToken } = client.credentials;
  return {
    client,
    token: accessToken,
    me: await client.account(),
    inZone: (zoneId: string) => new TupaClient(origin, { accessToken, zoneId }, transport),
  };
}
export interface Person {
  name: string;
  email: string;
  password: string;
}
export type Someone = Awaited<ReturnType<typeof join>>;

export const verifier = 'example-verifier-example-verifier-example-verifier';
/** Asks for access as an assistant does. The page `/connect` answers it. */
export async function askForAccess(engine: Engine, client_name: string, redirect: string) {
  const response = await engine.request('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name, redirect_uris: [redirect] }),
  });
  const { client_id } = (await response.json()) as { client_id: string };
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return {
    response_type: 'code' as const,
    client_id,
    redirect_uri: redirect,
    code_challenge: btoa(String.fromCharCode(...new Uint8Array(hash)))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', ''),
    code_challenge_method: 'S256' as const,
  };
}
const claude = 'https://claude.ai/api/mcp/auth_callback';

/** What someone else would send, and the page that it opens. */
export async function visit(
  what: DemoVisit,
  { engine, origin, locale }: { engine: Engine; origin: string; locale: string },
) {
  if (what === 'assistant') {
    const request = await askForAccess(engine, 'Claude', claude);
    return `/connect?${new URLSearchParams({ ...request, state: 'example' })}`;
  }
  const t = sayIn(locale);
  if (what === 'phone') {
    const { client } = await join(engine, origin, demoPerson);
    const { code } = await client.pairDevice();
    return `/pair#${code}`;
  }
  // Theo keeps a trip on this server too. Every visit makes a new link into it.
  const theo = {
    name: t('Theo', '阿哲'),
    email: 'theo@example.com',
    password: demoPerson.password,
  };
  let own = await join(engine, origin, theo).catch(() => undefined);
  if (!own) {
    const alex = await join(engine, origin, demoPerson);
    const { items } = await alex.client.ownedRecords('tupa.trip', { limit: 1 });
    const zoneId = items[0]?.zoneId ?? (await alex.client.createZone('Trip')).id;
    const recordId = items[0]?.id ?? zoneId;
    const { link } = await alex.client.invite(zoneId, { label: 'Trip', app: 'trip', recordId });
    own = await join(engine, origin, theo, { join: link.split('#')[1]! });
  }
  const title = t('Sailing in the archipelago', '在群岛间航行');
  // Theo may have trips from earlier visits, and no two zones of a person have the same name.
  const { id: zoneId } = await own.client.createZone(`Trip ${crypto.randomUUID()}`);
  const { id: recordId } = await own.inZone(zoneId).create('tupa.trip', {
    title,
    scene: 'coast',
    tripV1: { destination: t('Åland, Finland', '芬兰奥兰'), timeZone: 'Europe/Mariehamn' },
  });
  await own.inZone(zoneId).create('tupa.participant', { name: own.me.name, member: own.me.id });
  const { link } = await own.client.invite(zoneId, { label: title, app: 'trip', recordId });
  return new URL(link).pathname + new URL(link).hash;
}
