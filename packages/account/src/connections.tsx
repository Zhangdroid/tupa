import { Button, HoldButton } from '@tupa/controls';
import type { Authorizations } from '@tupa/schemas/authorizations';
import { type ReactNode, useContext, useEffect, useState } from 'react';
import { useAccount, useAccountContext, useLastSignedIn } from './context';
import { Fold, FoldWindowsContext } from './fold';
import { accountMessages } from './messages';
import { useRegion } from './use-preferences';
import { Row } from './row';

/** An AI client, such as ChatGPT, that the person let in. */
interface Connection {
  appId: string;
  name: string;
  host: string;
  /** The apps that it may edit. It may read whatever it has. */
  edits: string[];
  /** In milliseconds. `null` lasts until the owner ends it. */
  until: number | null;
}

/** Without an end, the server names a day that nobody will live to see. */
const endless = 50 * 365 * 24 * 60 * 60 * 1000;

export function connectionsOf({ apps }: Pick<Authorizations, 'apps'>): Connection[] {
  return apps.flatMap(({ appId, grants }) => {
    const connected = grants.filter((grant) => grant.kind === 'app' && grant.connection);
    const [first] = connected;
    if (first?.kind !== 'app' || !first.connection) return [];
    // Programs on one device share an entry and end together, so all of their names are shown.
    const names = connected.flatMap((grant) =>
      grant.kind === 'app' && grant.connection ? [grant.connection.clientName] : [],
    );
    const name = [...new Set(names)].join(', ');
    const { redirectHost: host } = first.connection;
    const edits = connected.flatMap((grant) =>
      grant.kind === 'app'
        ? (grant.apps ?? []).flatMap(({ app, mode }) => (mode === 'write' ? [app] : []))
        : [],
    );
    const last = Math.max(...connected.map(({ expiresAt }) => expiresAt));
    const until = last - Date.now() > endless ? null : last;
    return [{ appId, name, host, edits: [...new Set(edits)], until }];
  });
}

const titled = (app: string) => app[0]!.toUpperCase() + app.slice(1);

/**
 * The connected AI clients, with a way to end each. A line shows nothing while there are none. A
 * window stays, because an empty one says that nobody is let in. The way to let one in goes below
 * them, as `children`.
 */
export const ConnectionsSection = ({ children }: { children?: ReactNode }) => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const { language } = useAccountContext();
  const text = accountMessages(language);
  const region = useRegion(language);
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
  const day = new Intl.DateTimeFormat(region, { dateStyle: 'long' });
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
        {failed ? text.failed : text.connectionsHint}
        {/* The line above already shows it, so this is only for people who listen. */}
        {!failed && had && !connections.length && <span className="ta-spoken">{none}</span>}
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
                    {one.edits.length
                      ? text.canEdit(one.edits.map(titled).join(', '))
                      : text.canRead}
                    <br />
                    {one.until ? text.connectedUntil(day.format(one.until)) : text.connectedAlways}
                  </>
                }
              >
                <div className="ta-row-ways">
                  <Button
                    href={`/connect?change=${encodeURIComponent(one.appId)}`}
                    aria-label={`${text.change}: ${one.name}`}
                  >
                    {text.change}
                  </Button>
                  <HoldButton icon={false} onConfirm={() => void end(one)}>
                    {text.endConnection}
                  </HoldButton>
                </div>
              </Row>
            </li>
          ))}
        </ul>
      )}
      {children}
    </Fold>
  );
};
