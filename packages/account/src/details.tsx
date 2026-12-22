import { Card, HoldButton } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { AccessSection } from './access';
import { ConnectionsSection } from './connections';
import { useAccount, useAccountContext, useLastSignedIn } from './context';
import { DataSection } from './data';
import { DevicesSection } from './devices';
import { accountMessages } from './messages';
import { PeopleSection } from './people';

/**
 * What people need once in a while: their data, devices, ways to sign in, connected assistants
 * and, for the one who runs the server, the people on it, each folded into one line. Signing out is always in view. Put it near the end of the settings.
 */
export const AccountDetails = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!account || !shown) return null;
  return (
    <Card as="section" className="ta-details" aria-label={text.account}>
      <DataSection />
      <DevicesSection />
      <AccessSection />
      <ConnectionsSection />
      <PeopleSection />
      <HoldButton
        className="ta-sign-out"
        icon="close"
        onConfirm={() => {
          setFailed(false);
          account.signOut().catch(() => mounted.current && setFailed(true));
        }}
      >
        {text.signOut}
      </HoldButton>
      {failed && (
        <p className="ta-hint" role="alert">
          {text.signOutFailed}
        </p>
      )}
    </Card>
  );
};
