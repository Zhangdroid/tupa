import type { ServerPerson } from '@tupa/schemas/people';
import { CloudError } from '@tupa/sdk';
import { Avatar, Button, HoldButton, IconButton, Sheet, TextField, useField } from '@tupa/controls';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { dismissed, explain, useAccount, useAccountContext, useLastSignedIn } from './context';
import { faces, firstFace, type PersonFace, tintOf } from './faces';
import { Fold } from './fold';
import { accountMessages } from './messages';
import { useRegion } from './use-preferences';

/** A long list hides what matters. The newest come first. */
const few = 5;

/** Such as "14 MB". The units are the ones people know from their files. */
export function fileSize(bytes: number, language: string) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
  // What would round up to 1000 is written in the next unit.
  let step = 0;
  while (step < units.length - 1 && bytes / 1000 ** step >= 999.5) step++;
  const size = bytes / 1000 ** step;
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit: units[step]!,
    maximumFractionDigits: size < 10 && step > 1 ? 1 : 0,
  }).format(size);
}

/** “Kyoto” and “Lisbon”. */
function namesOf(zones: readonly { title: string | null }[], language: string) {
  const { quoted } = accountMessages(language);
  const titles = zones.flatMap(({ title }) => (title ? [quoted(title)] : []));
  if (!titles.length) return undefined;
  return new Intl.ListFormat(language, { type: 'conjunction' }).format(titles);
}

/** Who has an account here, for the one who runs the server. Part of `AccountDetails`. */
export const PeopleSection = () => {
  const { account, state } = useAccount();
  const { language } = useAccountContext();
  const shown = useLastSignedIn(state);
  const text = accountMessages(language);
  const [people, setPeople] = useState<ServerPerson[] | null>(null);
  const [all, setAll] = useState(false);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState<ServerPerson | null>(null);
  const [open, setOpen] = useState(false);
  const online = state.status === 'signed-in' && !state.offline;
  const isAdmin = shown?.user.admin ?? false;
  useEffect(() => {
    if (!account || !online || !isAdmin) return;
    let current = true;
    account.client.people().then(
      ({ items }) => {
        if (!current) return;
        setPeople(items);
        setFailed(false);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [account, online, isAdmin]);
  if (!account || !shown || !isAdmin) return null;
  const others = people?.filter(({ id }) => id !== shown.user.id);
  const count = people?.length ?? 0;
  return (
    <Fold
      name="people"
      count={count}
      icon="person"
      lit={count > 1}
      title={text.people}
      summary={people ? (count > 1 ? text.peopleCount(count) : text.onlyYou) : ' '}
    >
      <p className="ta-hint" role="status">
        {failed ? text.failed : others?.length === 0 ? text.peopleNone : text.peopleHint}
      </p>
      <ul>
        {(all ? others : others?.slice(0, few))?.map((person) => (
          <li key={person.id}>
            <Person person={person}>
              <IconButton
                icon="trash"
                label={text.removeSomeone(person.name)}
                disabled={!online}
                onClick={() => {
                  setLeaving(person);
                  setOpen(true);
                }}
              />
            </Person>
          </li>
        ))}
      </ul>
      {!all && others && others.length > few && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          {text.showDevices(others.length - few)}
        </Button>
      )}
      <Sheet
        open={open && state.status === 'signed-in'}
        onOpenChange={setOpen}
        title={leaving ? text.removeSomeone(leaving.name) : text.remove}
      >
        {open && leaving && (
          <RemovePerson
            person={leaving}
            onRemoved={() => {
              setPeople((list) => list?.filter(({ id }) => id !== leaving.id) ?? null);
              setOpen(false);
            }}
            onUnfinished={() =>
              setPeople(
                (list) =>
                  list?.map((one) => (one.id === leaving.id ? { ...one, leaving: true } : one)) ??
                  null,
              )
            }
          />
        )}
      </Sheet>
    </Fold>
  );
};

const Person = ({ person, children }: { person: ServerPerson; children: ReactNode }) => {
  const { language } = useAccountContext();
  const text = accountMessages(language);
  const region = useRegion(language);
  const then = new Date(person.createdAt);
  const thisYear = then.getFullYear() === new Date().getFullYear();
  const date = new Intl.DateTimeFormat(
    region,
    thisYear ? { month: 'short', day: 'numeric' } : { dateStyle: 'medium' },
  ).format(then);
  const at = person.email.indexOf('@') + 1;
  const title = person.zones.find(({ id }) => id === person.through)?.title;
  // The invitation names the only one already.
  const open = title && person.zones.length === 1 ? undefined : namesOf(person.zones, language);
  return (
    <div className="ta-someone">
      <Face person={person} />
      <div>
        {person.name}
        {/* A long address breaks after the @ rather than inside a word. */}
        <small>
          {person.email.slice(0, at)}
          <wbr />
          {person.email.slice(at)}
        </small>
      </div>
      {children}
      <div className="ta-facts">
        <small>{title ? text.joinedThrough(title, date) : text.joined(date)}</small>
        {open && <small>{text.canOpen(open)}</small>}
        <small>
          {person.leaving
            ? text.removeHalf
            : person.bytes
              ? text.filesOf(fileSize(person.bytes, region))
              : text.noFiles}
        </small>
      </div>
    </div>
  );
};

/** The face they chose, else their photo, else a face of their own. */
const Face = ({ person: { id, name, photo, face } }: { person: ServerPerson }) => {
  const { account } = useAccount();
  const [url, setUrl] = useState<string>();
  const chosen = faces.find((one) => one === face);
  const wanted = chosen ? null : photo;
  useEffect(() => {
    if (!account || !wanted) return;
    let made: string | undefined;
    let current = true;
    account.client.personPhoto(id).then(
      (picture) => {
        if (current) setUrl((made = URL.createObjectURL(picture)));
      },
      () => {},
    );
    return () => {
      current = false;
      if (made) URL.revokeObjectURL(made);
      setUrl(undefined);
    };
  }, [account, id, wanted]);
  const shown: PersonFace = chosen ?? firstFace(id);
  // A photo keeps its place empty, because another face would flash.
  if (wanted && !url) return <span className="ta-avatar-room" />;
  return <Avatar name={name} photo={url} face={shown} tint={tintOf(shown)} />;
};

const RemovePerson = ({
  person,
  onRemoved,
  onUnfinished,
}: {
  person: ServerPerson;
  onRemoved: () => void;
  onUnfinished: () => void;
}) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const region = useRegion(language);
  const [hasPassword, setHasPassword] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const password = useField('', (value) => (value ? null : text.needPassword));
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    account!.client.passkeys().then(
      (access) => mounted.current && setHasPassword(access.hasPassword),
      (error) => mounted.current && setProblem(explain(error, text)),
    );
    return () => {
      mounted.current = false;
    };
  }, [account, text]);
  const remove = async () => {
    setProblem(undefined);
    if (hasPassword && !password.check()) return;
    setBusy(true);
    try {
      await account!.removePerson(person.id, hasPassword ? password.value : undefined);
      onRemoved();
    } catch (error) {
      const code = error instanceof CloudError ? error.message : '';
      // Someone removed on another device is gone, which is what was asked for.
      if (code === 'person_not_found') return onRemoved();
      if (code === 'deletion_incomplete' || code === 'deletion_blocked') onUnfinished();
      if (!mounted.current) return;
      setBusy(false);
      if (dismissed(error)) return;
      if (code === 'invalid_credentials') password.setError(text.wrongPassword);
      else if (code === 'deletion_incomplete') setProblem(text.deleteUnfinished);
      else if (code === 'deletion_blocked') setProblem(text.removeBlocked);
      else setProblem(explain(error, text));
    }
  };
  const left = namesOf(person.zones, language) ?? text.yourThings;
  const lost = namesOf(person.losing, language);
  return (
    <div className="ta-task">
      <p>{text.removeErases(person.name, person.bytes ? fileSize(person.bytes, region) : null)}</p>
      {person.sharing > 0 && <p>{text.removeShared(person.sharing)}</p>}
      {lost && <p>{text.removeLoses(lost)}</p>}
      {person.zones.length > 0 && <p>{text.removeStays(left)}</p>}
      <p>{text.removeLinks}</p>
      <p>{text.removeFirst}</p>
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
      <HoldButton disabled={hasPassword === undefined || busy} onConfirm={() => void remove()}>
        {busy ? text.removing : text.removeHold}
      </HoldButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </div>
  );
};
