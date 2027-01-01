import type { DemoRequest } from '@tupa/account/demo';

/*
 * The names of what a visitor uses in the demo, for the counts in services/counts. Only names that the code
 * itself has: the kind of a record, never what is in it. A new app or kind is counted by itself.
 */

const calls: [RegExp, string][] = [
  [/^POST \/v1\/assistant\/questions$/, 'assistant'],
  [/^(PUT|DELETE) \/v1\/assistant\/settings$/, 'assistant-settings'],
  [/^POST \/v1\/assistant\/understanding$/, 'type-a-sentence'],
  [/^POST \/v1\/change-sets\/[^/]+\/apply$/, 'accept-assistant'],
  [/^POST \/v1\/change-sets\/[^/]+\/undo$/, 'undo-assistant'],
  [/^POST \/v1\/zones\/[^/]+\/invites$/, 'invite'],
  [/^POST \/v1\/join$/, 'join'],
  [/^POST \/v1\/me\/connections$/, 'connect-assistant'],
  [/^POST \/v1\/auth\/device\/pair$/, 'add-phone'],
  [/^POST \/v1\/me\/data\/erase$/, 'erase'],
  [/^(PUT|DELETE) \/v1\/me\/photo$/, 'own-face'],
  [/^PUT \/v1\/assets\/|^POST \/v1\/assets\/uploads$/, 'upload'],
];
const kindOf = (type: unknown) =>
  typeof type === 'string' && /^[a-z][\w.-]{0,48}$/i.test(type) ? type : 'unknown';

/** What a request of an app stands for, or nothing for what the apps do by themselves. */
export function featuresOf(method: string, path: string, body?: string): string[] {
  if (method === 'POST' && path === '/v1/sync') {
    const { operations = [] } = JSON.parse(body ?? '{}') as {
      operations?: { type?: string; deleted?: boolean }[];
    };
    return [
      ...new Set(
        operations.map(({ type, deleted }) => (deleted ? 'delete' : `save:${kindOf(type)}`)),
      ),
    ];
  }
  const call = `${method} ${path}`;
  return calls.flatMap(([pattern, name]) => (pattern.test(call) ? [name] : []));
}

/** The same for what the button of the demo asks for. */
export function featuresOfDemo(request: DemoRequest): string[] {
  if (request.do === 'open') {
    const app = request.app.replaceAll('/', '');
    return app ? [`open:${app}`] : [];
  }
  if (request.do === 'visit') return [`visit:${request.what}`];
  if (request.do === 'again') return ['start-over'];
  return [
    ...(request.situation ? [`situation:${request.situation}`] : []),
    ...(request.connected === false ? ['go-offline'] : []),
  ];
}
