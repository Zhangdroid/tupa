import { Button, Icon, Sheet, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useFile } from '@tupa/app-web/photo';
import { type RecordStore, useRecords } from '@tupa/app-web/records';
import { useEffect, useRef } from 'react';
import { useTrip } from '../app/trips';
import type { PaperRecord, TripView } from '../core/model';
import { addPapers, paperBytes, papersOf, paperTypes } from '../core/papers';
import type { FormRequest } from './sheets';

const isPicture = ({ payload }: PaperRecord) => !!payload.mime?.startsWith('image/');

/** Shows the file as the browser does. A page dressed as a PDF is not among the types it may be. */
async function openAlone(store: RecordStore, { zoneId, payload }: PaperRecord) {
  // Opened before the wait, because a browser blocks a window that comes later.
  const page = window.open('', '_blank');
  if (page) page.opener = null;
  const file = await store.file(zoneId, payload.assetId).catch(() => undefined);
  const type = paperTypes.find((one) => one === payload.mime);
  if (!file || !type) {
    page?.close();
    return false;
  }
  const url = URL.createObjectURL(new Blob([file], { type }));
  if (page) page.location.replace(url);
  else location.assign(url);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

/** A picture opens here, and everything else as the browser shows it. */
export function useOpenPaper(trip: TripView, show: (request: FormRequest) => void) {
  const t = useTranslations('paper');
  const store = useRecords();
  return async (paper: PaperRecord) => {
    if (isPicture(paper)) return show({ kind: 'paper', trip, paper });
    if (!(await openAlone(store, paper))) toast(t('away'));
  };
}

/** Tickets are needed where there is no connection, so they come to the device with the trip. */
export function useKeptPapers(trip: TripView | undefined) {
  const store = useRecords();
  const wanted =
    trip && trip.phase.kind !== 'past'
      ? trip.papers.map(({ payload }) => payload.assetId).join(' ')
      : '';
  const zone = trip?.zoneId;
  useEffect(() => {
    let current = true;
    void (async () => {
      for (const asset of wanted.split(' ').filter(Boolean)) {
        if (!current || !zone) return;
        await store.file(zone, asset).catch(() => {});
      }
    })();
    return () => {
      current = false;
    };
  }, [store, zone, wanted]);
}

/** The way to add a ticket to a plan, or a receipt to an expense. */
export function AddPaper({
  trip,
  plan,
  receipt = false,
}: {
  trip: TripView;
  plan: string;
  receipt?: boolean;
}) {
  const t = useTranslations('paper');
  const store = useRecords();
  const input = useRef<HTMLInputElement>(null);
  const add = async (picked: File[]) => {
    const files = picked.filter(
      ({ size, type }) => size <= paperBytes && paperTypes.includes(type),
    );
    if (files.length < picked.length) toast(t('refused'));
    if (!files.length) return;
    try {
      const undo = await addPapers(
        store,
        trip.zoneId,
        plan,
        files.map((file) => ({ name: file.name, file })),
      );
      if (files.length === picked.length)
        toast(t('added', { count: files.length }), { onUndo: () => void undo() });
    } catch {
      toast(t('failed'));
    }
  };
  return (
    <>
      <button
        type="button"
        className={receipt ? 'add-receipt' : undefined}
        onClick={() => input.current?.click()}
      >
        <Icon name={receipt ? 'receipt' : 'ticket'} />
        {t(receipt ? 'addReceipt' : 'add')}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        // Without HEIC in this list an iPhone turns its photos into JPEG.
        accept={paperTypes.join()}
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length) void add(files);
        }}
      />
    </>
  );
}

/** The tickets of a plan. */
export function Papers({
  trip: before,
  plan,
  show,
}: {
  trip: TripView;
  plan: string;
  show: (request: FormRequest) => void;
}) {
  const t = useTranslations('paper');
  const store = useRecords();
  // They change while the sheet is open.
  const trip = useTrip(before.record.id) ?? before;
  const papers = papersOf(trip, plan);
  const open = useOpenPaper(trip, show);
  const remove = async ({ id, payload }: PaperRecord) => {
    await store.write(trip.zoneId, [{ kind: 'remove', id }]);
    toast(t('removed', { title: payload.title }), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id }]),
    });
  };
  if (!papers.length) return null;
  return (
    <section className="papers" aria-label={t('title')}>
      {papers.map((paper) => (
        <div key={paper.id}>
          <button type="button" onClick={() => void open(paper)}>
            <Face paper={paper} />
            <b>{paper.payload.title}</b>
          </button>
          {!trip.readOnly && (
            <button
              type="button"
              className="papers-remove"
              aria-label={t('remove', { title: paper.payload.title })}
              onClick={() => void remove(paper)}
            >
              <Icon name="trash" />
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function Face({ paper }: { paper: PaperRecord }) {
  const url = useFile(paper.zoneId, isPicture(paper) ? paper.payload.assetId : undefined);
  return (
    <span className="papers-face">{url ? <img src={url} alt="" /> : <Icon name="ticket" />}</span>
  );
}

/** One picture of a ticket, as large as the sheet, to hold under a scanner. */
export function PaperSheet({
  open,
  onClose,
  paper,
}: {
  open: boolean;
  onClose: () => void;
  paper: PaperRecord;
}) {
  const t = useTranslations('paper');
  const store = useRecords();
  const url = useFile(paper.zoneId, paper.payload.assetId);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={paper.payload.title}
      footer={
        <Button
          onClick={() => void openAlone(store, paper).then((there) => there || toast(t('away')))}
        >
          {t('full')}
        </Button>
      }
    >
      <div className="paper">
        {url ? <img src={url} alt={paper.payload.title} /> : <Icon name="ticket" />}
      </div>
    </Sheet>
  );
}
