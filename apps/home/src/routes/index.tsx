import { createFileRoute, useNavigate } from '@tanstack/react-router';
import {
  AccessSection,
  AccountSection,
  Arches,
  Brand,
  SignInScreen,
  useAccount,
} from '@tupa/account/react';
import { Button, Card, HoldButton, Sheet } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { Footer } from '../frame';
import { useMessages } from '../messages';
import { PairingCode } from '../pairing';
import { Picture } from '../picture';
import { useLanguage } from '../preferences';
import { useServer } from '../setup-state';

export const Route = createFileRoute('/')({ component: Home });

/** Written by scripts/build-web.mjs from the apps that were built. */
interface InstalledApp {
  path: string;
  name: string;
  names?: Record<string, string>;
}

function Home() {
  const { state } = useAccount();
  const server = useServer();
  const navigate = useNavigate();
  const signedOut = state.status === 'signed-out';
  const waiting = signedOut && server?.open === true;
  useEffect(() => {
    if (waiting) void navigate({ to: '/setup', replace: true });
  }, [navigate, waiting]);
  if (state.status === 'signed-in')
    return <Apps name={state.user.name} sandbox={server?.sandbox === true} />;
  // `null` is a server that did not answer. Signing in explains why.
  if (signedOut && (server === null || server?.open === false))
    return (
      <SignInScreen
        app="Tupa"
        header={<Brand />}
        footer={<Footer />}
        artwork={
          <>
            <Arches />
            <Picture scene="coast" />
          </>
        }
      />
    );
  return null;
}

const Apps = ({ name, sandbox }: { name: string; sandbox: boolean }) => {
  const text = useMessages();
  const language = useLanguage();
  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [pairing, setPairing] = useState(false);
  useEffect(() => {
    fetch('/apps.json')
      .then((response) => (response.ok ? (response.json() as Promise<InstalledApp[]>) : []))
      .then(setApps, () => setApps([]));
  }, []);
  return (
    <div className="th-home">
      <Brand />
      <header className="th-greeting">
        <h1>{text.greeting(name)}</h1>
        <Picture scene="mountain" />
      </header>
      <section aria-label={text.apps} className="th-apps">
        {apps?.map((app) => (
          <a key={app.path} href={`/${app.path}/`}>
            <img src={`/${app.path}/icon.svg`} alt="" width="76" height="76" />
            <span>{app.names?.[language] ?? app.name}</span>
          </a>
        ))}
        {apps?.length === 0 && (
          <div className="th-empty">
            <h2>{text.noApps}</h2>
            <p>{text.noAppsHint}</p>
          </div>
        )}
      </section>
      <Card as="section">
        <h2>{text.phone}</h2>
        <p className="th-hint">{text.phoneHint}</p>
        <Button className="th-start" onClick={() => setPairing(true)}>
          {text.showCode}
        </Button>
      </Card>
      <AccessSection />
      <AccountSection />
      {sandbox && <Sandbox />}
      <Footer />
      <Sheet open={pairing} onOpenChange={setPairing} title={text.scan}>
        <p className="th-hint">{text.scanHint}</p>
        {pairing && <PairingCode />}
      </Sheet>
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
      <h2>{text.sandbox}</h2>
      <p className="th-hint" role="status">
        {state === 'failed' ? text.eraseFailed : text.sandboxHint}
      </p>
      <HoldButton className="th-start" disabled={state === 'busy'} onConfirm={() => void erase()}>
        {text.erase}
      </HoldButton>
    </Card>
  );
};
