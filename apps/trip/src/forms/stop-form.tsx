import { Chip, Menu, TextArea, TextField, toast, useField } from '@tupa/controls';
import { Choices, FieldPair, FormSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useState } from 'react';
import { useFormats } from '../app/format';
import { saveStop } from '../core/actions';
import { kindOf, stopKinds, type IdeaRecord, type StopRecord, type TripView } from '../core/model';
import { addDays, daysBetween } from '../core/time';

/** One form for plans and ideas. An idea is a plan whose day is still open. */
export function StopForm({
  open,
  onClose,
  trip,
  day: suggested,
  stop,
  idea,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  day?: string | undefined;
  stop?: StopRecord;
  idea?: IdeaRecord;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const store = useRecords();
  const before = stop?.payload;
  const placed = stop && trip.days.flatMap(({ stops }) => stops).find((s) => s.record.id === stop.id);

  const what = useField(before?.title ?? idea?.payload.name ?? '', (value) =>
    value.trim() ? null : t('error.what'),
  );
  const [kind, setKind] = useState(kindOf(before?.itineraryV1.kind ?? idea?.payload.kind));
  const [day, setDay] = useState(placed?.day ?? suggested ?? '');
  const [time, setTime] = useState(stop && !before?.anytime ? formats.start(stop) : '');
  const [endTime, setEndTime] = useState((stop && formats.end(stop)) ?? '');
  const [nights, setNights] = useState(
    placed?.endDay ? Math.max(1, daysBetween(placed.day, placed.endDay)) : 1,
  );
  const [place, setPlace] = useState(before?.itineraryV1.place ?? '');
  const [notes, setNotes] = useState(before?.itineraryV1.notes ?? idea?.payload.notes ?? '');

  const days = trip.days.map((item) => item.day);
  const label = (value: string) => `${formats.day(value)}　${formats.weekday(value)}`;
  const stay = kind === 'stay';
  const lastDay = days.at(-1);
  const leaving = day
    ? [...new Set([...(lastDay && lastDay > day ? days.filter((d) => d > day) : []), addDays(day, nights)])].sort()
    : [];

  const save = async () => {
    if (!what.check()) return false;
    // A plan that lasts longer than a day keeps its length. A shorter one ends on the next time the
    // clock shows its end, which `saveStop` works out.
    const long = placed?.endDay && daysBetween(placed.day, placed.endDay) > 1;
    await saveStop(
      store,
      trip,
      {
        title: what.value,
        kind,
        day: day || undefined,
        time: time || (stay && day ? '15:00' : undefined),
        endTime: endTime || (stay && day ? '11:00' : undefined),
        endDay: day && (stay || long) ? addDays(day, nights) : undefined,
        place,
        notes,
      },
      { ...(stop ? { stop } : {}), ...(idea ? { idea } : {}) },
    );
    return true;
  };
  const existing = stop ?? idea;
  const remove = async (id: string) => {
    onClose();
    await store.write(trip.zoneId, [{ kind: 'remove', id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id }]),
    });
  };
  const heading = existing
    ? stop || suggested
      ? 'form.editStop'
      : 'form.editIdea'
    : suggested
      ? 'form.newStop'
      : 'form.newIdea';

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={t(heading)}
      onSave={save}
      {...(existing ? { onDelete: () => void remove(existing.id) } : {})}
    >
      <TextField
        label={t('form.what')}
        example={t('form.whatExample')}
        autoComplete="off"
        maxLength={300}
        {...what.props}
      />
      <Choices label={t('form.kind')}>
        {stopKinds.map((name) => (
          <Chip key={name} pressed={kind === name} onPressedChange={() => setKind(name)}>
            {t(`kind.${name}`)}
          </Chip>
        ))}
      </Choices>
      {days.length > 0 && (
        <div className="a-setting-line">
          <span>{t('form.when')}</span>
          <Menu
            aria-label={t('form.when')}
            value={day}
            onValueChange={setDay}
            items={[
              { value: '', label: t('form.someday') },
              ...days.map((value) => ({ value, label: label(value) })),
            ]}
          />
        </div>
      )}
      {day && stay && (
        <div className="a-setting-line">
          <span>{t('form.leave')}</span>
          <Menu
            aria-label={t('form.leave')}
            value={addDays(day, nights)}
            onValueChange={(value) => setNights(daysBetween(day, value))}
            items={leaving.map((value) => ({ value, label: label(value) }))}
          />
        </div>
      )}
      {day && (
        <FieldPair>
          <TextField
            label={t('form.time')}
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
          <TextField
            label={t('form.endTime')}
            type="time"
            value={endTime}
            onChange={(event) => setEndTime(event.target.value)}
          />
        </FieldPair>
      )}
      <TextField
        label={t('form.place')}
        value={place}
        maxLength={300}
        autoComplete="off"
        onChange={(event) => setPlace(event.target.value)}
      />
      <TextArea
        label={t('form.notes')}
        value={notes}
        rows={2}
        maxLength={4000}
        onChange={(event) => setNotes(event.target.value)}
      />
    </FormSheet>
  );
}
