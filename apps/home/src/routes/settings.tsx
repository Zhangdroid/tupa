import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { forgetDemo, isDemo } from '@tupa/account/demo';
import {
  AccessSection,
  AccountSection,
  Brand,
  ConnectionsSection,
  DataSection,
  DevicesSection,
  PreferencesSection,
  useAccount,
} from '@tupa/account/react';
import { AssistantSection } from '@tupa/assistant';
import { Card, HoldButton, PageSwitch } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { Footer } from '../frame';
import { useMessages } from '../messages';
import { useServer } from '../setup-state';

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
          <main className="th-settings" data-page>
            <h1 className="t-title">{text.settings}</h1>
            {!isDemo && <AccountSection />}
            <PreferencesSection />
            {!isDemo && <AssistantSection />}
            {isDemo ? (
              <Demo />
            ) : (
              <>
                <DataSection />
                <DevicesSection />
                <AccessSection />
                <ConnectionsSection />
              </>
            )}
            {server?.sandbox && <Sandbox />}
          </main>
          <Footer />
        </div>
      )}
    </PageSwitch>
  );
}

const Demo = () => {
  const text = useMessages();
  return (
    <Card as="section">
      <h2 className="t-heading">{text.demoTitle}</h2>
      <p className="th-hint">{text.demoAgain}</p>
      <HoldButton
        className="th-start"
        onConfirm={() => {
          forgetDemo();
          location.assign('/');
        }}
      >
        {text.demoHold}
      </HoldButton>
    </Card>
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
