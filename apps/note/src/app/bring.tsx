import type { OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { whenTaken } from '@tupa/app-web/photo/taken';
import { type RecordStore, useRecords } from '@tupa/app-web/records';
import { SettingsRow, SettingsSection, SettingsSheet } from '@tupa/app-web/settings';
import { sniff } from '@tupa/app-web/uploads/sniff';
import { Button, toast } from '@tupa/controls';
import { useRef, useState } from 'react';
import { addPhoto } from '../core/actions';
import { bringNotes } from '../core/bring';

/** A photo from this device, whatever its name says it is. */
export async function addPicture(store: RecordStore, file: File) {
  const type = sniff(new Uint8Array(await file.slice(0, 64).arrayBuffer())) ?? file.type;
  return addPhoto(store, new File([file], file.name, { type }), await whenTaken(file));
}

/** Chooses files of another app and makes notes of them. */
export function BringButton({ onDone }: { onDone?: () => void }) {
  const t = useTranslations('bring');
  const store = useRecords();
  const files = useRef<HTMLInputElement>(null);
  /** How far it is, while it works. */
  const [step, setStep] = useState<{ done: number; count: number }>();
  const bring = async (list: File[]) => {
    if (!list.length) return;
    setStep({ done: 0, count: list.length });
    const { ids, known, failed } = await bringNotes(
      store,
      list,
      (file) => addPicture(store, file),
      (done, count) => setStep({ done, count }),
    );
    setStep(undefined);
    const zoneId = store.getSnapshot().home!;
    if (ids.length)
      toast(failed ? t('some', { count: ids.length, failed }) : t('done', { count: ids.length }), {
        onUndo: () =>
          void store.write(
            zoneId,
            ids.map((id) => ({ kind: 'remove', id })),
          ),
      });
    else toast(t(known ? 'known' : 'failed'));
    if (ids.length) onDone?.();
  };
  return (
    <>
      <Button disabled={Boolean(step)} onClick={() => files.current?.click()}>
        {step?.done ? t('step', step) : t(step ? 'busy' : 'choose')}
      </Button>
      <input
        ref={files}
        type="file"
        accept=".md,.markdown,.txt,image/*,.heic"
        multiple
        hidden
        onChange={(event) => {
          void bring([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
    </>
  );
}

/** The settings of every app, and a way in for notes from elsewhere. */
export function NoteSettings(sheet: OpenSheet) {
  const t = useTranslations('bring');
  return (
    <SettingsSheet {...sheet}>
      <SettingsSection>
        <SettingsRow label={t('title')} detail={t('body')}>
          <BringButton onDone={sheet.onClose} />
        </SettingsRow>
      </SettingsSection>
    </SettingsSheet>
  );
}
