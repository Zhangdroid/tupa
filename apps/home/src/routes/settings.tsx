import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { forgetDemo, isDemo } from '@tupa/account/demo';
import {
  AccessSection,
  AccountSection,
  Brand,
  useAccount,
  useSchemeChoice,
} from '@tupa/account/react';
import { AssistantSection } from '@tupa/assistant';
import { Card, HoldButton, PageSwitch, Segmented } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { Footer } from '../frame';
import { useMessages } from '../messages';
import { useLanguageChoice } from '../preferences';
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
            {!isDemo && <AssistantSection />}
            <Look />
            {isDemo ? <Demo /> : <AccessSection />}
            {server?.sandbox && <Sandbox />}
          </main>
          <Footer />
        </div>
      )}
    </PageSwitch>
  );
}

const Look = () => {
  const text = useMessages();
  const [language, chooseLanguage] = useLanguageChoice();
  const [scheme, chooseScheme] = useSchemeChoice();
  return (
    <Card as="section">
      <h2 className="t-heading">{text.look}</h2>
      <div className="th-setting">
        <span>{text.language}</span>
        <Segmented
          aria-label={text.language}
          value={language}
          onValueChange={chooseLanguage}
          items={[
            { value: 'system', label: text.system },
            { value: 'en', label: 'English' },
            { value: 'zh-Hans', label: '简体中文' },
          ]}
        />
      </div>
      <div className="th-setting">
        <span>{text.colors}</span>
        <Segmented
          aria-label={text.colors}
          value={scheme}
          onValueChange={chooseScheme}
          items={[
            { value: 'system', label: text.system },
            { value: 'light', label: text.light },
            { value: 'dark', label: text.dark },
          ]}
        />
      </div>
    </Card>
  );
};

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
