import { AsyncButton, Button, Card, Sheet, TextField, useField } from '@tupa/controls';
import { CloudError } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import {
  dismissed,
  explain,
  Unfinished,
  useAccount,
  useAccountContext,
  useLastSignedIn,
} from './context';
import type { Account } from './index';
import { type AccountMessages, accountMessages } from './messages';
import { RecoveryCodes } from './recovery-codes';

type Access = Awaited<ReturnType<Account['client']['passkeys']>>;

type Task = 'passkey' | 'password' | 'codes';

/** Adds passkeys, changes the password and makes recovery codes. Put it on a settings page. */
export const AccessSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [access, setAccess] = useState<Access | null>(null);
  const [task, setTask] = useState<Task>('passkey');
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState(0);
  const online = state.status === 'signed-in' && !state.offline;
  useEffect(() => {
    if (!account || !online) return;
    let current = true;
    account.client.passkeys().then(
      (value) => current && setAccess(value),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [account, online, changes]);
  if (!account || !shown) return null;
  const start = (next: Task) => {
    setTask(next);
    setOpen(true);
  };
  return (
    <Card as="section" className="ta-access">
      <h2 className="t-heading">{text.access}</h2>
      <p>
        {access ? text.accessState(access.keys.length, access.recoveryCodes) : text.accessLoading}
      </p>
      {access?.recoveryCodes === 0 && <p>{text.noWayBack}</p>}
      <div>
        <Button disabled={!access} onClick={() => start('passkey')}>
          {text.addPasskey}
        </Button>
        <Button disabled={!access} onClick={() => start('password')}>
          {access && !access.hasPassword ? text.addPassword : text.changePassword}
        </Button>
        <Button disabled={!access} onClick={() => start('codes')}>
          {text.newCodes}
        </Button>
      </div>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={titleOf(task, access?.hasPassword ?? true, text)}
      >
        {open && access && (
          <AccessTask
            task={task}
            hasPassword={access.hasPassword}
            onChanged={() => setChanges((count) => count + 1)}
            onClose={() => setOpen(false)}
          />
        )}
      </Sheet>
    </Card>
  );
};

const titleOf = (task: Task, hasPassword: boolean, text: AccountMessages) => {
  if (task === 'passkey') return text.addPasskey;
  if (task === 'codes') return text.newCodes;
  return hasPassword ? text.changePassword : text.addPassword;
};

const AccessTask = ({
  task,
  hasPassword,
  onChanged,
  onClose,
}: {
  task: Task;
  hasPassword: boolean;
  onChanged: () => void;
  onClose: () => void;
}) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const password = useField('', (value) => (value ? null : text.needPassword));
  const next = useField('', (value) => (value.length < 8 ? text.shortPassword : null));
  const title = titleOf(task, hasPassword, text);
  const [hint, busy, done] = {
    passkey: [text.addPasskeyHint, text.addingPasskey, text.addedPasskey],
    password: [null, text.saving, text.changedPassword],
    codes: [text.newCodesHint, text.makingCodes, text.madeCodes],
  }[task];
  const run = async () => {
    setProblem(null);
    const isKnown = !hasPassword || password.check();
    const isChosen = task !== 'password' || next.check();
    if (!isKnown || !isChosen) throw new Unfinished();
    const proof = hasPassword ? password.value : undefined;
    if (task !== 'codes') {
      await (task === 'passkey'
        ? account!.addPasskey(proof)
        : account!.changePassword(next.value, proof));
      setTimeout(onClose, 1100);
    } else {
      const made = await account!.createRecoveryCodes(proof);
      setTimeout(() => setCodes(made), 700);
    }
    onChanged();
  };
  if (codes)
    return (
      <div className="ta-task">
        <p>{text.codesHint}</p>
        <RecoveryCodes codes={codes} onSaved={onClose} />
      </div>
    );
  return (
    <form className="ta-task" noValidate onSubmit={(event) => event.preventDefault()}>
      {hint && <p>{hint}</p>}
      {hasPassword && (
        <TextField
          label={text.confirmPassword}
          type="password"
          name="password"
          autoComplete="current-password"
          {...password.props}
        />
      )}
      {task === 'password' && (
        <TextField
          label={text.newPassword}
          type="password"
          name="new-password"
          autoComplete="new-password"
          {...next.props}
        />
      )}
      <AsyncButton
        type="submit"
        variant="primary"
        action={run}
        onError={(error) => {
          if (error instanceof Unfinished || dismissed(error)) return;
          if (error instanceof CloudError && error.message === 'invalid_credentials')
            password.setError(text.wrongPassword);
          // The browser found one of the passkeys that the server listed.
          else if (error instanceof DOMException && error.name === 'InvalidStateError')
            setProblem(text.hasPasskey);
          else setProblem(explain(error, text));
        }}
        busy={busy}
        done={done}
      >
        {title}
      </AsyncButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </form>
  );
};
