import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { useClient } from '@tupa/app-web/world';
import { toast } from '@tupa/controls';
import { useEffect } from 'react';
import type { Draft } from '../core/actions';
import { rescue, type Kept } from '../core/rescue';
import { historyOf } from './history';

const place = 'tupa.note.unsent';
const read = (): Kept => {
  try {
    return JSON.parse(localStorage.getItem(place) ?? '{}') as Kept;
  } catch {
    return {};
  }
};
const write = (kept: Kept) => {
  try {
    if (Object.keys(kept).length) localStorage.setItem(place, JSON.stringify(kept));
    else localStorage.removeItem(place);
  } catch {
    // Without room for it the note itself is still in the records of this device.
  }
};
/** Remembers what was just written, until it is certain that it arrived. */
export const keep = (id: string, { title, content }: Draft) =>
  write({ ...read(), [id]: { title, content } });

/** Looks after the words of this device each time that everything is sent. */
export function useRescue() {
  const t = useTranslations('note');
  const store = useRecords();
  const client = useClient();
  const { sync, pending, ready } = useSnapshot();
  const isSent = ready && sync === 'synced' && !pending;
  useEffect(() => {
    if (!isSent || !client) return;
    const kept = read();
    if (!Object.keys(kept).length) return;
    // Taken at once, so that a second window does not do the same.
    write({});
    rescue(store, kept, async (zoneId, id, content) => {
      for await (const { record } of historyOf(client, zoneId, id))
        if (record.payload.content === content) return true;
      return false;
    }).then(
      (made) => made.length && toast(t('both')),
      () => write({ ...kept, ...read() }),
    );
  }, [isSent, client, store, t]);
}
