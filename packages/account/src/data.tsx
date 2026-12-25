import { exportAccount } from '@tupa/sdk/account-archive';
import { AsyncButton, Button, HoldButton, Sheet, TextField, useField } from '@tupa/controls';
import { CloudError } from '@tupa/sdk';
import { useEffect, useRef, useState } from 'react';
import { dismissed, explain, useAccount, useAccountContext, useLastSignedIn } from './context';
import { Fold } from './fold';
import { accountMessages } from './messages';
import { Row } from './row';

/** Downloads everything as one file. The settings have it, and the page about the server. */
export const CopyOfAll = () => {
  const { account } = useAccount();
  const text = accountMessages(useAccountContext().language);
  const [problem, setProblem] = useState<string>();
  if (!account) return null;
  const download = async () => {
    setProblem(undefined);
    const now = new Date();
    const { file, missing } = await exportAccount(account.client, now);
    if (missing) setProblem(text.filesMissing(missing));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    link.download = `tupa-${day.map((part) => String(part).padStart(2, '0')).join('-')}.zip`;
    link.click();
    // Safari reads the file after the click.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  return (
    <Row label={text.copyOfAll} detail={problem ?? text.dataHint}>
      <AsyncButton
        action={download}
        busy={text.downloading}
        done={text.downloaded}
        onError={(error) => setProblem(explain(error, text))}
      >
        {text.download}
      </AsyncButton>
    </Row>
  );
};

/** A copy of everything as one file, and the way to erase it all. Part of `AccountDetails`. */
export const DataSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [open, setOpen] = useState(false);
  if (!account || !shown) return null;
  return (
    <Fold name="data" icon="parcel" lit title={text.data} summary={text.dataSummary}>
      <CopyOfAll />
      <Row label={text.deleteAccount} detail={text.deleteShort}>
        <Button
          disabled={shown.offline}
          aria-label={text.deleteAccount}
          onClick={() => setOpen(true)}
        >
          {text.deleteIt}
        </Button>
      </Row>
      <Sheet
        open={open && state.status === 'signed-in'}
        onOpenChange={setOpen}
        title={text.deleteAccount}
      >
        {open && <DeleteAccount />}
      </Sheet>
    </Fold>
  );
};

const DeleteAccount = () => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [hasPassword, setHasPassword] = useState<boolean>();
  const [isOwner, setIsOwner] = useState(false);
  const [state, setState] = useState<'idle' | 'busy'>('idle');
  const [problem, setProblem] = useState<string>();
  const password = useField('', (value) => (value ? null : text.needPassword));
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    Promise.all([account!.client.passkeys(), account!.client.account()]).then(
      ([access, user]) => {
        if (!mounted.current) return;
        setHasPassword(access.hasPassword);
        setIsOwner(user.admin);
      },
      (error) => mounted.current && setProblem(explain(error, text)),
    );
    return () => {
      mounted.current = false;
    };
  }, [account, text]);
  const erase = async () => {
    setProblem(undefined);
    if (hasPassword && !password.check()) return;
    setState('busy');
    try {
      await account!.deleteAccount(hasPassword ? password.value : undefined);
    } catch (error) {
      if (!mounted.current) return;
      setState('idle');
      if (dismissed(error)) return;
      const code = error instanceof CloudError ? error.message : '';
      if (code === 'invalid_credentials') password.setError(text.wrongPassword);
      else if (code === 'deletion_incomplete') setProblem(text.deleteUnfinished);
      else if (code === 'deletion_blocked') setProblem(text.deleteBlocked);
      else setProblem(explain(error, text));
    }
  };
  return (
    <div className="ta-task">
      <p>{text.deleteHint}</p>
      {isOwner && <p>{text.deleteOwner}</p>}
      <p>{text.deleteFirst}</p>
      {/* Most people have one, so the field is there from the first frame. */}
      {hasPassword !== false && (
        <TextField
          label={text.confirmPassword}
          type="password"
          name="password"
          autoComplete="current-password"
          {...password.props}
        />
      )}
      <HoldButton
        disabled={hasPassword === undefined || state === 'busy'}
        onConfirm={() => void erase()}
      >
        {state === 'busy' ? text.deleting : text.deleteHold}
      </HoldButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </div>
  );
};
