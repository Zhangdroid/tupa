import { useSheets, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { prepareFace } from '@tupa/app-web/photo';
import { useRecords } from '@tupa/app-web/records';
import { SettingsRow, SettingsSection, SettingsSheet } from '@tupa/app-web/settings';
import { AsyncButton, Button, Checkbox, SearchField, Sheet, toast } from '@tupa/controls';
import { useMemo, useRef, useState } from 'react';
import { addPeople } from '../core/actions';
import { firstChoice, photoOf, readContacts, type Contact } from '../core/contacts';
import { calendarOf } from '../core/ics';
import { isQuiet, whoIs } from '../core/model';
import { useLibrary } from './library';
import { useWords } from './words';

/** Chooses a file from the contacts of a phone, and then who of them comes in. */
export function BringButton({ children }: { children: string }) {
  const t = useTranslations('bring');
  const show = useSheets();
  const files = useRef<HTMLInputElement>(null);
  const read = async (list: File[]) => {
    const all = (await Promise.all(list.map((file) => file.text()))).flatMap(readContacts);
    if (!all.length) {
      if (list.length) toast(t('unreadable'));
      return;
    }
    all.sort((a, b) => a.name.localeCompare(b.name));
    show((sheet) => <BringSheet {...sheet} contacts={all} />);
  };
  return (
    <>
      <Button onClick={() => files.current?.click()}>{children}</Button>
      <input
        ref={files}
        type="file"
        accept=".vcf,text/vcard,text/x-vcard"
        multiple
        hidden
        onChange={(event) => {
          void read([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
    </>
  );
}

/** So many names are drawn. The search finds the others. */
const drawn = 200;

function BringSheet({ open, onClose, contacts }: OpenSheet & { contacts: readonly Contact[] }) {
  const t = useTranslations('bring');
  const store = useRecords();
  const { library, day } = useLibrary();
  const words = useWords(day);
  // Who was here when the sheet opened. Those who come in now are no reason to change it.
  const [known] = useState(
    () => new Set(contacts.filter(({ name }) => whoIs(name, library.people))),
  );
  const [chosen, setChosen] = useState<ReadonlySet<Contact>>(
    () => new Set(firstChoice(contacts, (one) => known.has(one))),
  );
  const [q, setQ] = useState('');
  const found = useMemo(() => {
    const key = q.trim().toLowerCase();
    const some = contacts.filter(({ name }) => name.toLowerCase().includes(key));
    // Those with a birthday first, because of them the app has something to say.
    return some.toSorted((a, b) => Number(Boolean(b.birthday)) - Number(Boolean(a.birthday)));
  }, [contacts, q]);
  const choose = (one: Contact, isChosen: boolean) => {
    const next = new Set(chosen);
    if (isChosen) next.add(one);
    else next.delete(one);
    setChosen(next);
  };
  const bring = async () => {
    const some = await Promise.all(
      contacts
        .filter((one) => chosen.has(one))
        .map(async (one) => {
          const picture = photoOf(one);
          return {
            ...{ name: one.name, birthday: one.birthday, phone: one.phone, email: one.email },
            // A picture that can't be read is no reason to leave the person out.
            photo: picture && (await prepareFace(picture).catch(() => undefined)),
          };
        }),
    );
    const undo = await addPeople(store, some);
    onClose();
    toast(t('done', { count: some.length }), { onUndo: () => void undo() });
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('who')}
      footer={
        <div className="a-form-actions">
          <div>
            <AsyncButton
              variant="primary"
              disabled={!chosen.size}
              action={bring}
              busy={t('busy')}
              done={t('added')}
              onError={(error) => {
                console.error(error);
                toast(t('failed'));
              }}
            >
              {t('add', { count: chosen.size })}
            </AsyncButton>
          </div>
        </div>
      }
    >
      <div className="p-bring">
        {contacts.length > 10 && (
          <SearchField label={t('search')} clearLabel={t('clear')} value={q} onValueChange={setQ} />
        )}
        <ul>
          {found.slice(0, drawn).map((one, at) => (
            <li key={`${one.name} ${at}`}>
              <Checkbox
                checked={chosen.has(one)}
                disabled={known.has(one)}
                onCheckedChange={(next) => choose(one, next)}
              >
                <b>{one.name}</b>
                <small>
                  {known.has(one) ? t('known') : one.birthday ? words.yearly(one.birthday) : ''}
                </small>
              </Checkbox>
            </li>
          ))}
        </ul>
        {!found.length && <p role="status">{t('nothing', { q: q.trim() })}</p>}
        {found.length > drawn && <p>{t('rest', { count: found.length - drawn })}</p>}
      </div>
    </Sheet>
  );
}

/** The settings of every app, a way in for contacts, and the days as a calendar. */
export function PeopleSettings(sheet: OpenSheet) {
  const t = useTranslations('bring');
  const lead = useTranslations('calendar');
  const { days } = useLibrary();
  const some = days.filter((one) => !isQuiet(one));
  const save = () => {
    const file = calendarOf(
      some,
      ({ line, people }) => {
        const names = people.map(({ name }) => name).join(', ');
        return line ? `${line.text} (${names})` : lead('birthday', { name: names });
      },
      new Date(),
    );
    const url = URL.createObjectURL(new Blob([file], { type: 'text/calendar' }));
    const link = Object.assign(document.createElement('a'), {
      ...{ href: url, download: `${lead('file')}.ics` },
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <SettingsSheet {...sheet}>
      <SettingsSection>
        <SettingsRow label={t('title')} detail={t('body')}>
          <BringButton>{t('choose')}</BringButton>
        </SettingsRow>
        {some.length > 0 && (
          <SettingsRow label={lead('title')} detail={lead('body')}>
            <Button onClick={save}>{lead('save')}</Button>
          </SettingsRow>
        )}
      </SettingsSection>
    </SettingsSheet>
  );
}
