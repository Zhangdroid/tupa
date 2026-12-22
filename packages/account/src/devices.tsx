import { Button, Card, HoldButton } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { useAccount, useAccountContext, useLastSignedIn } from './context';
import type { Account } from './index';
import { accountMessages } from './messages';
import { Row } from './row';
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
  const [signOutFailed, setSignOutFailed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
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
  const isPhone = (label?: string | null) => /iphone|android|phone/i.test(label ?? '');
  // This device is known from the first frame. The others follow, and the card grows for them.
  const others = logins?.filter((login) => !login.current) ?? [];
  const here = logins?.find((login) => login.current)?.label ?? text.thisDevice;
  return (
    <Card as="section" className="ta-devices">
      <header>
        <h2 className="t-heading">{text.devices}</h2>
        <p role="status">
          {failed ? text.failed : signOutFailed ? text.signOutFailed : text.devicesHint}
        </p>
      </header>
      <ul>
        <li>
          <Row
            icon={isPhone(here) ? 'phone' : 'computer'}
            lit
            label={here}
            {...(here !== text.thisDevice && { detail: text.thisDevice })}
          />
        </li>
        {(all ? others : others.slice(0, few - 1)).map((login) => (
          <li key={login.id}>
            <Row
              icon={isPhone(login.label) ? 'phone' : 'computer'}
              label={login.label ?? text.unnamedDevice}
              detail={since(login.createdAt)}
            >
              <HoldButton icon={false} onConfirm={() => void signOut(login)}>
                {text.signOutDevice}
              </HoldButton>
            </Row>
          </li>
        ))}
      </ul>
      {!all && others.length >= few && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          {text.showDevices(others.length - few + 1)}
        </Button>
      )}
      <HoldButton
        className="ta-sign-out"
        icon="close"
        onConfirm={() => {
          setSignOutFailed(false);
          account.signOut().catch(() => mounted.current && setSignOutFailed(true));
        }}
      >
        {text.signOut}
      </HoldButton>
    </Card>
  );
};
