import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Brand, RecoveryCodes, useAccount, WelcomePage } from '@tupa/account/react';
import { AsyncButton, Button, Checkbox, PageSwitch, TextField, useField } from '@tupa/controls';
import type { SetupState } from '@tupa/schemas/setup';
import { CloudError } from '@tupa/sdk';
import type { SceneName } from '@tupa/scenes';
import { useEffect, useRef, useState } from 'react';
import { Footer, Progress, Promises } from '../frame';
import { type Messages, useMessages } from '../messages';
import { PairingCode } from '../pairing';
import { Picture } from '../picture';
import { useServer } from '../setup-state';

export const Route = createFileRoute('/setup')({ component: Setup });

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

function Steps({ server }: { server: SetupState | null }) {
  const text = useMessages();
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
  const [codes, setCodes] = useState<string[]>([]);
  const createdWithPasskey = (recoveryCodes: string[]) => {
    history.replaceState(history.state, '', '/setup');
    setCodes(recoveryCodes);
    setStep('codes');
  };
  const created = (value: string) => {
    history.replaceState(history.state, '', '/setup');
    password.current = value;
    if (typeof PublicKeyCredential === 'undefined') askForPhone();
    else setStep('passkey');
  };
  const page =
    step !== 'account' ? step : server?.open === false ? 'owned' : ticket ? 'account' : 'link';
  // A phone cannot scan its own screen, so it has one step less.
  const count =
    typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 2 : 3;
  const at = { link: 0, owned: 0, account: 1, passkey: 2, codes: 2, phone: 3 }[page];
  return (
    <WelcomePage
      step={page}
      header={<Brand />}
      footer={<Footer />}
      about={<Promises />}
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
          ticket={ticket!}
          onExpired={() => {
            setExpired(true);
            setTicket(undefined);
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

const Heading = ({ title, intro }: { title: string; intro: string }) => {
  const heading = useRef<HTMLHeadingElement>(null);
  // A new step replaces the page, so screen readers start at its title.
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <header>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p>{intro}</p>
    </header>
  );
};

const explain = (error: unknown, text: Messages) =>
  error instanceof TypeError ? text.unreachable : text.setupFailed;
class Unfinished extends Error {}

const CreateAccount = ({
  ticket,
  onExpired,
  onCreated,
  onCreatedWithPasskey,
}: {
  ticket: string;
  onExpired: () => void;
  onCreated: (password: string) => void;
  onCreatedWithPasskey: (recoveryCodes: string[]) => void;
}) => {
  const text = useMessages();
  const { account } = useAccount();
  const passkeys = typeof PublicKeyCredential !== 'undefined';
  const [withPasskey, setWithPasskey] = useState(passkeys);
  const [visible, setVisible] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = useField('', (value) => (value.trim() ? null : text.needName));
  const email = useField('', (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim()) ? null : text.needEmail,
  );
  const password = useField('', (value) => (value.length >= 8 ? null : text.needPassword));
  const createWithPasskey = async () => {
    setProblem(null);
    const emailReady = email.check();
    if (!name.check() || !emailReady) throw new Unfinished();
    const codes = await account!.setUpWithPasskey({
      ticket,
      name: name.value.trim(),
      email: email.value.trim(),
    });
    setTimeout(() => onCreatedWithPasskey(codes), 1100);
  };
  const create = async () => {
    setProblem(null);
    const passwordReady = password.check();
    const emailReady = email.check();
    if (!name.check() || !emailReady || !passwordReady) throw new Unfinished();
    await account!.setUp({
      ticket,
      name: name.value.trim(),
      email: email.value.trim(),
      password: password.value,
    });
    // Let the button confirm and the door open before the next step.
    setTimeout(() => onCreated(password.value), 1100);
  };
  return (
    <>
      <Heading title={text.setupTitle} intro={withPasskey ? text.setupPasskey : text.setupIntro} />
      <form noValidate onSubmit={(event) => event.preventDefault()}>
        <TextField
          label={text.name}
          name="name"
          autoComplete="name"
          maxLength={100}
          {...name.props}
        />
        <TextField
          label={text.email}
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...email.props}
        />
        {!withPasskey && (
          <>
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
          </>
        )}
        <AsyncButton
          type="submit"
          variant="primary"
          disabled={!account}
          key={String(withPasskey)}
          action={withPasskey ? createWithPasskey : create}
          onError={(error) => {
            if (error instanceof Unfinished) return;
            const code = error instanceof CloudError ? error.message : '';
            if (code === 'invalid_bootstrap' || code === 'registration_conflict') onExpired();
            else if (error instanceof DOMException) setProblem(text.passkeyNotMade);
            else setProblem(explain(error, text));
          }}
          busy={withPasskey ? text.addingPasskey : text.creating}
          done={text.created}
        >
          {withPasskey ? text.createWithPasskey : text.create}
        </AsyncButton>
        {passkeys && (
          <Button
            variant="ghost"
            onClick={() => {
              setProblem(null);
              setWithPasskey(!withPasskey);
            }}
          >
            {withPasskey ? text.usePassword : text.usePasskey}
          </Button>
        )}
        <p className="ta-problem" role="alert">
          {problem}
        </p>
      </form>
    </>
  );
};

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
