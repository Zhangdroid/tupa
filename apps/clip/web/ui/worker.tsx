import { useRecords } from '@tupa/app-web/records';
import { useClient } from '@tupa/app-web/world/client';
import { useEffect, useRef } from 'react';
import { putReason } from '../core/actions';
import { isBegun, type Page } from '../core/model';
import { gather } from '../core/page/gather';
import { useKeepSome } from './keep-sheet';
import { useLibrary } from './library';
import { addressesIn } from '../core/address';
import { textFile } from './texts';

/** How often a page is asked for before the app says that it does not come. */
const tries = 3;

/** Fetches the pages that wait for their text, one after the other. Only one window does it. */
export function Gatherer() {
  const store = useRecords();
  const client = useClient();
  const { pages } = useLibrary();
  const latest = useRef(pages);
  latest.current = pages;
  const isWaiting = pages.some(({ state }) => state === 'waiting');
  useEffect(() => {
    if (!isWaiting) return;
    let isOver = false;
    let timer = 0;
    const failed = new Set<string>();
    const work = async () => {
      for (;;) {
        const page = latest.current.find(({ id, state }) => state === 'waiting' && !failed.has(id));
        if (!page || isOver) return;
        // The samples have no server to ask.
        if (!client) await putReason(store, page, 'off');
        else
          try {
            if (!(await gather(store, client, page))) failed.add(page.id);
          } catch (error) {
            // Another tab did the saving and was closed. This one takes over and asks again.
            if (!(error instanceof Error && error.message === 'interrupted')) throw error;
            failed.add(page.id);
          }
        // The next look needs the list as it is now.
        await new Promise((done) => setTimeout(done));
      }
    };
    const again = async (round: number): Promise<void> => {
      const run = () => work();
      if (navigator.locks) await navigator.locks.request('tupa.clip.gather', run);
      else await run();
      if (isOver || !failed.size || !navigator.onLine) return;
      if (round >= tries) {
        for (const id of failed.keys()) {
          const page = latest.current.find((one) => one.id === id);
          if (page?.state === 'waiting') await putReason(store, page, 'unreachable');
        }
        return;
      }
      timer = window.setTimeout(
        () => {
          failed.clear();
          void start(round + 1);
        },
        4000 * 3 ** round,
      );
    };
    const start = (round: number) =>
      navigator.onLine
        ? again(round).catch((error: unknown) => console.error(error))
        : Promise.resolve();
    const online = () => {
      clearTimeout(timer);
      failed.clear();
      void start(0);
    };
    void start(0);
    addEventListener('online', online);
    return () => {
      isOver = true;
      clearTimeout(timer);
      removeEventListener('online', online);
    };
  }, [store, client, isWaiting]);

  // What is still to read shall open without a connection, also on a device that did not fetch it.
  useEffect(() => {
    let isOver = false;
    const timer = setTimeout(async () => {
      const wanted = latest.current.filter(({ assetId }) => assetId);
      // What is begun comes first: a train does not wait. What was read is only needed to find it.
      const rank = (page: Page) => (isBegun(page) ? 0 : page.read ? 2 : 1);
      wanted.sort((a, b) => rank(a) - rank(b));
      for (const page of wanted) {
        if (isOver || !navigator.onLine) return;
        try {
          await textFile(store, page);
          if (page.read) continue;
          for (const { zoneId, assetId } of page.pictures.values())
            await store.file(zoneId, assetId);
        } catch {
          // The next visit asks again.
          return;
        }
      }
    }, 1200);
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [store, pages.length]);
  return null;
}

const isTyping = () =>
  Boolean(document.activeElement?.closest('input, textarea, [contenteditable]')) ||
  Boolean(document.querySelector('dialog[open]'));

/** An address can also be pasted or dropped anywhere on the app. */
export function Catcher() {
  const keep = useKeepSome();
  const latest = useRef(keep);
  latest.current = keep;
  useEffect(() => {
    const take = (event: Event, data: DataTransfer | null) => {
      const found = addressesIn(data?.getData('text/uri-list') || data?.getData('text') || '');
      if (!found.length) return;
      event.preventDefault();
      void latest.current(found);
    };
    const paste = (event: ClipboardEvent) => !isTyping() && take(event, event.clipboardData);
    // Something that is only moved inside of the app stays there.
    let isOwn = false;
    const start = () => void (isOwn = true);
    const end = () => void (isOwn = false);
    const over = (event: DragEvent) => {
      if (!isOwn && event.dataTransfer?.types.some((type) => type.startsWith('text/')))
        event.preventDefault();
    };
    const drop = (event: DragEvent) => !isOwn && take(event, event.dataTransfer);
    addEventListener('paste', paste);
    addEventListener('dragstart', start);
    addEventListener('dragend', end);
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('paste', paste);
      removeEventListener('dragstart', start);
      removeEventListener('dragend', end);
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, []);
  return null;
}
