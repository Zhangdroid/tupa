import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { forgetDemo, isDemo } from '@tupa/account/demo';
import {
  AccessSection,
  AccountWindow,
  Brand,
  ConnectionsSection,
  DataSection,
  DevicesSection,
  EditAccount,
  type FoldName,
  type FoldWindows,
  FoldWindowsContext,
  PeopleSection,
  PreferencesSection,
  ServerSection,
  SignOut,
  useAccount,
} from '@tupa/account/react';
import { AssistantSection } from '@tupa/assistant';
import { Card, Grow, HoldButton, PageSwitch, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
          <main className="th-settings" data-plain={isDemo || undefined} data-page>
            <header>
              <h1 className="t-title">{text.settings}</h1>
              {!isDemo && <p className="t-lead">{state.user.email}</p>}
            </header>
            {!isDemo && <House admin={state.user.admin ?? false} />}
            <div className="th-choices">
              <PreferencesSection />
              {!isDemo && <AssistantSection />}
              {isDemo && <Demo />}
              {server?.sandbox && <Sandbox />}
            </div>
          </main>
          <Footer />
        </div>
      )}
    </PageSwitch>
  );
}

const beside: readonly FoldName[] = ['devices', 'access', 'connections', 'people'];

/**
 * The house, with the person at its window. Around them is who else can come in: their devices, the
 * keys, the assistants and the other people. Each thing is one light, so nobody has to open a list
 * to know how it stands.
 */
const House = ({ admin }: { admin: boolean }) => {
  const dark = usePrefersDark();
  const [chosen, setChosen] = useState<FoldName | null>(null);
  const [editing, setEditing] = useState(false);
  const [room, setRoom] = useState<HTMLElement | null>(null);
  const [counts, setCounts] = useState<Partial<Record<FoldName, number>>>({});
  const onCount = useCallback((name: FoldName, count: number | undefined) => {
    setCounts((all) => ({ ...all, [name]: count ?? 0 }));
  }, []);
  const windows = useMemo<FoldWindows>(
    () => ({ chosen, onChoose: setChosen, room, onCount }),
    [chosen, onCount, room],
  );
  const lamps = useMemo(() => [1, ...beside.map((name) => (name === chosen ? 1 : 0))], [chosen]);
  const things = useMemo(() => [0, ...beside.map((name) => counts[name] ?? 0)], [counts]);
  return (
    <div className="th-house">
      <Wall className="th-facade" dark={dark} lamps={lamps} things={things}>
        <div className="t-arches">
          <AccountWindow onEdit={() => setEditing(true)} />
          <FoldWindowsContext value={windows}>
            <DevicesSection />
            <AccessSection />
            <ConnectionsSection />
            {admin ? (
              <PeopleSection />
            ) : (
              <div aria-hidden="true">
                <span className="t-opening" data-opening />
              </div>
            )}
          </FoldWindowsContext>
        </div>
      </Wall>
      <Grow>
        <div ref={setRoom} className="th-room" />
      </Grow>
      <ServerSection>
        <DataSection />
      </ServerSection>
      <SignOut />
      <EditAccount open={editing} onOpenChange={setEditing} />
    </div>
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
