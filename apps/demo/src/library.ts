import { demoPerson, type DemoVisit } from '@tupa/account/demo';
import { replicaStore } from '@tupa/app-web/records/replica';
import type { AppInfo } from '@tupa/app-web/session';
import type { Payload } from '@tupa/schemas';
import type { ConnectionApprovalInput } from '@tupa/schemas/connections';
import { TupaClient } from '@tupa/sdk';
import { answersAddress, modelAt } from './answers';
import type { SetClock } from './clock';
import { deviceDatabase, type Engine } from './engine';
import { examples, herbs, links, type Say } from './examples';

/** Every web app fills the demo with its own examples, so a new app is there by itself. */
const apps = import.meta.glob<AppInfo>('../../*/src/core/app.ts', {
  import: 'app',
  eager: true,
});
/** What `pnpm new-app` starts from. The checks of its screens open it as if it were installed. */
const template = import.meta.glob<AppInfo>('../../../scripts/new-app/template/src/core/app.ts', {
  import: 'app',
  eager: true,
});

export interface Filling {
  engine: Engine;
  origin: string;
  locale: string;
  set: SetClock;
  isEmpty: boolean;
  /** The path of the app that a visitor opened. */
  app: string;
}

const hour = 3_600_000;
const day = 24 * hour;
const sayIn =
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
async function join(engine: Engine, origin: string, person: Person, proof?: object) {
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
interface Person {
  name: string;
  email: string;
  password: string;
}
type Someone = Awaited<ReturnType<typeof join>>;

const hashOf = async (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
const files = new Map<string, Promise<ArrayBuffer>>();
const fileOf = (name: string) => {
  let file = files.get(name);
  if (!file) {
    file = fetch(`/demo/${name}`).then((response) => {
      if (!response.ok) throw Error(`${name} is missing.`);
      return response.arrayBuffer();
    });
    files.set(name, file);
  }
  return file;
};

/** Writes the whole library through the interface that every app uses. */
export async function fill(filling: Filling) {
  const { engine, origin, locale, set, isEmpty } = filling;
  const now = Date.now();
  const t = sayIn(locale);
  const ago = (days: number, hours = 0) => set(new Date(now - days * day - hours * hour));
  ago(703);
  const [bootstrap] = [engine.platform.bootstrap];
  const alex = await join(engine, origin, demoPerson, bootstrap ? { bootstrap } : {});
  if (isEmpty) return;
  await things(alex, t, ago);
  await devices(engine, origin, ago);

  ago(1, 3);
  await alex.client.installApp(herbs);
  await alex.client.createAppCredential('app.herbs', {
    zoneId: alex.me.zoneId,
    access: herbs.access,
    expiresInDays: 90,
  });
  await cancelledTrip(alex, t, ago);

  // The examples of an app are about today, so they are written today.
  ago(0, 6);
  const isTemplate = filling.app === '/sample/';
  const store = {
    db: await deviceDatabase(),
    client: alex.client,
    account: { origin, accountId: alex.me.id },
    interval: 0,
  };
  for (const app of [...Object.values(apps), ...(isTemplate ? Object.values(template) : [])]) {
    const { directory, types } = app;
    if (types) await alex.client.installApp({ version: 2, appId: `app.${app.path}`, types });
    const records = replicaStore({ ...store, directory, types });
    await records.sync();
    await app.addSamples(records, locale);
    await records.sync();
    const { pending } = records.getSnapshot();
    if (pending) throw Error(`${app.name} left ${pending} examples behind.`);
    await records.close();
  }
  await company(engine, origin, alex, t, ago);
  await assistants(engine, origin, alex, t, ago);
}

/** Ends the sign-ins that only wrote the examples. Those of Alex's other devices have a name. */
export const signOutAll = ({ platform }: Engine) =>
  platform.db.run("DELETE FROM sessions WHERE scope='session' AND label IS NULL");

type Ago = (days: number, hours?: number) => void;

async function things({ client, me }: Someone, t: Say, ago: Ago) {
  const ids = new Map<string, string>();
  const later: { ago: number; run: () => Promise<unknown> }[] = [];
  const list = examples(t).toSorted((a, b) => b.ago - a.ago);
  for (const { ago: days, type, payload, file, key, about, folder, then, binned } of list) {
    later.push({
      ago: days,
      run: async () => {
        let whole: Record<string, unknown> = { ...payload };
        if (folder) whole.folderId = ids.get(folder);
        if (about)
          whole = {
            [type]: {
              ...whole,
              participantId: ids.get('me'),
              [type === 'visit' ? 'placeId' : 'bookId']: ids.get(about),
            },
          };
        if (file) {
          const bytes = await fileOf(file);
          whole.assetId = await hashOf(bytes);
          await client.upload(whole.assetId as string, bytes);
        }
        const full = type.includes('.') ? type : `tupa.${type}`;
        const { id } = await client.create(full, whole as Payload).catch((error: unknown) => {
          throw Error(`The server refused the example ${JSON.stringify(whole)}.`, { cause: error });
        });
        if (key) ids.set(key, id);
        for (const { ago: at, patch } of then ?? [])
          later.push({ ago: at, run: () => client.update(id, patch as Payload) });
        if (binned) later.push({ ago: days / 2, run: () => client.delete(id) });
      },
    });
  }
  // Every step may add a later one.
  for (;;) {
    const next = later.toSorted((a, b) => b.ago - a.ago)[0];
    if (!next) break;
    later.splice(later.indexOf(next), 1);
    ago(next.ago);
    await next.run();
  }
  ago(3);
  for (const [from, to, kind] of links)
    await client.create('tupa.relation', {
      from: ids.get(from)!,
      to: ids.get(to)!,
      kind: `tupa.entity.v1.${kind}`,
      origin: 'manual',
    });
  me;
}

/** The other places where Alex is signed in. */
async function devices(engine: Engine, origin: string, ago: Ago) {
  for (const [days, label] of [
    [31, 'iPhone'],
    [12, 'Safari, iPad'],
    [2, 'Chrome, Windows'],
  ] as const) {
    ago(days);
    const { client } = await join(engine, origin, demoPerson);
    await client.rememberDevice({ label });
  }
}

/** A trip that was given up lies in the bin as one thing. */
async function cancelledTrip({ client, inZone }: Someone, t: Say, ago: Ago) {
  ago(64);
  const { id: zoneId } = await client.createZone('Trip');
  const zone = inZone(zoneId);
  const { id } = await zone.create('tupa.trip', {
    title: t('Weekend in Ghent', '根特的周末'),
    scene: 'bridge',
    tripV1: { destination: t('Ghent, Belgium', '比利时根特'), timeZone: 'Europe/Brussels' },
  });
  const { id: idea } = await zone.create('tupa.place', { name: t('Canal at night', '夜里的运河') });
  ago(50);
  await zone.delete(idea);
  await zone.delete(id);
}

/** Two trips with someone else: one that Alex shares, and one that Mia shares with Alex. */
async function company(engine: Engine, origin: string, alex: Someone, t: Say, ago: Ago) {
  ago(0, 5);
  const { items } = await alex.client.ownedRecords('tupa.trip', { limit: 100 });
  const dated = items
    .filter(({ payload }) => (payload.tripV1 as { startDay?: string } | undefined)?.startDay)
    .toSorted((a, b) =>
      (a.payload.tripV1 as { startDay: string }).startDay <
      (b.payload.tripV1 as { startDay: string }).startDay
        ? -1
        : 1,
    );
  const today = new Date().toISOString().slice(0, 10);
  const [now, next] = dated.filter(
    ({ payload }) => (payload.tripV1 as { endDay: string }).endDay >= today,
  );
  if (!now || !next) return;
  const invite = async (from: Someone, zoneId: string, recordId: string, label: string) => {
    const { link } = await from.client.invite(zoneId, {
      role: 'edit',
      label,
      app: 'trip',
      recordId,
    });
    return link.split('#')[1]!;
  };
  const secret = await invite(alex, now.zoneId, now.id, now.payload.title as string);
  const mia = await join(
    engine,
    origin,
    { name: t('Mia', '小满'), email: 'mia@example.com', password: demoPerson.password },
    { join: secret },
  );
  await mia.client.join(secret);
  const zone = alex.inZone(now.zoneId);
  const people = await zone.zoneRecords(now.zoneId, { type: 'tupa.participant' });
  const own = people.items.find(({ payload }) => payload.name === mia.me.name);
  if (own) await zone.update(own.id, { member: mia.me.id });

  // Someone without an account, who only looks, and a link that still waits for an answer.
  await alex.client.invite(next.zoneId, {
    role: 'view',
    label: next.payload.title as string,
    app: 'trip',
    recordId: next.id,
  });
  await alex.client.share(next.zoneId, t('Grandma', '外婆'), 'view');

  ago(0, 4);
  const start = new Date(Date.now() + 96 * day).toISOString().slice(0, 10);
  const later = (days: number) =>
    new Date(Date.parse(start) + days * day).toISOString().slice(0, 10);
  const { id: zoneId } = await mia.client.createZone('Trip');
  const hers = mia.inZone(zoneId);
  const title = t('Copenhagen for Mia’s birthday', '去哥本哈根给小满过生日');
  const zoneOf = { timeZone: 'Europe/Copenhagen' };
  const cover = await fileOf('lagoon.webp');
  const assetId = await hashOf(cover);
  await hers.upload(assetId, cover);
  const { id: trip } = await hers.create('tupa.trip', {
    title,
    scene: 'bridge',
    assetId,
    cover: { width: 1600, height: 1067, color: '#8fa3ad' },
    tripV1: {
      destination: t('Copenhagen, Denmark', '丹麦哥本哈根'),
      destinations: [
        {
          name: t('Copenhagen', '哥本哈根'),
          detail: t('Denmark', '丹麦'),
          country: 'DK',
          latitude: 55.68,
          longitude: 12.57,
          currency: 'DKK',
          ...zoneOf,
        },
      ],
      startDay: start,
      endDay: later(3),
      currency: 'DKK',
      ...zoneOf,
    },
  });
  await hers.create('tupa.participant', { name: mia.me.name, member: mia.me.id });
  await hers.create('tupa.participant', { name: alex.me.name, member: alex.me.id });
  const plan = (days: number, at: string, kind: string, words: string, more: object = {}) =>
    hers.create('tupa.event', {
      title: words,
      start: `${later(days)}T${at}:00Z`,
      itineraryV1: { kind, ...zoneOf, ...more },
    });
  await plan(0, '14:00', 'activity', t('Canal by boat', '坐船游运河'), {
    ...{ latitude: 55.6796, longitude: 12.5912 },
  });
  await plan(1, '17:30', 'meal', t('Birthday dinner', '生日晚餐'), {
    notes: t('A table for six. It is a surprise for nobody.', '六个人的桌子，谁都瞒不住。'),
  });
  await hers.create('tupa.place', {
    name: t('Swim in the harbour', '在港口游泳'),
    kind: 'activity',
  });
  await alex.client.join(await invite(mia, zoneId, trip, title));
}

const verifier = 'example-verifier-example-verifier-example-verifier';
/** Asks for access as an assistant does. The page `/connect` answers it. */
async function askForAccess(engine: Engine, client_name: string, redirect: string) {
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
const chatgpt = 'https://chatgpt.com/connector_platform_oauth_redirect';
const claude = 'https://claude.ai/api/mcp/auth_callback';

/** Connected assistants, what they proposed, and a conversation with the one inside Tupa. */
async function assistants(engine: Engine, origin: string, alex: Someone, t: Say, ago: Ago) {
  const { client, me } = alex;
  ago(0, 3);
  const connect = async (
    name: string,
    redirect: string,
    asks: Partial<ConnectionApprovalInput>,
  ) => {
    const request = await askForAccess(engine, name, redirect);
    const { redirectUrl } = await client.approveConnection({
      request,
      zoneId: me.zoneId,
      access: [],
      apps: [{ app: 'trip', mode: 'write' }],
      allowMemory: false,
      ...asks,
    });
    const answer = await engine.request('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: new URL(redirectUrl).searchParams.get('code')!,
        redirect_uri: redirect,
        client_id: request.client_id,
        code_verifier: verifier,
      }).toString(),
    });
    return (await answer.json()) as { access_token: string };
  };
  const { access_token } = await connect('ChatGPT', chatgpt, {
    access: ['tupa.note', 'tupa.book'].map((type) => ({ type, mode: 'read' as const })),
  });
  await connect('Claude Code', 'http://localhost:4321/callback', {
    apps: [{ app: 'trip', mode: 'read' }],
    expiresInDays: null,
  });
  ago(0, 2);
  const day1 = new Date(Date.now() + 33 * day).toISOString().slice(0, 10);
  const proposed = await engine.request('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${access_token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'propose_trip',
        arguments: {
          title: t('Weekend in Turku', '图尔库的周末'),
          destinations: [
            {
              name: t('Turku', '图尔库'),
              detail: t('Finland', '芬兰'),
              country: 'FI',
              timeZone: 'Europe/Helsinki',
              latitude: 60.45,
              longitude: 22.27,
            },
          ],
          startDay: day1,
          endDay: day1,
          timeZone: 'Europe/Helsinki',
          plans: [
            { title: t('Turku Castle', '图尔库城堡'), kind: 'activity', day: day1, time: '11:00' },
          ],
        },
      },
    }),
  });
  if (!proposed.ok) throw Error(`The proposal was refused: ${proposed.status}`);

  await engine.request('/v1/assistant/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${alex.token}` },
    body: JSON.stringify({ provider: 'own', endpoint: answersAddress }),
  });
  ago(0, 1);
  engine.change({ ...engine.platform, assistantFetch: modelAt(0) });
  const asked = await engine.request('/v1/assistant/questions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${alex.token}` },
    body: JSON.stringify({
      text: t('Where is the spare key of my bike?', '我自行车的备用钥匙在哪里？'),
      context: {},
    }),
  });
  await asked.text();
}

/** What someone else would send, and the page that it opens. */
export async function visit(
  what: DemoVisit,
  { engine, origin, locale }: Pick<Filling, 'engine' | 'origin' | 'locale'>,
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
  const { id: zoneId } = await own.client.createZone('Trip');
  const { id: recordId } = await own.inZone(zoneId).create('tupa.trip', {
    title,
    scene: 'coast',
    tripV1: { destination: t('Åland, Finland', '芬兰奥兰'), timeZone: 'Europe/Mariehamn' },
  });
  await own.inZone(zoneId).create('tupa.participant', { name: own.me.name, member: own.me.id });
  const { link } = await own.client.invite(zoneId, { label: title, app: 'trip', recordId });
  return new URL(link).pathname + new URL(link).hash;
}
