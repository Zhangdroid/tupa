import { Card } from '@tupa/controls';
import type { ReactNode } from 'react';
import { useAccount, useAccountContext, useLastSignedIn } from './context';
import { accountMessages } from './messages';
import { Row } from './row';

/**
 * Where the data of the person is, in words that need no knowledge of servers, and then its
 * address. An app that syncs says how that stands below.
 */
export const ServerSection = ({
  lit,
  children,
}: {
  /** The house is lit while everything has arrived there. Without it, while the server answers. */
  lit?: boolean;
  children?: ReactNode;
}) => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const unreachable = shown?.offline && !shown.asking;
  if (!account || !shown) return null;
  return (
    <Card as="section" className="ta-server-card" aria-label={text.keptHere}>
      <Row
        icon="server"
        lit={lit ?? !unreachable}
        label={text.keptHere}
        detail={
          <>
            {!children && unreachable ? text.offline : text.keptHereHint}
            <b>{new URL(account.origin).host}</b>
          </>
        }
      />
      {children}
    </Card>
  );
};
