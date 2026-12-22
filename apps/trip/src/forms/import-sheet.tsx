import { useOwnLook } from '@tupa/account/react';
import { FormSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useNavigate } from '@tanstack/react-router';
import { Button, Icon, SelectField, Sheet, toast } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { useFormats } from '../app/format';
import { kindIcons } from '../app/kinds';
import { useTrip, useTrips } from '../app/trips';
import {
  addExpenses,
  addStops,
  bringTrip,
  type LinkContent,
  LinkError,
  type LinkProblem,
  readLink,
  suggestTrip,
} from '../core/link';

/** The first plans or expenses are enough to recognize what is in a link. */
const ROWS = 6;

/** What an assistant or a friend put into a link. Nothing is saved before the person says so. */
export function ImportSheet({
  open,
  onClose,
  link,
}: {
  open: boolean;
  onClose: () => void;
  link: string;
}) {
  const t = useTranslations('import');
  const [content, setContent] = useState<LinkContent | LinkProblem>();
  useEffect(() => {
    let current = true;
    readLink(link).then(
      (found) => current && setContent(found),
      (error) => current && setContent(error instanceof LinkError ? error.problem : 'damaged'),
    );
    return () => {
      current = false;
    };
  }, [link]);
  if (!content) return null;
  if (typeof content === 'object')
    return <Contents open={open} onClose={onClose} content={content} />;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('sorry')}
      footer={<Button onClick={onClose}>{t('close')}</Button>}
    >
      <p>{t(content)}</p>
    </Sheet>
  );
}

function Contents({
  open,
  onClose,
  content,
}: {
  open: boolean;
  onClose: () => void;
  content: LinkContent;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const store = useRecords();
  const navigate = useNavigate();
  const { name: own } = useOwnLook();
  const trips = useTrips().filter(({ readOnly }) => !readOnly);
  const [chosen, setChosen] = useState(
    () => (content.type === 'trip' ? undefined : suggestTrip(trips, content.hint))?.record.id ?? '',
  );
  const trip = useTrip(chosen || undefined);

  const save = async () => {
    let id = chosen;
    if (content.type === 'trip') {
      ({ id } = await bringTrip(store, content, { name: t('form.me'), known: own }));
      toast(t('import.made', { title: content.title }));
    } else {
      if (!trip) return false;
      const count =
        content.type === 'add'
          ? await addStops(store, trip, content.stops)
          : await addExpenses(store, trip, content.expenses, own);
      toast(t(count ? 'import.added' : 'import.known', { count }));
    }
    void navigate({
      to: '/$tripId',
      params: { tripId: id },
      search: { view: content.type === 'expenses' ? 'money' : 'plan' },
    });
    return true;
  };

  const rows =
    content.type === 'expenses'
      ? content.expenses.map(({ title, minor, currency, day }) => ({
          title,
          icon: 'receipt' as const,
          facts: [day && formats.day(day), formats.money(minor, currency)],
        }))
      : content.stops.map(({ title, kind, day, time, place }) => ({
          title,
          icon: kindIcons[kind],
          facts: [
            day ? formats.day(day) : t('import.idea'),
            time && formats.time(time),
            place !== title && place,
          ],
        }));
  const facts =
    content.type === 'trip'
      ? [
          content.start && content.end
            ? formats.range(content.start, content.end)
            : t('import.noDates'),
          content.people.length > 0 && content.people.join(formats.comma),
        ]
      : [];
  const nowhere = content.type !== 'trip' && !trips.length;
  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={
        content.type === 'trip'
          ? content.title
          : t(content.type === 'add' ? 'import.plans' : 'import.expenses', { count: rows.length })
      }
      onSave={save}
      saveLabel={t(content.type === 'trip' ? 'import.addTrip' : 'common.add')}
      {...(nowhere ? { locked: t('import.nowhere') } : {})}
    >
      {facts.length > 0 && <p className="a-form-note">{facts.filter(Boolean).join(' · ')}</p>}
      {content.type !== 'trip' && !nowhere && (
        <SelectField
          label={t('import.into')}
          value={chosen}
          onValueChange={setChosen}
          items={trips.map(({ record, title }) => ({ value: record.id, label: title }))}
        />
      )}
      <ul className="import">
        {rows.slice(0, ROWS).map((row, index) => (
          <li key={index}>
            <Icon name={row.icon} />
            <span>
              <b>{row.title}</b>
              <small>{row.facts.filter(Boolean).join(' · ')}</small>
            </span>
          </li>
        ))}
      </ul>
      {rows.length > ROWS && (
        <p className="a-form-note">{t('import.more', { count: rows.length - ROWS })}</p>
      )}
    </FormSheet>
  );
}
