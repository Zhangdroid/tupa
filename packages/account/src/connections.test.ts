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
    {
      appId: 'ai-client.com.chatgpt',
      name: 'ChatGPT',
      host: 'chatgpt.com',
      edits: ['trip'],
      until: 1,
    },
    { appId: 'ai-client.ai.claude', name: 'Claude', host: 'claude.ai', edits: [], until: 1 },
  ]);
});

it('names every program of a device, because they end together', () => {
  const local = (clientName: string) =>
    grant({ connection: { clientName, redirectHost: 'localhost:1234' } });
  const grants = [local('Codex'), local('Claude Code'), local('Codex')];
  expect(connectionsOf({ apps: [{ appId: 'ai-client.local', grants }] })).toMatchObject([
    { name: 'Codex, Claude Code' },
  ]);
});
