import { CropSheet } from '@tupa/account/react';
import { Choices, FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { preparePicture, useFile } from '@tupa/app-web/photo';
import { useRecords } from '@tupa/app-web/records';
import { useDestinations, type Place } from '@tupa/app-web/world';
import {
  Checkbox,
  Icon,
  IconChoice,
  SuggestField,
  TextField,
  toast,
  useField,
} from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { addPerson, changePerson, longest, moveTasks, type PersonInput } from '../core/actions';
import { firstDay, nextTime, type Yearly } from '../core/calendar';
import { whoIs, type Person } from '../core/model';
import { useLibrary } from './library';
import { useWords } from './words';
import { useYearly, YearlyField } from './yearly-field';

const faces = ['👩', '👨', '👧', '👦', '👶', '👵', '👴', '🐱', '🐶', '🦊', '🐻', '🌻'];

/** One form for someone new and for someone who is there. Only the name is needed. */
export function PersonForm({
  person,
  first,
  onDelete,
  onAdded,
  ...sheet
}: OpenSheet & {
  person?: Person;
  /** What is known already, such as the name in a trip. */
  first?: { name: string; emoji?: string | undefined };
  onDelete?: () => void;
  onAdded?: (id: string) => void;
}) {
  const t = useTranslations();
  const store = useRecords();
  const { library, day } = useLibrary();
  const words = useWords(day);
  const name = useField(person?.name ?? first?.name ?? '', (value) =>
    value.trim() ? null : t('error.name'),
  );
  const birthday = useYearly(person?.birthday);
  const [relationship, setRelationship] = useState(person?.relationship ?? '');
  const [emoji, setEmoji] = useState(person?.emoji ?? first?.emoji);
  const [photo, setPhoto] = useState<{ file: Blob; url: string }>();
  /** Chosen, but not cut out yet. */
  const [uncut, setUncut] = useState<Blob>();
  const [withoutPhoto, setWithoutPhoto] = useState(false);
  const kept = useFile(person?.zoneId, withoutPhoto ? undefined : person?.assetId);
  const [place, setPlace] = useState<Place | undefined>(person?.livesIn);
  const [placeText, setPlaceText] = useState(person?.livesIn?.name ?? '');
  const { items: places, busy } = useDestinations(placeText === place?.name ? '' : placeText);
  const [phone, setPhone] = useState(person?.phone ?? '');
  const [email, setEmail] = useState(person?.email ?? '');
  const [aliases, setAliases] = useState(person?.aliases.join(', ') ?? '');
  const [remembered, setRemembered] = useState(person?.remembered ?? false);
  const [isWhole, setWhole] = useState(Boolean(person));
  const files = useRef<HTMLInputElement>(null);
  const url = photo?.url;
  useEffect(() => {
    if (url) return () => URL.revokeObjectURL(url);
  }, [url]);

  const same = !person && whoIs(name.value, library.people);
  const isDouble = same && same.name.toLowerCase() === name.value.trim().toLowerCase();

  const take = async (file: File | undefined) => {
    if (!file) return;
    try {
      setUncut((await preparePicture(file)).file);
    } catch {
      toast(t('photo.unreadable'));
    }
  };
  const save = async () => {
    const isNamed = name.check();
    if (!birthday.check() || !isNamed) return false;
    const input: PersonInput = {
      ...{ name: name.value, relationship, phone, email, remembered, emoji, withoutPhoto },
      birthday: birthday.value,
      // A place that was only typed still says where they live.
      livesIn: placeText.trim()
        ? place?.name === placeText
          ? place
          : { name: placeText.trim() }
        : undefined,
      aliases: aliases
        .split(/[,，、]/)
        .map((one) => one.trim())
        .filter(Boolean),
      photo: photo?.file,
    };
    if (person) {
      await changePerson(store, person, input);
      await moveTasks(store, library, person.id, day);
      return true;
    }
    const id = await addPerson(store, input);
    toast([t('common.saved'), name.value.trim()].join(' · '));
    onAdded?.(id);
    return true;
  };

  /** What the day leads to, so that a wrong one is noticed at once. */
  const follows = (yearly: Yearly) => {
    const next = nextTime(yearly, day);
    const born = yearly.lunar && firstDay(yearly);
    return [
      next.years && !remembered
        ? t('birthday.turns', { years: next.years, when: words.when(next.day) })
        : t('birthday.next', { day: words.date(next.day) }),
      ...(born ? [t('birthday.born', { day: words.long(born) })] : []),
    ].join(' ');
  };

  return (
    <FormSheet
      {...sheet}
      title={t(person ? 'form.edit' : 'form.new')}
      onSave={save}
      {...(onDelete && {
        onDelete: () => {
          sheet.onClose();
          onDelete();
        },
      })}
    >
      <TextField
        {...name.props}
        label={t('form.name')}
        example={t('form.nameExample')}
        maxLength={longest.name}
        autoComplete="off"
      />
      {isDouble && <p className="a-form-note">{t('form.double', { name: same.name })}</p>}
      <YearlyField label={t('form.birthday')} field={birthday} isWhole={isWhole}>
        {birthday.value && follows(birthday.value)}
      </YearlyField>
      <TextField
        label={t('form.relationship')}
        example={t('form.relationshipExample')}
        maxLength={80}
        autoComplete="off"
        value={relationship}
        onChange={(event) => setRelationship(event.target.value)}
      />
      <CropSheet
        title={name.value.trim() || t('form.new')}
        photo={uncut}
        onSave={async (face) => setPhoto({ file: face, url: URL.createObjectURL(face) })}
        onAnother={() => files.current?.click()}
        onClose={() => setUncut(undefined)}
      />
      <Choices label={t('form.face')}>
        <div className="p-face-choice">
          <button
            type="button"
            className="p-own-photo"
            aria-label={t(url || kept ? 'form.withoutPhoto' : 'photo.choose')}
            onClick={() => {
              if (!url && !kept) return files.current?.click();
              setPhoto(undefined);
              setWithoutPhoto(true);
            }}
          >
            {url || kept ? <img src={url ?? kept} alt="" /> : <Icon name="camera" />}
            {(url || kept) && <Icon name="close" />}
          </button>
          <input
            ref={files}
            type="file"
            accept="image/*,.heic"
            hidden
            onChange={(event) => {
              void take(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <IconChoice
            aria-label={t('form.face')}
            value={url || kept ? '' : (emoji ?? '')}
            items={[...new Set([...(emoji ? [emoji] : []), ...faces])]
              .slice(0, 12)
              .map((face) => ({ value: face, label: face, emoji: face }))}
            onValueChange={(face) => {
              setEmoji(face);
              setPhoto(undefined);
              setWithoutPhoto(true);
            }}
          />
        </div>
      </Choices>
      {isWhole ? (
        <>
          <SuggestField
            label={t('form.livesIn')}
            example={t('form.livesInExample')}
            value={placeText}
            onValueChange={setPlaceText}
            items={places.map((one, at) => ({
              ...{ id: String(at), title: one.name },
              ...(one.detail && { detail: one.detail }),
            }))}
            busy={busy}
            onPick={({ id }) => {
              const found = places[Number(id)]!;
              setPlace(found);
              setPlaceText(found.name);
            }}
          />
          <TextField
            label={t('form.phone')}
            type="tel"
            autoComplete="off"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <TextField
            label={t('form.email')}
            type="email"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <TextField
            label={t('form.aliases')}
            example={t('form.aliasesExample')}
            autoComplete="off"
            value={aliases}
            onChange={(event) => setAliases(event.target.value)}
          />
          <Checkbox checked={remembered} onCheckedChange={setRemembered}>
            {t('form.remembered')}
          </Checkbox>
        </>
      ) : (
        <button type="button" className="p-fold" onClick={() => setWhole(true)}>
          {t('common.more')}
          <Icon name="down" />
        </button>
      )}
    </FormSheet>
  );
}
