import { FieldPair, FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { deviceZone, today } from '@tupa/app-web/time';
import { useDestinations, type Place } from '@tupa/app-web/world';
import { DateField, SuggestField, TextField, TimeField } from '@tupa/controls';
import { useMemo, useState } from 'react';
import { savePhoto } from '../core/actions';
import type { Photo } from '../core/model';
import { useLibrary } from './library';

export function EditSheet({ photo, ...sheet }: OpenSheet & { photo: Photo }) {
  const t = useTranslations('form');
  const region = useRegion();
  const store = useRecords();
  const { placeOf } = useLibrary();
  const [caption, setCaption] = useState(photo.caption);
  const [day, setDay] = useState(photo.takenAt ? photo.day : '');
  const [time, setTime] = useState(photo.time);
  const [before] = useState(() => placeOf(photo) ?? '');
  const [text, setText] = useState(before);
  const [picked, setPicked] = useState<Place>();
  const isNew = text.trim() !== before;
  const found = useDestinations(isNew && !picked ? text : '');
  const items = useMemo(
    () =>
      found.items.map((place, at) => ({
        id: String(at),
        title: place.name,
        ...(place.detail ? { detail: place.detail } : {}),
      })),
    [found.items],
  );

  const save = async () => {
    // Someone who types a name and goes on means the first place of that name.
    const chosen = isNew && text.trim() ? (picked ?? found.items[0]) : undefined;
    const isPlaced = chosen?.latitude !== undefined && chosen.longitude !== undefined;
    const place = isPlaced
      ? { latitude: chosen.latitude!, longitude: chosen.longitude!, timeZone: chosen.timeZone }
      : isNew && !text.trim()
        ? null
        : undefined;
    await savePhoto(store, photo, { caption, day: day || photo.day, time, place }, deviceZone());
  };

  return (
    <FormSheet {...sheet} title={t('edit')} onSave={save}>
      <TextField
        label={t('caption')}
        example={t('captionExample')}
        maxLength={200}
        autoComplete="off"
        value={caption}
        onChange={(event) => setCaption(event.target.value)}
      />
      <FieldPair>
        <DateField
          label={t('day')}
          value={day}
          onValueChange={setDay}
          locale={region}
          max={today()}
        />
        <TimeField label={t('time')} value={time} onValueChange={setTime} locale={region} />
      </FieldPair>
      <SuggestField
        label={t('place')}
        example={t('placeExample')}
        icon="pin"
        value={text}
        onValueChange={(value) => {
          setText(value);
          setPicked(undefined);
        }}
        onPick={({ id }) => {
          const place = found.items[Number(id)];
          if (!place) return;
          setText(place.name);
          setPicked(place);
        }}
        items={items}
        busy={found.busy}
      />
    </FormSheet>
  );
}
