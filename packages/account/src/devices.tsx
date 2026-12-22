import { Button, Card, HoldButton } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { useAccount, useAccountContext, useLastSignedIn } from './context';
import type { Account } from './index';
import { accountMessages } from './messages';
import { useRegion } from './use-preferences';

type Login = Awaited<ReturnType<Account['client']['loginSessions']>>['items'][number];
/** A long list hides what matters. The current device always comes first. */
const few = 4;

/** Where the person is signed in, with a way to sign out a lost phone. Put it on a settings page. */
export const DevicesSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const region = useRegion(useAccountContext().language);
  const [logins, setLogins] = useState<Login[] | null>(null);
  const [all, setAll] = useState(false);
  const [failed, setFailed] = useState(false);
  const online = state.status === 'signed-in' && !state.offline;
  useEffect(() => {
    if (!account || !online) return;
    let current = true;
    account.client.loginSessions().then(
      ({ items }) =>
        current && setLogins(items.toSorted((a, b) => Number(b.current) - Number(a.current))),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [account, online]);
  if (!account || !shown) return null;
  const signOut = async ({ id }: Login) => {
    setFailed(false);
    try {
      await account.client.revokeSession(id);
      setLogins((list) => list?.filter((login) => login.id !== id) ?? null);
    } catch {
      setFailed(true);
    }
  };
  const date = new Intl.DateTimeFormat(region, { month: 'short', day: 'numeric' });
  const dateWithYear = new Intl.DateTimeFormat(region, { dateStyle: 'medium' });
  const since = (time: number) => {
    const then = new Date(time);
    const thisYear = then.getFullYear() === new Date().getFullYear();
    return text.signedInSince((thisYear ? date : dateWithYear).format(then));
  };
  return (
    <Card as="section" className="ta-devices">
      <header>
        <h2 className="t-heading">{text.devices}</h2>
        <p role="status">{failed ? text.failed : text.devicesHint}</p>
      </header>
      {logins && (
        <ul>
          {(all ? logins : logins.slice(0, few)).map((login) => (
            <li key={login.id} className="ta-row">
              <span>
                {login.label ?? text.unnamedDevice}
                <small>{login.current ? text.thisDevice : since(login.createdAt)}</small>
              </span>
              {!login.current && (
                <HoldButton icon="close" onConfirm={() => void signOut(login)}>
                  {text.signOutDevice}
                </HoldButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {logins && !all && logins.length > few && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          {text.showDevices(logins.length - few)}
        </Button>
      )}
    </Card>
  );
};
