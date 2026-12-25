import { AsyncButton, Button, Sheet, TextField, useField } from '@tupa/controls';
import { CloudError } from '@tupa/sdk';
import { useContext, useEffect, useState } from 'react';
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
import { Fold, FoldWindowsContext } from './fold';
import { Row } from './row';
import { RecoveryCodes } from './recovery-codes';

type Access = Awaited<ReturnType<Account['client']['passkeys']>>;

type Task = 'passkey' | 'password' | 'codes';

/** One line under a window, where each way in is a light already. What is missing comes first. */
const inShort = ({ recoveryCodes }: Access, text: AccountMessages) => {
  if (recoveryCodes) return text.isSet;
  const missing = text.accessSummary(false, 0, 0);
  return missing.charAt(0).toLocaleUpperCase() + missing.slice(1);
};

/** Adds passkeys, changes the password and makes recovery codes. Part of `AccountDetails`. */
export const AccessSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [access, setAccess] = useState<Access | null>(null);
  const [task, setTask] = useState<Task>('passkey');
  /** Whether closing the sheet would lose new codes, and whether that was said already. */
  const [guard, setGuard] = useState<'off' | 'on' | 'told'>('off');
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState(0);
  const online = state.status === 'signed-in' && !state.offline;
  // While the page opens, nobody knows yet whether the server is there.
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (online) return setLost(false);
    const timer = setTimeout(() => setLost(true), 3000);
    return () => clearTimeout(timer);
  }, [online]);
  const waiting = lost ? text.noConnection : text.checking;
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
    <Fold
      name="access"
      count={access ? Number(access.hasPassword) + access.keys.length : undefined}
      icon="key"
      lit
      title={text.access}
      summary={
        access
          ? text.accessSummary(access.hasPassword, access.keys.length, access.recoveryCodes)
          : waiting
      }
      inShort={access ? inShort(access, text) : waiting}
    >
      <Row label={text.passkeys} detail={access ? text.passkeyCount(access.keys.length) : waiting}>
        <Button disabled={!access} aria-label={text.addPasskey} onClick={() => start('passkey')}>
          {text.add}
        </Button>
      </Row>
      <Row
        label={text.password}
        detail={access ? (access.hasPassword ? text.isSet : text.notSet) : waiting}
      >
        <Button
          disabled={!access}
          aria-label={access?.hasPassword === false ? text.addPassword : text.changePassword}
          onClick={() => start('password')}
        >
          {access?.hasPassword === false ? text.add : text.change}
        </Button>
      </Row>
      <Row
        label={text.recoveryCodes}
        detail={
          access
            ? access.recoveryCodes
              ? text.codesLeft(access.recoveryCodes)
              : text.noWayBack
            : waiting
        }
      >
        <Button disabled={!access} aria-label={text.newCodes} onClick={() => start('codes')}>
          {text.make}
        </Button>
      </Row>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          // Codes are shown only once, so a tap beside the sheet must not take them away.
          if (!next && guard === 'on') return setGuard('told');
          setGuard('off');
          setOpen(next);
        }}
        title={titleOf(task, access?.hasPassword ?? true, text)}
      >
        {open && access && (
          <AccessTask
            task={task}
            hasPassword={access.hasPassword}
            onChanged={() => setChanges((count) => count + 1)}
            isTold={guard === 'told'}
            onCodes={(lost) => setGuard(lost ? 'on' : 'off')}
            onClose={() => {
              setGuard('off');
              setOpen(false);
            }}
          />
        )}
      </Sheet>
    </Fold>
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
  isTold,
  onCodes,
  onChanged,
  onClose,
}: {
  task: Task;
  hasPassword: boolean;
  /** Someone tried to close the sheet before the codes were kept. */
  isTold: boolean;
  /** Whether closing the sheet would lose codes. */
  onCodes: (lost: boolean) => void;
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
      onCodes(true);
      const made = await account!.createRecoveryCodes(proof).catch((error: unknown) => {
        onCodes(false);
        throw error;
      });
      setTimeout(() => setCodes(made), 700);
    }
    onChanged();
  };
  if (codes)
    return (
      <div className="ta-task">
        <p>{text.codesHint}</p>
        <RecoveryCodes codes={codes} onKept={() => onCodes(false)} onSaved={onClose} />
        <p className="ta-problem" role="alert">
          {isTold && text.codesOnce}
        </p>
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
