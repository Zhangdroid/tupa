import { FieldPair, FormSheet, type OpenSheet, useSheets } from '@tupa/app-web/form';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { deviceZone, today } from '@tupa/app-web/time';
import { Button, DateField, TextField, TimeField } from '@tupa/controls';
import { useState } from 'react';
import { savePhoto } from '../core/actions';
import type { Photo } from '../core/model';
import { CutSheet } from './cut-sheet';
import { useLibrary } from './library';
import { PlaceField, usePlace } from './place-field';

export function EditSheet({ photo, ...sheet }: OpenSheet & { photo: Photo }) {
  const t = useTranslations('form');
  const cut = useTranslations('cut');
  const show = useSheets();
  const region = useRegion();
  const store = useRecords();
  const { placeOf } = useLibrary();
  const [caption, setCaption] = useState(photo.caption);
  const [day, setDay] = useState(photo.takenAt ? photo.day : '');
  const [time, setTime] = useState(photo.time);
  const { read, ...place } = usePlace(placeOf(photo) ?? '');
  const save = () =>
    savePhoto(store, photo, { caption, day: day || photo.day, time, place: read() }, deviceZone());

  return (
    <FormSheet {...sheet} title={t('edit')} onSave={save}>
      {!photo.isFilm && (
        <Button
          className="ph-to-cut"
          onClick={() => show((next) => <CutSheet {...next} photo={photo} />)}
        >
          {cut('title')}
        </Button>
      )}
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
      <PlaceField {...place} />
    </FormSheet>
  );
}
