import {
  AsyncButton,
  Avatar,
  AvatarButton,
  Button,
  Card,
  HoldButton,
  Icon,
  IconChoice,
  Sheet,
  TextField,
  useField,
} from '@tupa/controls';
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { explain, Unfinished, useAccount, useAccountContext, useLastSignedIn } from './context';
import { faces, type PersonFace } from './faces';
import type { AccountUser } from './index';
import { accountMessages } from './messages';
import { lookOf } from './look';
import { CropPhoto, usePicture } from './photo';
import { preferences } from './preferences';
import { usePreferences } from './use-preferences';

const useLook = (user: AccountUser | undefined) => {
  const chosen = usePreferences().face;
  const { face, tint } = lookOf(user?.id, chosen);
  return { photo: chosen ? undefined : user?.photo?.url, face, tint };
};

/** The same for a list of people that the signed-in person is part of. */
export const useOwnLook = () => {
  const user = useLastSignedIn(useAccount().state)?.user;
  const { isChosen } = lookOf(user?.id, usePreferences().face, user?.photo?.id);
  return { isChosen, name: user?.name, ...useLook(user) };
};

/** Gives the signed-in person another face or photo, here and in every app. */
export const useSetLook = () => {
  const { account } = useAccount();
  return async (look: { face: PersonFace } | { photo: Blob }) => {
    if ('photo' in look) await account?.setPhoto(look.photo);
    preferences.set('face', 'face' in look ? look.face : undefined);
  };
};

/** Calls `then` when the server has another look of the signed-in person than before. */
export const useLookSaved = (then: () => void) => {
  const { account } = useAccount();
  const { photo, face } = useOwnLook();
  const look = photo ?? face;
  const last = useRef<string>(undefined);
  useEffect(() => {
    const isNew = last.current !== undefined && last.current !== look;
    last.current = look;
    if (!isNew || account?.state.status !== 'signed-in') return;
    // This waits for the choice that is on its way. Without a connection both follow later.
    preferences.sync(account.client, account.state.user.id).then(then, () => {});
  }, [account, look]);
};

/** The face looks in once for each visit, not on every page. */
let hasArrived = false;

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
  const look = useLook(user);
  const [arriving] = useState(!hasArrived);
  useEffect(() => {
    hasArrived = true;
  }, []);
  // The person is not known in the first moment, and another face would flash.
  if (state.status === 'loading') return <span className="ta-avatar-room" />;
  return (
    <AvatarButton
      label={label}
      name={user?.name || name}
      arriving={arriving}
      {...look}
      {...props}
    />
  );
};

/** The face or photo, and the name. A face counts at once, the name when it is saved or the sheet closes. */
const EditPerson = ({
  user,
  onDone,
  ref,
}: {
  user: AccountUser;
  onDone: () => void;
  ref: Ref<{ save: () => Promise<boolean> }>;
}) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const look = useLook(user);
  const [problem, setProblem] = useState<string | null>(null);
  const file = usePicture();
  const field = useField(user.name, (value) => (value.trim() ? null : text.needName));
  /** Whether nothing is lost when the sheet goes now. */
  const save = async () => {
    const name = field.value.trim();
    if (!name || name === user.name || name === tried.current) return true;
    tried.current = name;
    setProblem(null);
    try {
      await account!.rename(name);
      return true;
    } catch (error) {
      setProblem(explain(error, text));
      return false;
    }
  };
  // After a failure, closing once more gives the name up.
  const tried = useRef<string>(undefined);
  useImperativeHandle(ref, () => ({ save }));
  if (file.picture)
    return (
      <>
        {file.input}
        <CropPhoto
          key={file.picture.src}
          picture={file.picture}
          onSave={(photo) => account!.setPhoto(photo)}
          onAnother={file.pick}
          onDone={() => {
            preferences.set('face', undefined);
            file.close();
          }}
        />
      </>
    );
  // A server from before photos leaves the field out.
  const hasPhotos = user.photo !== undefined;
  return (
    <form
      className="ta-task ta-person-form"
      noValidate
      onSubmit={(event) => event.preventDefault()}
    >
      {file.input}
      <Avatar name={user.name} {...look} />
      <IconChoice
        aria-label={text.face}
        items={faces.map((value) => ({ value, emoji: value, label: value }))}
        // With a photo none is chosen.
        value={look.photo ? ('' as PersonFace) : look.face}
        onValueChange={(value: PersonFace) => preferences.set('face', value)}
      />
      {hasPhotos && (
        <div>
          {user.photo && !look.photo && (
            <Button onClick={() => preferences.set('face', undefined)}>{text.usePhoto}</Button>
          )}
          <Button onClick={file.pick}>
            <Icon name="photo" />
            {user.photo ? text.anotherPhoto : text.choosePhoto}
          </Button>
          {look.photo && (
            <HoldButton
              onConfirm={() => {
                setProblem(null);
                account!.removePhoto().catch((error) => setProblem(explain(error, text)));
              }}
            >
              {text.removePhoto}
            </HoldButton>
          )}
        </div>
      )}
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
          const name = field.value.trim();
          if (name !== user.name) await account!.rename(name);
          setTimeout(onDone, 700);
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
        {problem ?? file.problem}
      </p>
    </form>
  );
};

/** The person at the window of the house, for a wall. A press opens `EditAccount`. */
export const AccountWindow = ({ onEdit }: { onEdit: () => void }) => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const look = useLook(shown?.user);
  if (!account || !shown) return null;
  const { name } = shown.user;
  return (
    <button
      type="button"
      className="ta-resident"
      data-first=""
      aria-label={text.editPerson}
      tabIndex={-1}
      onClick={onEdit}
    >
      {/* The face looks over the sill, so its lower end is out of sight. */}
      <span className="t-opening" data-opening data-may-cut="">
        <Avatar name={name} {...look} />
      </span>
      <span className="t-band" data-band>
        <span>
          {name}
          <Icon name="edit" />
        </span>
      </span>
    </button>
  );
};

/** The sheet for the face, the photo and the name. */
export const EditAccount = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const shown = useLastSignedIn(useAccount().state);
  const text = accountMessages(useAccountContext().language);
  const person = useRef<{ save: () => Promise<boolean> }>(null);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next || !person.current) return onOpenChange(next);
        // Whoever changes the name and closes the sheet meant it, like a face that they chose.
        void person.current.save().then((isSafe) => isSafe && onOpenChange(false));
      }}
      title={text.editPerson}
    >
      {open && shown && (
        <EditPerson ref={person} user={shown.user} onDone={() => onOpenChange(false)} />
      )}
    </Sheet>
  );
};

/** The person: face, name and address. Put it first on a settings page. */
export const AccountSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const look = useLook(shown?.user);
  const [open, setOpen] = useState(false);
  if (!account || !shown) return null;
  const { user } = shown;
  return (
    <Card as="section" className="ta-account" aria-label={text.account}>
      <button type="button" aria-label={text.editPerson} onClick={() => setOpen(true)}>
        <Avatar name={user.name} {...look} />
        <span>
          <strong>{user.name}</strong>
          <small>{user.email}</small>
        </span>
        <Icon name="edit" />
      </button>
      <EditAccount open={open} onOpenChange={setOpen} />
    </Card>
  );
};
