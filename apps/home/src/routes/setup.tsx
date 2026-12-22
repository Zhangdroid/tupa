import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useAccount } from '@tupa/account/react';
import { AsyncButton, Button, Checkbox, TextField, useField } from '@tupa/controls';
import { CloudError } from '@tupa/sdk';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Doorway } from '../doorway';
import { type Messages, useMessages } from '../messages';
import { PairingCode } from '../pairing';
import { useServer } from '../setup-state';

export const Route = createFileRoute('/setup')({ component: Setup });

type Step = 'account' | 'passkey' | 'phone';
const doors: Record<Step, number> = { account: 0.12, passkey: 0.6, phone: 1 };

function Setup() {
  const text = useMessages();
  const server = useServer();
  const navigate = useNavigate();
  const [ticket, setTicket] = useState(() => /^#([0-9a-f]{64})$/.exec(location.hash)?.[1]);
  const [expired, setExpired] = useState(false);
  const [step, setStep] = useState<Step>('account');
  // Kept only until the passkey step, which asks the server to check it again.
  const password = useRef('');

  const finish = () => navigate({ to: '/', replace: true });
  const askForPhone = () => {
    password.current = '';
    // A phone cannot scan its own screen.
    if (matchMedia('(pointer: coarse)').matches) void finish();
    else setStep('phone');
  };
  if (step === 'account' && server === undefined) return null;
  if (step === 'account' && server?.open === false)
    return (
      <Page open={0.35} title={text.ownedTitle} intro={text.ownedIntro}>
        <Link to="/" className="th-link">
          {text.signIn}
        </Link>
      </Page>
    );
  if (step === 'account' && !ticket) return <NeedLink expired={expired} />;
  if (step === 'account')
    return (
      <CreateAccount
        ticket={ticket!}
        onExpired={() => {
          setExpired(true);
          setTicket(undefined);
        }}
        onCreated={(value) => {
          history.replaceState(history.state, '', '/setup');
          password.current = value;
          if (typeof PublicKeyCredential === 'undefined') askForPhone();
          else setStep('passkey');
        }}
      />
    );
  if (step === 'passkey') return <AddPasskey password={password.current} onDone={askForPhone} />;
  return (
    <Page open={doors.phone} title={text.phoneTitle} intro={text.scanHint}>
      <PairingCode />
      <Button variant="primary" onClick={() => void finish()}>
        {text.finish}
      </Button>
    </Page>
  );
}

const Page = ({
  open,
  title,
  intro,
  children,
}: {
  open: number;
  title: string;
  intro: string;
  children: ReactNode;
}) => {
  const heading = useRef<HTMLHeadingElement>(null);
  // A new step replaces the page, so screen readers start at its title.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [title]);
  return (
    <div className="ta-page th-setup">
      <Doorway open={open} />
      <div className="ta-form">
        <header>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <p>{intro}</p>
        </header>
        {children}
      </div>
    </div>
  );
};

const explain = (error: unknown, text: Messages) =>
  error instanceof TypeError ? text.unreachable : text.setupFailed;
class Unfinished extends Error {}

const CreateAccount = ({
  ticket,
  onExpired,
  onCreated,
}: {
  ticket: string;
  onExpired: () => void;
  onCreated: (password: string) => void;
}) => {
  const text = useMessages();
  const { account } = useAccount();
  const [visible, setVisible] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const email = useField('', (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim()) ? null : text.needEmail,
  );
  const password = useField('', (value) => (value.length >= 12 ? null : text.needPassword));
  const create = async () => {
    setProblem(null);
    const passwordReady = password.check();
    if (!email.check() || !passwordReady) throw new Unfinished();
    await account!.setUp({ ticket, email: email.value.trim(), password: password.value });
    // Let the button confirm and the door open before the next step.
    setTimeout(() => onCreated(password.value), 1100);
  };
  return (
    <Page open={doors.account} title={text.setupTitle} intro={text.setupIntro}>
      <form noValidate className="th-form" onSubmit={(event) => event.preventDefault()}>
        <TextField
          label={text.email}
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...email.props}
        />
        <TextField
          label={text.password}
          type={visible ? 'text' : 'password'}
          name="password"
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          {...password.props}
        />
        <Checkbox checked={visible} onCheckedChange={setVisible}>
          {text.showPassword}
        </Checkbox>
        <AsyncButton
          type="submit"
          variant="primary"
          disabled={!account}
          action={create}
          onError={(error) => {
            if (error instanceof Unfinished) return;
            const code = error instanceof CloudError ? error.message : '';
            if (code === 'invalid_bootstrap' || code === 'registration_conflict') onExpired();
            else setProblem(explain(error, text));
          }}
          busy={text.creating}
          done={text.created}
        >
          {text.create}
        </AsyncButton>
        <p className="ta-problem" role="alert">
          {problem}
        </p>
      </form>
    </Page>
  );
};

const AddPasskey = ({ password, onDone }: { password: string; onDone: () => void }) => {
  const text = useMessages();
  const { account } = useAccount();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Page open={doors.passkey} title={text.passkeyTitle} intro={text.passkeyIntro}>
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
    </Page>
  );
};

const NeedLink = ({ expired }: { expired: boolean }) => {
  const text = useMessages();
  return (
    <Page open={0} title={text.linkTitle} intro={expired ? text.linkExpired : text.linkIntro}>
      <div className="th-steps">
        <p>{text.linkAgent}</p>
        <blockquote>{text.linkRequest}</blockquote>
        <p>{text.linkCommand}</p>
        <code>node scripts/setup.mjs --link</code>
      </div>
    </Page>
  );
};
