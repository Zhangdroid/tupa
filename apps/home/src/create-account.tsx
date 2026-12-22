import type { AccountInvitation } from '@tupa/account';
import { useAccount } from '@tupa/account/react';
import { AsyncButton, Button, Checkbox, TextField, useField, Words } from '@tupa/controls';
import { CloudError } from '@tupa/sdk';
import { useEffect, useRef, useState } from 'react';
import { type Messages, useMessages } from './messages';

/** `title` may have its main words between asterisks. */
export const Heading = ({ title, intro }: { title: string; intro: string }) => {
  const heading = useRef<HTMLHeadingElement>(null);
  // A new step replaces the page, so screen readers start at its title.
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <header>
      <h1 className="t-title" ref={heading} tabIndex={-1}>
        <Words of={title} />
      </h1>
      <p>{intro}</p>
    </header>
  );
};

export const explain = (error: unknown, text: Messages) =>
  error instanceof TypeError ? text.unreachable : text.setupFailed;
class Unfinished extends Error {}

/** Name, email, and a passkey or a password. */
export const CreateAccount = ({
  title,
  intro,
  invitation,
  onStart,
  onRefused,
  done,
  onCreated,
  onCreatedWithPasskey,
}: {
  title: string;
  intro: (withPasskey: boolean) => string;
  invitation: AccountInvitation;
  /** Just before the request that also signs the person in. */
  onStart?: () => void;
  /** The server said no, with this code. Return true if the page deals with it. */
  onRefused: (code: string) => boolean;
  /** What the button says at the end. */
  done: string;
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
    onStart?.();
    const codes = await account!.setUpWithPasskey({
      ...invitation,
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
    onStart?.();
    await account!.setUp({
      ...invitation,
      name: name.value.trim(),
      email: email.value.trim(),
      password: password.value,
    });
    // Let the button confirm and the door open before the next step.
    setTimeout(() => onCreated(password.value), 1100);
  };
  return (
    <>
      <Heading title={title} intro={intro(withPasskey)} />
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
            if (error instanceof CloudError && onRefused(error.message)) return;
            if (error instanceof DOMException) setProblem(text.passkeyNotMade);
            else setProblem(explain(error, text));
          }}
          busy={withPasskey ? text.addingPasskey : text.creating}
          done={done}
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
