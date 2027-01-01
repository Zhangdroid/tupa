/// <reference types="node" />
// Only for tests. It starts the real server code in memory.
import { DatabaseSync } from 'node:sqlite';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { fixture } from '../../../../../server/runtime/test-installation';
import { replicaStore } from './replica';
import type { PersonalRecords } from './types';

interface Options {
  directory: string;
  /** The path of the app. With it, `types` are declared as they are for a person who signs in. */
  app?: string;
  types?: AppDeclarationInput['types'] | undefined;
  personal?: PersonalRecords | undefined;
}

/** A new account on a new server, and a way to open any number of its devices. */
export async function serverDevices({ directory, app, types, personal }: Options) {
  const { platform, client, transport } = await fixture();
  if (app && types) await client.installApp({ version: 2, appId: `app.${app}`, types });
  const me = await client.account();
  const device = (options: Options = { directory, types, personal }) =>
    replicaStore({
      db: sqliteDriver(new DatabaseSync(':memory:')),
      client: new TupaClient(platform.origin, client.credentials, transport),
      account: { origin: platform.origin, accountId: me.id },
      directory: options.directory,
      types: options.types,
      ...(options.personal && {
        personal: { ...options.personal, home: client.credentials.zoneId! },
      }),
      interval: 0,
    });
  return { device, client };
}

/** A device of a new account on a new server. Call `sync` to send its edits. */
export const serverStore = async (options: Options) => (await serverDevices(options)).device();
