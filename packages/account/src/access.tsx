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
import { accountMessages } from './messages';
import { RecoveryCodes } from './recovery-codes';

type Access = Awaited<ReturnType<Account['client']['passkeys']>>;

/** Adds passkeys and makes recovery codes. Put it on a settings page. */
export const AccessSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [access, setAccess] = useState<Access | null>(null);
  const [task, setTask] = useState<'passkey' | 'codes'>('passkey');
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
  const start = (next: typeof task) => {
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
        <Button disabled={!access} onClick={() => start('codes')}>
          {text.newCodes}
        </Button>
      </div>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={task === 'passkey' ? text.addPasskey : text.newCodes}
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

const AccessTask = ({
  task,
  hasPassword,
  onChanged,
  onClose,
}: {
  task: 'passkey' | 'codes';
  hasPassword: boolean;
  onChanged: () => void;
  onClose: () => void;
}) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const password = useField('', (value) => (value ? null : text.needPassword));
  const adding = task === 'passkey';
  const run = async () => {
    setProblem(null);
    if (hasPassword && !password.check()) throw new Unfinished();
    const proof = hasPassword ? password.value : undefined;
    if (adding) {
      await account!.addPasskey(proof);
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
      <p>{adding ? text.addPasskeyHint : text.newCodesHint}</p>
      {hasPassword && (
        <TextField
          label={text.confirmPassword}
          type="password"
          name="password"
          autoComplete="current-password"
          {...password.props}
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
        busy={adding ? text.addingPasskey : text.makingCodes}
        done={adding ? text.addedPasskey : text.madeCodes}
      >
        {adding ? text.addPasskey : text.newCodes}
      </AsyncButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </form>
  );
};
