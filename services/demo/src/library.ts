import { demoPerson } from '@tupa/account/demo';
import { replicaStore } from '@tupa/app-web/records/replica';
import type { AppInfo } from '@tupa/app-web/session';
import type { ConnectionApprovalInput } from '@tupa/schemas/connections';
import { answersAddress, modelAt } from './answers';
import type { SetClock } from './clock';
import { deviceDatabase, type Engine } from './engine';
import { herbs, type Say } from './examples';
import { siteAddress } from './prepared';
import { askForAccess, join, sayIn, type Someone, verifier } from './people';
import { addThings, type Ago, hashOf } from './things';

/** Every web app fills the demo with its own examples, so a new app is there by itself. */
const apps = import.meta.glob<AppInfo>('../../../apps/*/web/core/app.ts', {
  import: 'app',
  eager: true,
});
/** What `pnpm new-app` starts from. The checks of its screens open it as if it were installed. */
const template = import.meta.glob<AppInfo>('../../../scripts/new-app/template/web/core/app.ts', {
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
  /** Learns which file of the site has which hash. */
  onFile?: (hash: string, name: string) => void;
}

const hour = 3_600_000;
const day = 24 * hour;
const files = new Map<string, Promise<ArrayBuffer>>();
const fileOf = (name: string) => {
  let file = files.get(name);
  if (!file) {
    file = fetch(siteAddress(name)).then((response) => {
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
  const file = async (name: string) => {
    const bytes = await fileOf(name);
    filling.onFile?.(await hashOf(bytes), name);
    return bytes;
  };
  await addThings(alex.client, t, file, ago);
  await devices(engine, origin, ago);

  ago(1, 3);
  await alex.client.installApp(herbs);
  await alex.client.createAppCredential('app.herbs', {
    zoneId: alex.me.zoneId,
    access: herbs.access,
    expiresInDays: 90,
  });
  await cancelledTrip(alex, t, ago);

  // The examples of an app are about today, also where the day has only just begun, so the app is told
  // the real time and not the one at which they seem to be written.
  ago(0, 6);
  const isTemplate = filling.app === '/sample/';
  const store = {
    client: alex.client,
    account: { origin, accountId: alex.me.id },
    interval: 0,
  };
  const all = [...Object.values(apps), ...(isTemplate ? Object.values(template) : [])];
  // What stands beside the records of another app, such as a note about a trip, comes after them.
  all.sort((a, b) => Number(Boolean(a.personal?.beside)) - Number(Boolean(b.personal?.beside)));
  for (const app of all) {
    const { directory, types, personal } = app;
    for (const address of app.sampleFiles ?? []) await file(address);
    if (types) await alex.client.installApp({ version: 2, appId: `app.${app.path}`, types });
    // Mirror browser isolation. Share the server and keep each app's local copy separate.
    const db = await deviceDatabase();
    try {
      const records = replicaStore({
        ...store,
        db,
        directory,
        types,
        ...(personal && { personal: { ...personal, home: alex.me.zoneId } }),
      });
      await records.sync();
      await app.addSamples(records, locale, new Date(now));
      await records.sync();
      const { pending } = records.getSnapshot();
      if (pending) throw Error(`${app.name} left ${pending} examples behind.`);
      await records.close();
    } finally {
      db.close();
    }
  }
  await company(engine, origin, alex, t, ago);
  await assistants(engine, origin, alex, t, ago);
}

/** Ends the sign-ins that only wrote the examples. Those of Alex's other devices have a name. */
export const signOutAll = ({ platform }: Engine) =>
  platform.db.run("DELETE FROM sessions WHERE scope='session' AND label IS NULL");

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

const chatgpt = 'https://chatgpt.com/connector_platform_oauth_redirect';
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
