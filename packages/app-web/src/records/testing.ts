/// <reference types="node" />
// Only for tests. It starts the real server code in memory.
import { DatabaseSync } from 'node:sqlite';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { fixture } from '../../../../server/runtime/test-installation';
import { replicaStore } from './replica';

/** A device of a new account on a new server. Call `sync` to send its edits. */
export async function serverStore({
  directory,
  app,
  types,
}: {
  directory: string;
  /** The path of the app. With it, `types` are declared as they are for a person who signs in. */
  app?: string;
  types?: AppDeclarationInput['types'];
}) {
  const { platform, client, transport } = await fixture();
  if (app && types) await client.installApp({ version: 2, appId: `app.${app}`, types });
  return replicaStore({
    db: sqliteDriver(new DatabaseSync(':memory:')),
    client: new TupaClient(platform.origin, client.credentials, transport),
    account: { origin: platform.origin, accountId: (await client.account()).id },
    directory,
    types,
    interval: 0,
  });
}
