import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
  AccessSection,
  AccountSection,
  AccountWindow,
  Brand,
  ConnectionsSection,
  DataSection,
  DevicesSection,
  EditAccount,
  type FoldName,
  type FoldState,
  type FoldWindows,
  FoldWindowsContext,
  PeopleSection,
  PreferencesSection,
  ServerSection,
  SignOut,
  useAccount,
} from '@tupa/account/react';
import { AssistantSection } from '@tupa/assistant';
import { Button, Card, Grow, HoldButton, Icon, PageSwitch, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
            <House user={state.user.id} admin={state.user.admin ?? false} />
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

/**
 * The house, with the person at its window. Around them is who else can come in: their devices, the
 * keys, the assistants and the other people. Each thing is one small lit window. The list below has
 * the same as ordinary lines, and a window opens its line.
 */
const House = ({ user, admin }: { user: string; admin: boolean }) => {
  const dark = usePrefersDark();
  const [chosen, setChosen] = useState<FoldName | null>(
    // The home page leads to one line of the settings.
    () => beside.find((name) => location.hash === `#${name}`) ?? null,
  );
  const [editing, setEditing] = useState(false);
  const [states, setStates] = useState<Partial<Record<FoldName, FoldState | undefined>>>({});
  const onState = useCallback((name: FoldName, state: FoldState | undefined) => {
    setStates((all) => ({ ...all, [name]: state }));
  }, []);
  const windows = useMemo<FoldWindows>(
    () => ({ chosen, onChoose: setChosen, onState }),
    [chosen, onState],
  );
  const lamps = useMemo(() => [1, ...beside.map((name) => (name === chosen ? 1 : 0))], [chosen]);
  const things = useMemo(() => [0, ...beside.map((name) => states[name]?.count ?? 0)], [states]);
  return (
    <div className="th-house">
      <Wall className="th-facade" dark={dark} lamps={lamps} things={things}>
        <div className="t-arches" aria-hidden="true">
          <AccountWindow onEdit={() => setEditing(true)} />
          {beside.map((name) => {
            const state = states[name];
            if (!state)
              return (
                <div key={name}>
                  <span className="t-opening" data-opening />
                </div>
              );
            return (
              <button
                key={name}
                type="button"
                tabIndex={-1}
                data-first={chosen === name ? '' : undefined}
                onClick={() => setChosen(chosen === name ? null : name)}
              >
                <span className="t-opening" data-opening>
                  <Icon name={state.icon} />
                </span>
                <span className="t-band" data-band>
                  {state.title}
                  <small>
                    {/* Longer words make the wall higher, and it follows. */}
                    <Grow>{state.summary}</Grow>
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      </Wall>
      <AccountSection />
      <FoldWindowsContext value={windows}>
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
      </FoldWindowsContext>
      <ServerSection>
        <RoomLine user={user} />
        <DataSection />
      </ServerSection>
      <SignOut />
      <EditAccount open={editing} onOpenChange={setEditing} />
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
