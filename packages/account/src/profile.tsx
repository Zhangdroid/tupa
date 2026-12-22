import {
  AsyncButton,
  Avatar,
  AvatarButton,
  Button,
  Card,
  HoldButton,
  Sheet,
  TextField,
  useField,
} from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { explain, Unfinished, useAccount, useAccountContext, useLastSignedIn } from './context';
import { accountMessages } from './messages';
import { PhotoTask } from './photo';

/** The signed-in person, at the top right of every app. It opens the settings. */
export const AccountAvatar = ({
  label,
  name,
  ...props
}: {
  /** What it opens, such as "Settings". */
  label: string;
  /** Stands in while nobody is signed in. */
  name?: string;
  href?: string;
  onClick?: () => void;
}) => {
  const { state } = useAccount();
  const user = useLastSignedIn(state)?.user;
  return (
    <AvatarButton label={label} name={user?.name || name} photo={user?.photo?.url} {...props} />
  );
};

const Rename = ({ name, onDone }: { name: string; onDone: () => void }) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useField(name, (value) => (value.trim() ? null : text.needName));
  return (
    <form className="ta-task" noValidate onSubmit={(event) => event.preventDefault()}>
      <TextField
        label={text.name}
        name="name"
        autoComplete="name"
        maxLength={100}
        {...field.props}
      />
      <AsyncButton
        type="submit"
        variant="primary"
        action={async () => {
          setProblem(null);
          if (!field.check()) throw new Unfinished();
          await account!.rename(field.value.trim());
          setTimeout(onDone, 900);
        }}
        onError={(error) => {
          if (!(error instanceof Unfinished)) setProblem(explain(error, text));
        }}
        busy={text.saving}
        done={text.savedName}
      >
        {text.save}
      </AsyncButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </form>
  );
};

/** The person: photo, name, server and signing out. Put it first on a settings page. */
export const AccountSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [failed, setFailed] = useState(false);
  const [task, setTask] = useState<'name' | 'photo'>('name');
  const [open, setOpen] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!account || !shown) return null;
  const { user, offline } = shown;
  const start = (next: typeof task) => {
    setTask(next);
    setOpen(true);
  };
  const close = () => setOpen(false);
  // A server from before photos leaves the field out.
  const hasPhotos = user.photo !== undefined;
  return (
    <Card as="section" className="ta-account" aria-label={text.account}>
      <header>
        <Avatar name={user.name} photo={user.photo?.url} />
        <div>
          <h2 className="t-heading">{user.name}</h2>
          <p>{user.email}</p>
          <p>{new URL(account.origin).host}</p>
        </div>
      </header>
      <div>
        {hasPhotos && (
          <Button disabled={offline} onClick={() => start('photo')}>
            {user.photo ? text.changePhoto : text.addPhoto}
          </Button>
        )}
        <Button disabled={offline} onClick={() => start('name')}>
          {text.changeName}
        </Button>
      </div>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={task === 'name' ? text.changeName : text.photo}
      >
        {open &&
          (task === 'name' ? (
            <Rename name={user.name} onDone={close} />
          ) : (
            <PhotoTask user={user} onDone={close} />
          ))}
      </Sheet>
      <div className="ta-sign-out">
        <HoldButton
          icon="close"
          onConfirm={() => {
            setFailed(false);
            account.signOut().catch(() => mounted.current && setFailed(true));
          }}
        >
          {text.signOut}
        </HoldButton>
        <p role="status">
          {failed ? text.signOutFailed : offline ? text.offline : text.signOutHint}
        </p>
      </div>
    </Card>
  );
};
