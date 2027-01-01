import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Brand, RecoveryCodes, useAccount, WelcomePage } from '@tupa/account/react';
import { AsyncButton, Button, PageSwitch } from '@tupa/controls';
import type { SetupState } from '@tupa/schemas/setup';
import type { SceneName } from '@tupa/scenes';
import { useEffect, useRef, useState } from 'react';
import { CreateAccount, Heading } from '../ui/create-account';
import { Footer, Progress } from '../ui/frame';
import { useMessages } from '../core/messages';
import { onlyHere, PairingCode } from '../ui/pairing';
import { Picture } from '../ui/picture';
import { useServer } from '../core/setup-state';

export const Route = createFileRoute('/setup')({ component: Setup });

/** A phone cannot scan its own screen, and it cannot open a server that only this computer reaches. */
const skipsPhone = () => matchMedia('(pointer: coarse)').matches || onlyHere();

type Step = 'account' | 'passkey' | 'codes' | 'phone';
/** The picture changes with every step: through the gate, over the bridge, to the lit city. */
const scenes = {
  link: 'arch',
  owned: 'arch',
  account: 'arch',
  passkey: 'bridge',
  codes: 'mountain',
  phone: 'city',
} satisfies Record<string, SceneName>;

function Setup() {
  const server = useServer();
  const ready = server !== undefined;
  return <PageSwitch id={ready ? 'setup' : null}>{ready && <Steps server={server} />}</PageSwitch>;
}

const ticketInAddress = () => /^#([0-9a-f]{64})$/.exec(location.hash)?.[1];

function Steps({ server }: { server: SetupState | null }) {
  const text = useMessages();
  const navigate = useNavigate();
  const [ticket, setTicket] = useState(ticketInAddress);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    // Someone pastes a new link here, where this page asks for one. The browser does not load it again.
    const read = () => {
      const pasted = ticketInAddress();
      if (!pasted) return;
      setTicket(pasted);
      setExpired(false);
    };
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  const [step, setStep] = useState<Step>('account');
  // Kept only until the passkey step, which asks the server to check it again.
  const password = useRef('');

  const finish = () => navigate({ to: '/', replace: true });
  const askForPhone = () => {
    password.current = '';
    if (skipsPhone()) void finish();
    else setStep('phone');
  };
  const [codes, setCodes] = useState<string[]>([]);
  const createdWithPasskey = (recoveryCodes: string[]) => {
    history.replaceState(history.state, '', '/setup');
    setCodes(recoveryCodes);
    setStep('codes');
  };
  const created = (value: string) => {
    history.replaceState(history.state, '', '/setup');
    password.current = value;
    // Let the button confirm before the next step.
    setTimeout(() => {
      if (typeof PublicKeyCredential === 'undefined') askForPhone();
      else setStep('passkey');
    }, 1100);
  };
  const page =
    step !== 'account' ? step : server?.open === false ? 'owned' : ticket ? 'account' : 'link';
  const count = typeof matchMedia !== 'undefined' && skipsPhone() ? 2 : 3;
  const at = { link: 0, owned: 0, account: 1, passkey: 2, codes: 2, phone: 3 }[page];
  return (
    <WelcomePage
      step={page}
      header={<Brand />}
      footer={<Footer />}
      artwork={<Picture scene={scenes[page]} />}
    >
      {at > 0 && <Progress step={at} of={count} />}
      {page === 'owned' && (
        <>
          <Heading title={text.ownedTitle} intro={text.ownedIntro} />
          <Button variant="primary" onClick={() => void finish()}>
            {text.signIn}
          </Button>
        </>
      )}
      {page === 'link' && <NeedLink expired={expired} />}
      {page === 'account' && (
        <CreateAccount
          title={text.setupTitle}
          intro={(withPasskey) => (withPasskey ? text.setupPasskey : text.setupIntro)}
          invitation={{ ticket: ticket! }}
          done={text.created}
          onRefused={(code) => {
            if (code !== 'invalid_bootstrap' && code !== 'registration_conflict') return false;
            setExpired(true);
            setTicket(undefined);
            return true;
          }}
          onCreated={created}
          onCreatedWithPasskey={createdWithPasskey}
        />
      )}
      {page === 'codes' && (
        <>
          <Heading title={text.codesTitle} intro={text.codesIntro} />
          <RecoveryCodes codes={codes} onSaved={askForPhone} />
        </>
      )}
      {page === 'passkey' && <AddPasskey password={password.current} onDone={askForPhone} />}
      {page === 'phone' && (
        <>
          <Heading title={text.phoneTitle} intro={text.scanHint} />
          <PairingCode />
          <Button variant="primary" onClick={() => void finish()}>
            {text.finish}
          </Button>
        </>
      )}
    </WelcomePage>
  );
}

const AddPasskey = ({ password, onDone }: { password: string; onDone: () => void }) => {
  const text = useMessages();
  const { account } = useAccount();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <Heading title={text.passkeyTitle} intro={text.passkeyIntro} />
      <AsyncButton
        variant="primary"
        action={async () => {
          setProblem(null);
          await account!.addPasskey(password);
          setTimeout(onDone, 1100);
        }}
        onError={() => setProblem(text.passkeyFailed)}
        busy={text.addingPasskey}
        done={text.addedPasskey}
      >
        {text.addPasskey}
      </AsyncButton>
      <Button variant="ghost" onClick={onDone}>
        {text.later}
      </Button>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </>
  );
};

const NeedLink = ({ expired }: { expired: boolean }) => {
  const text = useMessages();
  return (
    <>
      <Heading title={text.linkTitle} intro={expired ? text.linkExpired : text.linkIntro} />
      <div className="th-steps">
        <p>{text.linkAgent}</p>
        <blockquote>{text.linkRequest}</blockquote>
        <p>{text.linkCommand}</p>
        <code>node scripts/setup.mjs --link</code>
      </div>
    </>
  );
};
