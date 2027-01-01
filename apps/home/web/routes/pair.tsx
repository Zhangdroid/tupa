import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Brand, useAccount, WelcomePage } from '@tupa/account/react';
import { AsyncButton, Button, PageSwitch } from '@tupa/controls';
import type { DevicePreview } from '@tupa/schemas/device-sign-in';
import { CloudError, TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import { Heading } from '../ui/create-account';
import { Footer } from '../ui/frame';
import { useMessages } from '../core/messages';
import { Picture } from '../ui/picture';

export const Route = createFileRoute('/pair')({ component: Pair });

/** The code still works, so it leaves the address and the history at once. */
const readCode = () => {
  const code = location.hash.slice(1);
  history.replaceState(history.state, '', '/pair');
  return code;
};

/**
 * Where the camera of a phone lands. Nothing happens before the tap, and the page says whose account
 * it is, because anyone could send a link with a code of their own.
 */
function Pair() {
  const text = useMessages();
  const navigate = useNavigate();
  const { account, state } = useAccount();
  const [code] = useState(readCode);
  const [found, setFound] = useState<DevicePreview | 'ended' | 'unreachable' | null>(
    code ? null : 'ended',
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!account || !code) return;
    let current = true;
    // Its own client: a sign-in that ends now would cancel a request of the account's client.
    const client = new TupaClient(account.origin, undefined, (url, init) => fetch(url, init));
    client.previewDevice(code).then(
      (value) => current && setFound(value),
      (error: unknown) =>
        current &&
        setFound(error instanceof CloudError && error.status < 500 ? 'ended' : 'unreachable'),
    );
    return () => {
      current = false;
    };
  }, [account, attempt, code]);

  const home = () => void navigate({ to: '/', replace: true });
  const signIn = async () => {
    try {
      await account!.pair(code);
    } catch (error) {
      if (error instanceof CloudError && error.status === 400) setFound('ended');
      throw error;
    }
    setTimeout(home, 700);
  };
  // Signing in changes the account below. The page keeps its words until it leaves.
  const [before, setBefore] = useState<{ name: string; email: string } | null>();
  useEffect(() => {
    if (before === undefined && state.status !== 'loading')
      setBefore(state.status === 'signed-in' ? state.user : null);
  }, [before, state]);
  const view =
    before === undefined || found === null
      ? null
      : typeof found === 'string'
        ? found
        : before?.email === found.email
          ? 'here'
          : 'code';
  return (
    <PageSwitch id={view}>
      {view && (
        <WelcomePage
          header={<Brand />}
          footer={<Footer />}
          artwork={<Picture scene="arch" />}
          step={view}
        >
          {typeof found === 'string' ? (
            <>
              <Heading
                title={found === 'ended' ? text.pairEnded : text.connectOffline}
                intro={found === 'ended' ? text.pairEndedHint : text.unreachable}
              />
              {found === 'unreachable' && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setFound(null);
                    setAttempt((count) => count + 1);
                  }}
                >
                  {text.tryAgain}
                </Button>
              )}
            </>
          ) : view === 'here' ? (
            <>
              <Heading title={text.pairTitle} intro={text.joinAs(found!.name || found!.email)} />
              <Button variant="primary" onClick={home}>
                {text.finish}
              </Button>
            </>
          ) : (
            <>
              <Heading
                title={text.pairTitle}
                intro={text.pairIntro(found!.name || found!.email, location.host)}
              />
              {before && <p className="th-hint">{text.pairInstead(before.name || before.email)}</p>}
              <AsyncButton variant="primary" action={signIn} busy={text.pairing} done={text.joined}>
                {text.pairButton}
              </AsyncButton>
              {before && (
                <Button variant="ghost" onClick={home}>
                  {text.later}
                </Button>
              )}
            </>
          )}
        </WelcomePage>
      )}
    </PageSwitch>
  );
}
