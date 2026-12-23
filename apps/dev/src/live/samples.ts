import { bytesOf, PICTURE, type World } from './world';

/**
 * One request for an example. `{name}` stands for a value of the made-up library, in the path, the query
 * and the body alike.
 */
export interface Sample {
  path?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
  /** The raw picture is sent instead of JSON. */
  file?: true;
  /** Whose token is used. Without it, the login session of the owner. */
  as?: 'app' | 'script' | 'editor' | 'nobody';
  zone?: string;
}

const byId = (id: string) => ({ path: { id } });

/** Requests that work on the made-up library. The reference shows their answers and can send them. */
export const SAMPLES: Record<string, Sample> = {
  'GET /health': { as: 'nobody' },
  'GET /openapi.json': { as: 'nobody' },
  'POST /v1/records': {
    body: {
      type: 'tupa.note',
      payload: { title: 'Paint for the fence', content: 'Dark green, two cans.', tags: ['home'] },
    },
  },
  'GET /v1/records': { query: { type: 'tupa.note', limit: '2' } },
  'GET /v1/records/{id}': byId('{note}'),
  'PATCH /v1/records/{id}': {
    ...byId('{note}'),
    body: { patch: { content: 'Mei has the spare key.' } },
  },
  'DELETE /v1/records/{id}': byId('{book}'),
  'GET /v1/records/{id}/history': byId('{note}'),
  'POST /v1/records/{id}/restore': { ...byId('{note}'), body: { seq: 1 } },
  'GET /v1/records/{id}/related': byId('{tea}'),
  'GET /v1/search': { query: { q: 'key' } },
  'GET /v1/timeline': { query: { from: '2027-04-01', to: '2027-05-01' } },
  'GET /v1/timeline/history': { query: { limit: '2' } },
  'POST /v1/timeline/history': { body: { zoneIds: ['{personal}', '{kyoto}'], limit: 2 } },
  'GET /v1/schemas': {},
  'GET /v1/schemas/{type}': { path: { type: 'tupa.task' } },
  'POST /v1/import': {
    body: { format: 'markdown', content: '# Packing list\n\nRaincoat, charger, passport' },
  },
  'GET /v1/sync': { query: { cursor: '0', limit: '2' } },
  'POST /v1/sync': {
    body: {
      operations: [
        {
          op: '{op}',
          id: '{new}',
          type: 'tupa.task',
          patch: { title: 'Water the plants', done: false },
        },
      ],
    },
  },
  'GET /v1/sync/watch': { query: { cursor: '0', waitMs: '1000' } },
  'GET /v1/zones': {},
  'POST /v1/zones': { body: { name: 'Garden' } },
  'PUT /v1/zones/{id}': { ...byId('{zone}'), body: { name: 'Choir' } },
  'POST /v1/zones/{id}/invites': {
    ...byId('{kyoto}'),
    body: { role: 'edit', label: 'Kyoto in spring', app: 'trip', recordId: '{trip}' },
  },
  'GET /v1/zones/{id}/invites': byId('{kyoto}'),
  'DELETE /v1/zones/{id}/invites/{invite}': { path: { id: '{kyoto}', invite: '{invite}' } },
  'POST /v1/join/preview': { as: 'nobody', body: { secret: '{secret}' } },
  'GET /v1/zones/{id}/members': byId('{kyoto}'),
  'GET /v1/assets/capabilities': {},
  'PUT /v1/assets/{hash}': { path: { hash: '{hash}' }, file: true },
  'GET /v1/assets/{hash}': { path: { hash: '{hash}' } },
  'GET /v1/assets': {},
  'POST /v1/assets/{hash}/downloads': { path: { hash: '{hash}' } },
  'POST /v1/memory/context': {
    body: { q: 'Where is the spare key?', timeZone: 'Europe/Helsinki' },
  },
  'POST /v1/memory/search': { body: { q: 'Where is the spare key?', limit: 1 } },
  'GET /v1/memory/status': {},
  'POST /v1/memory/process': { body: { limit: 2 } },
  'POST /v1/memory/reindex': {},
  'POST /v1/memory/reindex/jobs': { body: { key: '{key}' } },
  'GET /v1/memory/reindex/jobs': {},
  'GET /v1/memory/index/records': {},
  'GET /v1/entities/{id}/graph': byId('{mei}'),
  'GET /v1/entities/{id}/relations': byId('{mei}'),
  'GET /v1/entities/{id}/timeline': byId('{mei}'),
  'GET /v1/entities/{id}/identity': byId('{mei}'),
  'GET /v1/entities/{id}/cluster': byId('{mei}'),
  'GET /v1/entities/{id}/duplicates': byId('{mei}'),
  'POST /v1/entities/duplicates/preview': { body: { type: 'tupa.person' } },
  'POST /v1/entities/{id}/duplicates': {
    ...byId('{mei}'),
    body: {
      revision: '{revision}',
      otherId: '{meiAgain}',
      otherRevision: '{otherRevision}',
      confirm: true,
    },
  },
  'POST /v1/me/people/graph': {
    body: { zoneId: '{personal}', personId: '{mei}', zoneIds: ['{personal}', '{kyoto}'] },
  },
  'GET /v1/app': { as: 'app' },
  'GET /v1/me/apps': {},
  'PUT /v1/me/apps/{appId}': {
    path: { appId: 'example.garden' },
    body: {
      version: 2,
      appId: 'example.garden',
      types: {
        'example.garden.plant': { title: 'name', start: 'planted', shares: ['name'], suggests: [] },
      },
      access: [{ type: 'tupa.place', mode: 'read' }],
    },
  },
  'POST /v1/me/apps/{appId}/credentials': {
    path: { appId: 'example.reading' },
    body: { zoneId: '{personal}', access: [{ type: 'tupa.book', mode: 'read' }], allowMcp: true },
  },
  'DELETE /v1/me/apps/{appId}/credentials/{id}': {
    path: { appId: 'example.reading', id: '{credential}' },
  },
  'DELETE /v1/me/apps/{appId}': { path: { appId: 'example.reading' } },
  'GET /v1/me/app-manifests': {},
  'GET /v1/change-sets': {},
  'GET /v1/change-sets/{id}': byId('{changeSet}'),
  'POST /v1/change-sets/{id}/apply': byId('{changeSet}'),
  'POST /v1/change-sets/{id}/dismiss': byId('{changeSet}'),
  'GET /v1/me/proposals': {},
  'GET /v1/me/proposals/{id}': byId('{suggestion}'),
  'POST /v1/me/proposals/{id}/approve': {
    ...byId('{suggestion}'),
    body: { expectedOp: '{expectedOp}' },
  },
  'POST /v1/me/proposals/{id}/reject': { ...byId('{suggestion}'), body: {} },
  'DELETE /v1/me/proposal-grants/{id}': byId('{grant}'),
  'POST /v1/ai/proposals': {
    as: 'editor',
    body: { requestId: '{op}', patch: { content: 'The spare key is with Mei.' } },
  },
  'POST /v1/me/proposal-grants': {
    body: {
      appId: 'example.editor',
      zoneId: '{personal}',
      recordId: '{note}',
      fields: ['content'],
      expiresInDays: 3,
    },
  },
  'GET /v1/me/proposal-grants': {},
  'GET /v1/assistant': {},
  'GET /v1/ai/models': {},
  'POST /v1/ai/preview': { body: { question: 'spare key' } },
  'POST /v1/auth/login': {
    as: 'nobody',
    body: { email: 'alex@example.com', password: 'only for this page' },
  },
  'POST /v1/auth/register': {
    as: 'nobody',
    body: { email: 'sam@example.com', password: 'a long sentence', name: 'Sam' },
  },
  'POST /v1/auth/refresh': { as: 'nobody', body: { refreshToken: '{refresh}' } },
  'GET /v1/auth/setup': { as: 'nobody' },
  'POST /v1/auth/device/pair': {},
  'GET /v1/auth/passkeys': {},
  'GET /v1/me': {},
  'PATCH /v1/me': { body: { name: 'Alex Moreau' } },
  'POST /v1/me/tokens': { body: { label: 'My script', scope: 'read', expiresInDays: 30 } },
  'GET /v1/me/tokens': {},
  'DELETE /v1/me/tokens/{id}': byId('{token}'),
  'GET /v1/me/settings': {},
  'PATCH /v1/me/settings': { body: { settings: { temperature: 'celsius' } } },
  'GET /v1/me/devices': {},
  'GET /v1/me/sessions': {},
  'GET /v1/me/audit': {},
  'GET /v1/me/authorizations': {},
  'POST /v1/me/authorizations/impact': { body: { appId: 'example.reading' } },
  'GET /v1/me/access-audit': {},
  'GET /v1/me/app-grants/policies': {},
  'POST /v1/me/app-grants/preview': {
    body: {
      zoneId: '{personal}',
      policy: { kind: 'book.title', recordTypes: ['tupa.book'] },
    },
  },
  'POST /v1/me/app-grants': {
    body: {
      appId: 'example.shelf',
      zoneId: '{personal}',
      policy: { kind: 'book.title', recordTypes: ['tupa.book'] },
      expiresInDays: 7,
      allowMcp: false,
    },
  },
  'GET /v1/me/app-grants': {},
  'GET /v1/me/data': {},
  'POST /v1/me/data/records': { body: { types: ['tupa.note'], limit: 2 } },
  'POST /v1/me/data/bin': { body: {} },
  'POST /v1/me/data/erase': { body: { zoneId: '{personal}', id: '{deleted}' } },
  'GET /v1/me/records': { query: { type: 'tupa.trip' } },
  'GET /v1/storage': {},
  'POST /v1/shares': { body: { zoneId: '{kyoto}', label: 'Mei', role: 'view', days: 30 } },
  'GET /v1/shares': {},
  'GET /v1/me/bindings': {},
  'GET /v1/world': {},
  'GET /v1/me/server': {},
  'GET /v1/me/problems': {},
  'POST /v1/me/problems': {
    body: {
      items: [
        {
          app: 'garden',
          platform: 'web',
          version: '1.0',
          system: 'Chrome 143, Mac',
          kind: 'error',
          name: 'TypeError',
          message: 'is not a function',
          frames: ['apps/garden/src/plant.tsx:20:8'],
          at: 1798000000000,
          count: 1,
        },
      ],
    },
  },
  'GET /v1/me/people': {},
  'POST /mcp': {
    as: 'script',
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_context', arguments: { q: 'Where is the spare key?' } },
    },
  },
};

/** One call of a tool. `as` is the token, because a tool may exist only for an app or a script. */
export interface ToolSample {
  values?: Record<string, unknown>;
  as?: 'app' | 'script';
}

/** A call of each tool on the made-up library. */
export const TOOLS: Record<string, ToolSample> = {
  get_context: { values: { q: 'Where is the spare key?', timeZone: 'Europe/Helsinki' } },
  search_memory: { values: { q: 'tea with Mei', limit: 2 } },
  search: { values: { q: 'passport' } },
  list_memories: { as: 'app', values: { limit: 3 } },
  get_timeline: { values: { from: '2027-04-01', to: '2027-05-01' } },
  list_records: { values: { type: 'tupa.note', limit: 2 } },
  get_record: { values: { id: '{note}' } },
  get_related: { values: { id: '{tea}' } },
  find_people: { values: { q: 'Mei' } },
  find_places: { values: { lat: 34.99, lng: 135.78, km: 5 } },
  list_files: { values: { limit: 2 } },
  get_file: { values: { id: '{file}' } },
  list_trips: {},
  get_trip: { values: { trip: '{trip}' } },
  propose_trip: {
    values: {
      title: 'Weekend in Turku',
      destinations: [
        {
          name: 'Turku',
          country: 'FI',
          timeZone: 'Europe/Helsinki',
          latitude: 60.4518,
          longitude: 22.2666,
        },
      ],
      startDay: '2027-06-05',
      endDay: '2027-06-06',
      timeZone: 'Europe/Helsinki',
      ideas: [{ title: 'Row around the castle', kind: 'activity' }],
    },
  },
  propose_trip_changes: {
    values: {
      trip: '{trip}',
      addPlans: [
        {
          title: 'Kiyomizu-dera',
          kind: 'activity',
          day: '2027-04-03',
          time: '09:00',
          place: 'Kiyomizu-dera',
          address: '1-294 Kiyomizu, Higashiyama Ward, Kyoto, Japan',
          latitude: 34.9949,
          longitude: 135.785,
        },
      ],
    },
  },
  propose_expenses: {
    values: {
      trip: '{trip}',
      expenses: [{ title: 'Dinner', day: '2027-04-02', amount: 12000, currency: 'JPY' }],
    },
  },
  apply_changes: { values: { id: '{changeSet}' } },
  complete_proposal: {
    values: {
      id: '{changeSet}',
      places: [
        {
          ref: 'd1',
          country: 'FI',
          timeZone: 'Europe/Helsinki',
          latitude: 60.4518,
          longitude: 22.2666,
        },
      ],
    },
  },
  undo_changes: { values: { id: '{saved}' } },
  recent_changes: {},
  create_note: {
    values: { title: 'Paint for the fence', content: 'Dark green, two cans.' },
  },
  create_record: {
    values: { type: 'tupa.task', payload: { title: 'Water the plants', done: false } },
  },
  update_record: { values: { id: '{task}', patch: { done: true } } },
  create_relation: {
    values: { from: '{tea}', to: '{temple}', kind: 'tupa.entity.v1.venue' },
  },
  describe_access: { as: 'app' },
  read_shared_fields: { as: 'app', values: { type: 'tupa.person' } },
};
export const callOf = (name: string, { values = {}, as = 'script' }: ToolSample): Sample => ({
  as,
  body: {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: values },
  },
});

export interface Ready {
  method: string;
  path: string;
  body?: string;
  headers: Record<string, string>;
  file?: true;
}

/** Two spaces deep, with a short list of plain values on one line. */
export const print = (value: unknown) =>
  JSON.stringify(value, null, 2).replace(/\[\n[^[\]{}]{1,60}\n\s*\]/g, (list) =>
    list.replace(/\n\s*/g, ' ').replace('[ ', '[').replace(/ \]$/, ']'),
  );

/** Puts the values of the library into a sample. */
export const fill = (op: string, sample: Sample, values: Record<string, string>): Ready => {
  const put = (text: string) =>
    text.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
  const [method = '', route = ''] = op.split(' ');
  const path = route.replace(/\{(\w+)\}/g, (_, name: string) =>
    encodeURIComponent(put(sample.path?.[name] ?? '')),
  );
  const query = new URLSearchParams(
    Object.entries(sample.query ?? {}).map(([name, value]) => [name, put(value)]),
  ).toString();
  const headers: Record<string, string> = {};
  if (sample.zone) headers['X-Zone-Id'] = put(sample.zone);
  if (sample.body !== undefined) headers['Content-Type'] = 'application/json';
  if (sample.file) headers['Content-Type'] = 'application/octet-stream';
  if (op === 'POST /mcp') headers.Accept = 'application/json, text/event-stream';
  return {
    method,
    path: path + (query && `?${query}`),
    headers,
    ...(sample.body !== undefined && { body: put(print(sample.body)) }),
    ...(sample.file && { file: true as const }),
  };
};

export const tokenOf = (world: World, as: Sample['as']) =>
  as === 'nobody' ? undefined : world.tokens[as ?? 'owner'];

/** Sends a request to the server of a world. */
export const send = async (
  world: World,
  { method, path, headers, body, file }: Ready,
  as: Sample['as'],
) => {
  const token = tokenOf(world, as);
  const response = await world.server(path, {
    method,
    headers: { ...headers, ...(token && { Authorization: `Bearer ${token}` }) },
    ...(file ? { body: bytesOf(PICTURE) } : body && { body }),
  });
  const type = response.headers.get('Content-Type') ?? '';
  const text = /json|text/.test(type)
    ? await response.text()
    : `${(await response.arrayBuffer()).byteLength} bytes of ${type}`;
  return { status: response.status, body: pretty(text, type) };
};
export type Answer = Awaited<ReturnType<typeof send>>;

/** JSON as people read it. An answer of an assistant’s tool is JSON inside an event, so it is unpacked. */
const pretty = (text: string, type: string) => {
  const json = type.includes('event-stream') ? /^data: (.+)$/m.exec(text)?.[1] : text;
  if (!json || !/^[[{]/.test(json)) return text;
  return print(JSON.parse(json));
};

/** One record of each type that people keep, to be read and saved on the page of the type. */
export const RECORDS: Record<string, Record<string, unknown>> = {
  'tupa.file': { title: 'Rental contract', assetId: '{hash}', mime: 'application/pdf' },
  'tupa.folder': { title: 'House' },
  'tupa.document': { title: 'Warranty of the washing machine', assetId: '{hash}' },
  'tupa.photo': { assetId: '{hash}', mime: 'image/png', takenAt: '2027-04-12T07:40:00Z' },
  'tupa.video': { assetId: '{hash}', mime: 'video/mp4', duration: 14 },
  'tupa.audio': { assetId: '{hash}', mime: 'audio/mpeg', duration: 32 },
  'tupa.note': { title: 'Paint for the fence', content: 'Dark green, two cans.' },
  'tupa.book': { title: 'The Summer Book' },
  'tupa.bookmark': { title: 'How to prune a fig tree', url: 'https://example.com/figs' },
  'tupa.event': {
    title: 'Choir practice',
    start: '2027-04-12T17:00:00Z',
    end: '2027-04-12T18:30:00Z',
  },
  'tupa.task': { title: 'Water the plants', done: false },
  'tupa.reminder': { title: 'Renew the passport', due: '2027-05-03T08:00:00Z' },
  'tupa.person': { name: 'Mei Tanaka' },
  'tupa.organization': { name: 'Harbor Library' },
  'tupa.contact': { name: 'Theo Brandt', email: 'theo@example.com' },
  'tupa.place': { name: 'Kiyomizu-dera' },
  'tupa.email': { subject: 'Your table on Friday', from: 'hello@example.com' },
  'tupa.conversation': { title: 'Weekend at the cabin' },
  'tupa.message': { content: 'The key is under the blue pot.' },
  'tupa.trip': { title: 'Kyoto in spring' },
  'tupa.booking': { title: 'Night train to Kyoto' },
  'tupa.expense': { amount: 18.5, currency: 'EUR' },
  'tupa.workout': { duration: 25, exercises: [] },
  'tupa.exercise': { name: 'Push-ups' },
  'tupa.tag': { name: 'garden' },
  'tupa.collection': { title: 'Books to read' },
  'tupa.participant': { name: 'Mia', emoji: '🦊' },
};
