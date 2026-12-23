import { HoldButton } from '@tupa/controls';
import type { Authorizations } from '@tupa/schemas/authorizations';
import { useContext, useEffect, useState } from 'react';
import { useAccount, useAccountContext, useLastSignedIn } from './context';
import { Fold, FoldWindowsContext } from './fold';
import { accountMessages } from './messages';
import { Row } from './row';

/** An AI client, such as ChatGPT, that the person let in. */
interface Connection {
  appId: string;
  name: string;
  host: string;
  canEdit: boolean;
}

export function connectionsOf({ apps }: Pick<Authorizations, 'apps'>): Connection[] {
  return apps.flatMap(({ appId, grants }) => {
    const connected = grants.filter((grant) => grant.kind === 'app' && grant.connection);
    const [first] = connected;
    if (first?.kind !== 'app' || !first.connection) return [];
    const { clientName: name, redirectHost: host } = first.connection;
    const canEdit = connected.some(
      (grant) => grant.kind === 'app' && grant.apps?.some(({ mode }) => mode === 'write'),
    );
    return [{ appId, name, host, canEdit }];
  });
}

/**
 * The connected AI clients, with a way to end each. A line shows nothing while there are none. A
 * window stays, because an empty one says that nobody is let in.
 */
export const ConnectionsSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [had, setHad] = useState(false);
  const [failed, setFailed] = useState(false);
  const isWindow = useContext(FoldWindowsContext) !== null;
  const online = state.status === 'signed-in' && !state.offline;
  useEffect(() => {
    if (!account || !online) return;
    let current = true;
    account.client.authorizations().then(
      (value) => {
        if (!current) return;
        const next = connectionsOf(value);
        setConnections(next);
        setHad(next.length > 0);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [account, online]);
  // After the last one ends, the card stays and says so.
  if (!account || !shown || !(had || isWindow)) return null;
  const end = async ({ appId }: Connection) => {
    setFailed(false);
    try {
      await account.client.revokeApplication(appId);
      setConnections((list) => list.filter((one) => one.appId !== appId));
    } catch {
      setFailed(true);
    }
  };
  const none = had ? text.connectionsEnded : text.connectionsNone;
  return (
    <Fold
      name="connections"
      count={connections.length}
      icon="assistant"
      lit={connections.length > 0}
      title={text.connections}
      summary={connections.map((one) => one.name).join(', ') || none}
    >
      <p className="ta-hint" role="status">
        {failed ? text.failed : connections.length || !had ? text.connectionsHint : none}
      </p>
      {connections.length > 0 && (
        <ul>
          {connections.map((one) => (
            <li key={one.appId}>
              <Row
                label={one.name}
                detail={
                  <>
                    {one.host !== one.name && `${one.host} · `}
                    {one.canEdit ? text.canEdit : text.canRead}
                  </>
                }
              >
                <HoldButton icon={false} onConfirm={() => void end(one)}>
                  {text.endConnection}
                </HoldButton>
              </Row>
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
};
