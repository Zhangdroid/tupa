import { CropSheet, faces, type PersonFace, useSetLook } from '@tupa/account/react';
import {
  Button,
  HoldButton,
  Icon,
  IconButton,
  IconChoice,
  SelectField,
  Sheet,
  TextField,
  toast,
} from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Face } from '@tupa/app-web/parts';
import { preparePicture } from '@tupa/app-web/photo';
import type { Payload } from '@tupa/schemas';
import { useRecords } from '@tupa/app-web/records';
import { type MemberRole, useMembers, type ZoneMember } from '@tupa/app-web/share';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { faceOf, namesIn, type PersonRecord, type TripView } from '../../core/model';

/** Who comes along, and who has joined. One tap on someone opens their name and face. */
export function PeopleSheet({
  open,
  onClose,
  trip,
  onInvite,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  onInvite: () => void;
}) {
  const t = useTranslations();
  const store = useRecords();
  const navigate = useNavigate();
  const access = useMembers(trip.zoneId);
  const { members } = access;
  const memberOf = (person: PersonRecord) => members.find(({ id }) => id === person.payload.member);
  // They joined, but did not say yet which of the people they are.
  const strangers = members.filter(
    ({ id, role }) => role !== 'owner' && !trip.people.some(({ payload }) => payload.member === id),
  );
  const change = async (member: ZoneMember, next: MemberRole | 'out') => {
    try {
      if (next !== 'out') return await access.setRole(member.id, next);
      await access.remove(member.id);
      toast(t('people.takenOut', { name: member.name }));
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const leave = async () => {
    try {
      await access.remove(access.own!.id);
      onClose();
      await navigate({ to: '/' });
      toast(t('people.left', { title: trip.title }));
      await store.sync();
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const [name, setName] = useState('');
  const add = async () => {
    const names = namesIn(name);
    if (!names.length) return;
    setName('');
    try {
      await store.write(
        trip.zoneId,
        names.map((name) => ({ kind: 'create', type: 'tupa.participant', payload: { name } })),
      );
    } catch {
      setName(name);
      toast(t('common.saveFailed'));
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('form.people')}
      {...(trip.owner
        ? {}
        : {
            footer: (
              <Button variant="primary" onClick={onInvite}>
                <Icon name="person-add" />
                {t('people.invite')}
              </Button>
            ),
          })}
    >
      <div className="people">
        {trip.people.map((person, index) => (
          <Person
            key={person.id}
            trip={trip}
            person={person}
            index={index}
            member={memberOf(person)}
            // Without a connection nobody knows who is still in it.
            isOut={access.isKnown && !!person.payload.member && !memberOf(person)}
            {...(trip.owner ? {} : { onAccess: change })}
          />
        ))}
        {strangers.map((member) => (
          <div key={member.id} className="people-one">
            <Face name={member.name} index={trip.people.length} />
            <span className="people-stranger">
              <b>{member.name}</b>
              {/* Whoever only looks is never asked. */}
              <small>{t(member.role === 'view' ? 'people.joinedView' : 'people.waiting')}</small>
            </span>
            {!trip.owner && <Access member={member} onChange={change} />}
          </div>
        ))}
        {!trip.readOnly && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <span className="people-new" aria-hidden="true">
              <Icon name="person-add" />
            </span>
            <TextField
              label={t('form.addPerson')}
              value={name}
              maxLength={80}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(event) => setName(event.target.value)}
            />
            <IconButton type="submit" icon="plus" label={t('common.add')} disabled={!name.trim()} />
          </form>
        )}
        {trip.owner && access.own && (
          <HoldButton onConfirm={() => void leave()}>{t('people.leave')}</HoldButton>
        )}
      </div>
    </Sheet>
  );
}

type ChangeAccess = (member: ZoneMember, next: MemberRole | 'out') => Promise<void>;

/** What someone who joined may do. Only the owner of the trip decides it. */
function Access({ member, onChange }: { member: ZoneMember; onChange: ChangeAccess }) {
  const t = useTranslations();
  return (
    <div className="people-access">
      <SelectField
        label={t('people.access', { name: member.name })}
        value={member.role}
        onValueChange={(next) => void onChange(member, next as MemberRole | 'out')}
        items={[
          { value: 'edit', label: t('invite.edit') },
          { value: 'view', label: t('invite.view') },
          { value: 'out', label: t('people.takeOut') },
        ]}
      />
    </div>
  );
}

function Person({
  trip,
  person,
  index,
  member,
  isOut,
  onAccess,
}: {
  trip: TripView;
  person: PersonRecord;
  index: number;
  /** Their account, once they joined. */
  member: ZoneMember | undefined;
  /** They joined once, and were taken out or left. */
  isOut: boolean;
  onAccess?: ChangeAccess;
}) {
  const t = useTranslations();
  const store = useRecords();
  const [name, setName] = useState(person.payload.name);
  const [open, setOpen] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  /** Chosen, but not cut out yet. */
  const [photo, setPhoto] = useState<Blob>();
  const expenses = trip.purchases.filter(({ payload: { purchase } }) =>
    [purchase.payer, ...(purchase.payers ?? []), ...purchase.shares].some(
      (one) => (typeof one === 'object' ? one.participant : one) === person.id,
    ),
  ).length;
  const rename = async () => {
    const next = name.trim();
    if (!next) return setName(person.payload.name);
    if (next === person.payload.name) return;
    try {
      await store.write(trip.zoneId, [{ kind: 'update', id: person.id, patch: { name: next } }]);
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const remove = async () => {
    await store.write(trip.zoneId, [{ kind: 'remove', id: person.id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id: person.id }]),
    });
  };
  const mine = person.id === trip.me?.id;
  const setOwnLook = useSetLook();
  const save = (write: { patch: Payload; unset?: string[]; file?: Blob }) =>
    store.write(trip.zoneId, [{ kind: 'update', id: person.id, ...write }]);
  const look = async (write: { patch: Payload; unset?: string[] }) => {
    try {
      await save(write);
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const { emoji, assetId } = person.payload;
  const takePhoto = async (file: File | undefined) => {
    if (!file) return;
    const picture = await preparePicture(file).catch(() => toast(t('photo.unreadable')));
    if (picture) setPhoto(picture.file);
  };
  const standing = mine
    ? t(trip.owner ? 'people.you' : 'people.owner')
    : member
      ? t(
          member.role === 'owner'
            ? 'people.owner'
            : member.role === 'edit'
              ? 'people.joined'
              : 'people.joinedView',
        )
      : t(isOut ? 'people.tookOut' : 'people.notJoined');
  const words = (
    <>
      <Face {...faceOf(person)} index={index} />
      <span>
        <b>{person.payload.name}</b>
        <small>{standing}</small>
      </span>
    </>
  );
  if (trip.readOnly) return <div className="people-one">{words}</div>;
  return (
    <>
      <button
        type="button"
        className="people-one"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {words}
        <Icon name="down" />
      </button>
      {open && (
        <div className="people-look arrive">
          <TextField
            label={t('people.name')}
            value={name}
            maxLength={80}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => setName(event.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing)
                event.currentTarget.blur();
            }}
          />
          <IconChoice
            aria-label={t('people.face', { name })}
            items={faces.map((value) => ({ value, emoji: value, label: value }))}
            value={(emoji ?? '') as PersonFace}
            onValueChange={(face) => {
              void look({ patch: { emoji: face }, ...(assetId ? { unset: ['assetId'] } : {}) });
              if (mine) void setOwnLook({ face });
            }}
          />
          {member && member.role !== 'owner' && onAccess && (
            <Access member={member} onChange={onAccess} />
          )}
          <div className="people-actions">
            <Button onClick={() => files.current?.click()}>
              <Icon name="photo" />
              {t('photo.choose')}
            </Button>
            {/* An expense needs its people, and a trip needs one. */}
            {!member && !expenses && trip.people.length > 1 && (
              <Button onClick={() => void remove()}>{t('form.remove', { name })}</Button>
            )}
          </div>
          {!member && expenses > 0 && !mine && <p className="hint">{t('people.kept')}</p>}
          <input
            ref={files}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              void takePhoto(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <CropSheet
            title={person.payload.name}
            photo={photo}
            onSave={async (file) => {
              await save({ patch: {}, file, ...(emoji ? { unset: ['emoji'] } : {}) });
              // Without a connection the server brings it to the account later.
              if (mine) setOwnLook({ photo: file }).catch(() => {});
            }}
            onAnother={() => files.current?.click()}
            onClose={() => setPhoto(undefined)}
          />
        </div>
      )}
    </>
  );
}
