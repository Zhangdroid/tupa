import { useAccount } from '@tupa/account/react';
import type { SetupState } from '@tupa/schemas/setup';
import { TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';

/** What the server says before anyone signs in: undefined while asking, null without an answer. */
export const useServer = () => {
  const { account } = useAccount();
  const [state, setState] = useState<SetupState | null>();
  useEffect(() => {
    if (!account) return;
    let current = true;
    // Its own client: a sign-in that ends now would cancel a request of the account's client.
    const client = new TupaClient(account.origin, undefined, (url, init) => fetch(url, init));
    client.setupState().then(
      (value) => current && setState(value),
      () => current && setState(null),
    );
    return () => {
      current = false;
    };
  }, [account]);
  return state;
};
