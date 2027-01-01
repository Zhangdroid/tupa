import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
  AccessSection,
  AccountSection,
  Brand,
  ConnectionsSection,
  DataSection,
  DevicesSection,
  type FoldName,
  type FoldSelection,
  FoldSelectionContext,
  PeopleSection,
  PreferencesSection,
  ServerSection,
  SignOut,
  useAccount,
} from '@tupa/account/react';
import { AssistantSection } from '@tupa/assistant';
import { Button, Card, HoldButton, PageSwitch } from '@tupa/controls';
import { useEffect, useMemo, useState } from 'react';
import { useDataMessages } from '../core/data/messages';
import { Footer } from '../ui/frame';
import { useMessages } from '../core/messages';
import { RoomLine } from '../ui/server/status';
import { useServer } from '../core/setup-state';
import { AddAssistant, AddDevice } from '../ui/sheets';

export const Route = createFileRoute('/settings')({ component: Settings });

function Settings() {
  const text = useMessages();
  const { state } = useAccount();
  const server = useServer();
  const navigate = useNavigate();
  const signedOut = state.status === 'signed-out';
  useEffect(() => {
    if (signedOut) void navigate({ to: '/', replace: true });
  }, [navigate, signedOut]);
  // After signing out, this page stays until the next one takes its place.
  return (
    <PageSwitch id={state.status === 'signed-in' ? 'settings' : null}>
      {state.status === 'signed-in' && (
        <div className="ta-page">
          <Brand>
            <Link to="/" className="th-back">
              {text.done}
            </Link>
          </Brand>
          <div className="th-settings" data-page>
            <header>
              <h1 className="t-title">{text.settings}</h1>
            </header>
            <SettingsAccount user={state.user.id} admin={state.user.admin ?? false} />
            <div className="th-choices">
              <PreferencesSection />
              <AssistantSection />
              {server?.sandbox && <Sandbox />}
            </div>
          </div>
          <Footer />
        </div>
      )}
    </PageSwitch>
  );
}

const beside: readonly FoldName[] = ['devices', 'access', 'connections', 'people'];

const SettingsAccount = ({ user, admin }: { user: string; admin: boolean }) => {
  const [chosen, setChosen] = useState<FoldName | null>(
    // The home page leads to one line of the settings.
    () => beside.find((name) => location.hash === `#${name}`) ?? null,
  );
  const sections = useMemo<FoldSelection>(() => ({ chosen, onChoose: setChosen }), [chosen]);
  return (
    <div className="th-account">
      <AccountSection />
      <FoldSelectionContext value={sections}>
        <Card as="section" className="ta-details">
          <DevicesSection>
            <AddDevice />
          </DevicesSection>
          <AccessSection />
          <ConnectionsSection>
            <AddAssistant />
            {/* Apps, links and people may open something too. */}
            <WhoCanOpen />
          </ConnectionsSection>
          {admin && <PeopleSection />}
        </Card>
      </FoldSelectionContext>
      <ServerSection>
        <RoomLine user={user} />
        <DataSection />
      </ServerSection>
      <SignOut />
    </div>
  );
};

const WhoCanOpen = () => {
  const navigate = useNavigate();
  const { who } = useDataMessages();
  return (
    <div>
      <Button
        onClick={() =>
          void navigate({ to: '/data', state: (before) => ({ ...before, step: 'readers' }) })
        }
      >
        {who}
      </Button>
    </div>
  );
};

const Sandbox = () => {
  const text = useMessages();
  const { account } = useAccount();
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const erase = async () => {
    setState('busy');
    try {
      const { ticket } = await account!.resetSandbox();
      // A full load, so nothing of the erased account stays in the page.
      location.assign(`/setup#${ticket}`);
    } catch {
      setState('failed');
    }
  };
  return (
    <Card as="section">
      <h2 className="t-heading">{text.sandbox}</h2>
      <p className="th-hint" role="status">
        {state === 'failed' ? text.eraseFailed : text.sandboxHint}
      </p>
      <HoldButton className="th-start" disabled={state === 'busy'} onConfirm={() => void erase()}>
        {text.erase}
      </HoldButton>
    </Card>
  );
};
