import { useAccount } from '@tupa/account/react';
import { TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';

/** What a server is does not change while a page is open. */
let known: boolean | undefined;

/** Whether this is a test server, whose records may be erased at any time. */
export function useSandbox() {
  const { account } = useAccount();
  const [sandbox, setSandbox] = useState(known);
  useEffect(() => {
    if (!account || known !== undefined) return;
    let current = true;
    new TupaClient(account.origin, undefined, (url, init) => fetch(url, init)).setupState().then(
      (state) => {
        known = state.sandbox;
        if (current) setSandbox(known);
      },
      () => {
        // Offline. The examples need no answer today.
      },
    );
    return () => {
      current = false;
    };
  }, [account]);
  return sandbox === true;
}
