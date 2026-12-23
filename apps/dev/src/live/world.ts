import { startServer } from './server';

/** The made-up library that every example works on. Its IDs never change, so examples can name them. */
const id = (n: number) => `01985c00-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const ID = {
  note: id(1),
  book: id(2),
  mei: id(3),
  meiAgain: id(4),
  temple: id(5),
  tea: id(6),
  link: id(7),
  photo: id(8),
  task: id(9),
  deleted: id(10),
  trip: id(11),
  file: id(12),
  alex: id(13),
  meiInTrip: id(14),
  new: id(20),
  op: id(21),
  key: id(22),
  zone: id(23),
  missing: id(99),
};

/** The smallest picture there is, one warm point. */
export const PICTURE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8v2ZbPQAHAgJ/8c4CeQAAAABJRU5ErkJggg==';
export const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const hashOf = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

const READING = {
  version: 2,
  appId: 'example.reading',
  access: [
    { type: 'tupa.book', mode: 'read' },
    { type: 'tupa.person', fields: ['name'] },
  ],
  types: {
    'example.reading.session': {
      title: 'book',
      start: 'startedAt',
      shares: ['book', 'pages'],
      suggests: ['pages'],
    },
  },
};

export const openWorld = async () => {
  const server = await startServer();
  /** For the preparation below. Every step has to work, or the examples would be about nothing. */
  const post = async <T>(path: string, body: unknown, token?: string, method = 'POST') => {
    const response = await server(path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  };
  const session = await post<{ accessToken: string; refreshToken: string; zoneId: string }>(
    '/v1/auth/register',
    { email: 'alex@example.com', password: 'only for this page', name: 'Alex' },
  );
  const owner = session.accessToken;
  const personal = session.zoneId;
  const picture = bytesOf(PICTURE);
  const hash = await hashOf(picture);
  const uploaded = await server(`/v1/assets/${hash}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${owner}`, 'Content-Type': 'application/octet-stream' },
    body: picture,
  });
  if (!uploaded.ok) throw Error(`The picture was refused: ${uploaded.status}`);

  const add = (name: keyof typeof ID, type: string, payload: object) =>
    post('/v1/records', { id: ID[name], type, payload }, owner);
  await add('note', 'tupa.note', {
    title: 'Keys at home',
    content: 'The spare key is behind the blue pot.',
    tags: ['home'],
  });
  await post(
    `/v1/records/${ID.note}`,
    { patch: { content: 'The spare key is in the top drawer.' } },
    owner,
    'PATCH',
  );
  await add('book', 'tupa.book', { title: 'The Summer Book', author: 'Tove Jansson' });
  await add('mei', 'tupa.person', { name: 'Mei Tanaka' });
  await add('meiAgain', 'tupa.person', { name: 'Mei Tanaka' });
  await add('temple', 'tupa.place', {
    name: 'Kiyomizu-dera',
    location: { lat: 34.9949, lng: 135.785 },
  });
  await add('tea', 'tupa.event', {
    title: 'Tea with Mei',
    start: '2027-04-03T05:00:00Z',
    end: '2027-04-03T06:30:00Z',
  });
  await add('link', 'tupa.relation', {
    from: ID.tea,
    to: ID.mei,
    kind: 'tupa.entity.v1.attendee',
    origin: 'manual',
  });
  await add('photo', 'tupa.photo', {
    title: 'Cherry blossoms',
    assetId: hash,
    takenAt: '2027-04-02T01:20:00Z',
  });
  await add('file', 'tupa.file', { title: 'Rental contract', assetId: hash, mime: 'image/png' });
  await add('task', 'tupa.task', { title: 'Renew the passport', done: false });
  await add('deleted', 'tupa.note', { title: 'Old shopping list', content: 'Milk, bread' });
  await server(`/v1/records/${ID.deleted}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${owner}` },
  });
  const trip = await post<{ id: string }>('/v1/zones', { name: 'Kyoto in spring' }, owner);
  const inTrip = (body: object) =>
    server('/v1/records', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${owner}`,
        'Content-Type': 'application/json',
        'X-Zone-Id': trip.id,
      },
      body: JSON.stringify(body),
    });
  await inTrip({
    id: ID.trip,
    type: 'tupa.trip',
    payload: {
      title: 'Kyoto in spring',
      tripV1: {
        destinations: [
          {
            name: 'Kyoto',
            country: 'JP',
            timeZone: 'Asia/Tokyo',
            latitude: 35.0116,
            longitude: 135.7681,
          },
        ],
        startDay: '2027-04-01',
        endDay: '2027-04-05',
        timeZone: 'Asia/Tokyo',
        currency: 'JPY',
      },
    },
  });
  await inTrip({ id: ID.alex, type: 'tupa.participant', payload: { name: 'Alex' } });
  await inTrip({ id: ID.meiInTrip, type: 'tupa.participant', payload: { name: 'Mei' } });
  const invite = await post<{ id: string; link: string }>(
    `/v1/zones/${trip.id}/invites`,
    { role: 'edit', label: 'Kyoto in spring', app: 'trip', recordId: ID.trip },
    owner,
  );
  await post(`/v1/me/apps/${READING.appId}`, READING, owner, 'PUT');
  const app = await post<{ token: string; id: string }>(
    `/v1/me/apps/${READING.appId}/credentials`,
    { zoneId: personal, access: READING.access, allowMcp: true, allowMemory: true },
    owner,
  );
  const token = await post<{ token: string; id: string }>(
    '/v1/me/tokens',
    { label: 'My script', scope: 'write' },
    owner,
  );
  /** What an assistant asks for. It gets a change set, which nobody has agreed to yet. */
  const propose = async (name: string, values: object) => {
    const response = await server('/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: values },
      }),
    });
    const found = /"changeSet\\*":\{\\*"id\\*":\\*"([\w-]+)/.exec(await response.text());
    if (!found) throw Error(`The proposal was refused: ${response.status}`);
    return found[1]!;
  };
  // One change is saved already. After it, an assistant has proposed a trip, and another one a better
  // note. Both wait for a decision.
  const saved = await propose('propose_trip_changes', {
    trip: ID.trip,
    addPlans: [{ title: 'Tea ceremony', kind: 'activity', day: '2027-04-02', time: '15:00' }],
  });
  await post(`/v1/change-sets/${saved}/apply`, {}, owner);
  const changeSet = await propose('propose_trip', {
    title: 'Weekend in Turku',
    destinations: [{ name: 'Turku' }],
    startDay: '2027-06-05',
    endDay: '2027-06-06',
    timeZone: 'Europe/Helsinki',
    plans: [{ title: 'Castle', kind: 'activity', day: '2027-06-05', time: '11:00' }],
  });
  const grant = await post<{ id: string; token: string }>(
    '/v1/me/proposal-grants',
    { appId: 'example.editor', zoneId: personal, recordId: ID.note, fields: ['content'] },
    owner,
  );
  const suggestion = await post<{ id: string }>(
    '/v1/ai/proposals',
    { requestId: ID.key, patch: { content: 'The spare key is in the top drawer, on the left.' } },
    grant.token,
  );
  const get = async <T>(path: string) =>
    (await (await server(path, { headers: { Authorization: `Bearer ${owner}` } })).json()) as T;
  const { expectedOp } = await get<{ expectedOp: string }>(`/v1/me/proposals/${suggestion.id}`);
  const twins = await get<{ items: { revision: string; otherRevision: string }[] }>(
    `/v1/entities/${ID.mei}/duplicates`,
  );
  // Fills the index, as the timer of a real server does.
  for (let i = 0; i < 12; i++) await post('/v1/memory/process', { limit: 2 }, owner);
  const me = await get<{ id: string }>('/v1/me');
  return {
    server,
    tokens: { owner, app: app.token, script: token.token, editor: grant.token },
    values: {
      ...ID,
      user: me.id,
      personal,
      kyoto: trip.id,
      hash,
      refresh: session.refreshToken,
      invite: invite.id,
      secret: invite.link.split('#')[1]!,
      credential: app.id,
      token: token.id,
      changeSet,
      saved,
      grant: grant.id,
      suggestion: suggestion.id,
      expectedOp,
      revision: twins.items[0]!.revision,
      otherRevision: twins.items[0]!.otherRevision,
    },
  };
};
export type World = Awaited<ReturnType<typeof openWorld>>;
