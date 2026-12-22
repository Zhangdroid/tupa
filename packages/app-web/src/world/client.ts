import { useAccount } from '@tupa/account/react';
import type { TupaClient } from '@tupa/sdk';
import type { WorldCapabilities } from '@tupa/schemas/world';

const known = new WeakMap<TupaClient, Promise<WorldCapabilities>>();
/** What the server can look up. Nothing while signed out, offline or on an older server. */
export function capabilities(client: TupaClient) {
  let found = known.get(client);
  if (!found) {
    found = client.world();
    known.set(client, found);
    // Ask again next time.
    found.catch(() => known.delete(client));
  }
  return found;
}

/** The client of the person who is signed in. Samples have none, and look nothing up. */
export function useClient() {
  const { account, state } = useAccount();
  return state.status === 'signed-in' ? account?.client : undefined;
}
