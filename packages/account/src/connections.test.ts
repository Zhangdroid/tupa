import type { NamedGrant } from '@tupa/schemas/authorizations';
import { expect, it } from 'vite-plus/test';
import { connectionsOf } from './connections';

const grant = (extra: object = {}) =>
  ({
    kind: 'app',
    id: 'one',
    expiresAt: 1,
    zoneId: 'zone',
    types: [],
    access: [],
    allowMemory: false,
    allowMcp: true,
    ...extra,
  }) as NamedGrant;
const connection = { clientName: 'ChatGPT', redirectHost: 'chatgpt.com' };

it('lists each connected client once, with the most it may do', () => {
  const apps = [
    { appId: 'my-script', grants: [grant()] },
    {
      appId: 'ai-client.com.chatgpt',
      grants: [
        grant({ connection }),
        grant({ connection, apps: [{ app: 'trip', mode: 'write' }] }),
      ],
    },
    {
      appId: 'ai-client.ai.claude',
      grants: [grant({ connection: { clientName: 'Claude', redirectHost: 'claude.ai' } })],
    },
  ];
  expect(connectionsOf({ apps })).toEqual([
    { appId: 'ai-client.com.chatgpt', name: 'ChatGPT', host: 'chatgpt.com', canEdit: true },
    { appId: 'ai-client.ai.claude', name: 'Claude', host: 'claude.ai', canEdit: false },
  ]);
});
