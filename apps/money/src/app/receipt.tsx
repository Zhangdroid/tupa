import { useTranslations } from '@tupa/app-web/i18n';
import { preparePicture, useFile } from '@tupa/app-web/photo';
import { openBytes, openFile, openTypes } from '@tupa/app-web/photo/open-file';
import { useRecords } from '@tupa/app-web/records';
import { Icon, toast } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import type { EntryInput } from '../core/actions';
import type { Entry } from '../core/model';

/** The photo or the PDF of a receipt. It is kept with the form, not before. */
export function ReceiptField({
  before,
  value,
  onChange,
}: {
  before: Entry | undefined;
  value: EntryInput['receipt'];
  onChange: (value: EntryInput['receipt']) => void;
}) {
  const t = useTranslations('receipt');
  const store = useRecords();
  const input = useRef<HTMLInputElement>(null);
  const kept = value === undefined ? before?.receipt : undefined;
  const mime = value?.mime ?? kept?.mime;
  const isPicture = mime?.startsWith('image/');
  const own = useFile(before?.zoneId, isPicture ? kept?.assetId : undefined);
  const [chosen, setChosen] = useState<string>();
  useEffect(() => {
    if (!value) return setChosen(undefined);
    const url = URL.createObjectURL(value.file);
    setChosen(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.type === 'application/pdf') {
        if (file.size > openBytes) throw Error('too_large');
        onChange({ file, mime: file.type });
      } else onChange({ file: (await preparePicture(file)).file, mime: 'image/jpeg' });
    } catch {
      toast(t('refused'));
    }
  };
  const open = async () => {
    const read = async () =>
      value ? value.file : store.file(before!.zoneId, before!.receipt!.assetId);
    if (!(await openFile(read, mime))) toast(t('away'));
  };
  const url = value ? chosen : own;
  return (
    <div className="m-receipt">
      {mime ? (
        <>
          <button type="button" onClick={() => void open()}>
            <span>{isPicture && url ? <img src={url} alt="" /> : <Icon name="receipt" />}</span>
            <b>{t('open')}</b>
          </button>
          <button
            type="button"
            className="m-receipt-off"
            aria-label={t('remove')}
            onClick={() => onChange(before?.receipt ? null : undefined)}
          >
            <Icon name="trash" />
          </button>
        </>
      ) : (
        <button type="button" onClick={() => input.current!.click()}>
          <Icon name="receipt" />
          <b>{t('add')}</b>
        </button>
      )}
      <input
        ref={input}
        type="file"
        // Without HEIC in this list an iPhone turns its photos into JPEG.
        accept={openTypes.join()}
        hidden
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
  );
}
