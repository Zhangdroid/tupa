import { useAccount } from '@tupa/account/react';
import { Icon } from '@tupa/controls';
import type { ServerStatus } from '@tupa/schemas/server-status';
import { Link } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { useWords } from '../data/words';
import { useMessages } from '../messages';
import { roomOf } from './room';

/** Kept for the next visit to this page, so it is there from the first frame. */
let last: { user: string; status: ServerStatus } | undefined;

/** Only the administrator learns this. Everyone else, and the demo, gets nothing. */
export function useServerStatus() {
  const { account, state } = useAccount();
  const user = state.status === 'signed-in' && state.user.admin ? state.user.id : undefined;
  const [status, setStatus] = useState(last?.user === user ? last?.status : undefined);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    if (!account || !user) return;
    try {
      const value = await account.client.serverStatus();
      last = { user, status: value };
      setStatus(value);
      setFailed(false);
    } catch (error) {
      // Without a connection there is nothing true to say.
      setStatus(undefined);
      setFailed(true);
      throw error;
    }
  }, [account, user]);
  useEffect(() => {
    refresh().catch(() => {});
  }, [refresh]);
  return { isAdmin: Boolean(user), status: user ? status : undefined, failed, refresh };
}

/** Above the greeting, and only when something needs the administrator. */
export function ServerNotice({ status }: { status: ServerStatus | undefined }) {
  const text = useMessages().server;
  const issue = status?.issues[0];
  if (!issue) return null;
  return (
    <Link to="/server" className="th-notice">
      <Icon name="server" />
      <span className="th-server-words">{text.issues[issue].title}</span>
      <Icon name="right" />
    </Link>
  );
}

/** One quiet line at the end of the page while all is well. Its place is kept until it is known. */
export function ServerLine({ status }: { status: ServerStatus | undefined }) {
  const text = useMessages().server;
  const words = useWords([]);
  return (
    <div className="th-server">
      {status && !status.issues.length && (
        <Link to="/server">
          <Icon name="server" />
          <span className="th-server-words">{text.well(words.bytes(roomOf(status)))}</span>
          <Icon name="right" />
        </Link>
      )}
    </div>
  );
}
