import { problemsSent } from '@tupa/account/problems';
import { SettingLine, useAccount } from '@tupa/account/react';
import { Icon } from '@tupa/controls';
import type { Problem } from '@tupa/schemas/problems';
import type { ServerStatus } from '@tupa/schemas/server-status';
import { Link } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { useWords } from '../../core/data/words';
import { useInventory } from '../../core/glance';
import { useMessages } from '../../core/messages';
import { roomOf } from '../../core/server/room';

/** Kept for the next visit to this page, so it is there from the first frame. */
let last: { user: string; status: ServerStatus; problems: Problem[] } | undefined;

/** Only the administrator learns this. Everyone else gets nothing. */
export function useServerStatus() {
  const { account, state } = useAccount();
  const user = state.status === 'signed-in' && state.user.admin ? state.user.id : undefined;
  const [status, setStatus] = useState(last?.user === user ? last?.status : undefined);
  const [problems, setProblems] = useState(last?.user === user ? (last?.problems ?? []) : []);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    if (!account || !user) return;
    try {
      const [value, { items }] = await Promise.all([
        account.client.serverStatus(),
        // The rest of the page is worth having without it.
        account.client.problems().catch(() => ({ items: [] })),
      ]);
      last = { user, status: value, problems: items };
      setStatus(value);
      setProblems(items);
      setFailed(false);
    } catch (error) {
      // Without a connection there is nothing true to say.
      setStatus(undefined);
      setFailed(true);
      throw error;
    }
  }, [account, user]);
  useEffect(() => {
    const look = () => void refresh().catch(() => {});
    look();
    addEventListener(problemsSent, look);
    return () => removeEventListener(problemsSent, look);
  }, [refresh]);
  const forget = async (id: string) => {
    await account!.client.forgetProblem(id);
    const left = problems.filter((one) => one.id !== id);
    if (last) last.problems = left;
    setProblems(left);
  };
  return {
    isAdmin: Boolean(user),
    status: user ? status : undefined,
    problems: user ? problems : [],
    failed,
    refresh,
    forget,
  };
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

/** How much room is left, for everyone. The administrator goes on from here to the page of the server. */
export function RoomLine({ user }: { user: string }) {
  const text = useMessages().server;
  const words = useWords([]);
  const { isAdmin, status } = useServerStatus();
  const inventory = useInventory(user);
  // Its place is kept until it is known.
  const soon = <div className="ta-row" />;
  if (!isAdmin) {
    if (!inventory) return soon;
    const used = inventory.zones.reduce((sum, { bytes }) => sum + bytes, 0);
    const label = text.used(words.bytes(used), words.bytes(inventory.quota));
    return <SettingLine icon="arch" lit label={label} />;
  }
  if (!status) return soon;
  const issue = status.issues[0];
  return (
    <Link to="/server" className="ta-row th-room" data-lit={issue ? undefined : ''}>
      <Icon name="arch" />
      <span>{issue ? text.issues[issue].title : text.well(words.bytes(roomOf(status)))}</span>
      <Icon name="right" />
    </Link>
  );
}

/** One quiet line at the end of the page while all is well, or when no more than an error is new. Its place is kept until it is known. */
export function ServerLine({
  status,
  problems,
}: {
  status: ServerStatus | undefined;
  problems: readonly Problem[];
}) {
  const text = useMessages().server;
  const words = useWords([]);
  return (
    <div className="th-server">
      {status && !status.issues.length && (
        <Link to="/server">
          <Icon name="server" />
          <span className="th-server-words">
            {problems.length ? text.problems.line : text.well(words.bytes(roomOf(status)))}
          </span>
          <Icon name="right" />
        </Link>
      )}
    </div>
  );
}
