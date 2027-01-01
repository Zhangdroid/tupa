import { useRecords, type RecordStore } from '@tupa/app-web/records';
import { useEffect, useState } from 'react';
import type { Page } from '../core/model';
import { passages, read, type Block } from '../core/page/markdown';

/** A file never changes: a new text has a new name. */
const files = new Map<string, Promise<string | undefined>>();
export function textFile(store: RecordStore, { zoneId, assetId }: Page) {
  const known = files.get(assetId);
  if (known) return known;
  const next = store.file(zoneId, assetId).then((file) => file?.text());
  files.set(assetId, next);
  if (files.size > 1500) files.delete(files.keys().next().value!);
  void next
    .catch(() => undefined)
    // It may be there the next time.
    .then((text) => text === undefined && files.delete(assetId));
  return next;
}

export type Opened = Block[] | 'loading' | 'away';
/** The text of one page. `away` when it is neither on this device nor in reach. */
export function useText(page: Page | undefined, round = 0): Opened {
  const store = useRecords();
  const id = page?.assetId;
  const [found, setFound] = useState<{ id: string; text: Opened }>();
  useEffect(() => {
    if (!page?.assetId) return;
    let current = true;
    void textFile(store, page)
      .catch(() => undefined)
      .then(
        (text) =>
          current && setFound({ id: page.assetId, text: text === undefined ? 'away' : read(text) }),
      );
    return () => {
      current = false;
    };
  }, [store, id, round]);
  return found && found.id === id ? found.text : 'loading';
}

const words = new Map<string, string>();
/** Also those whose text is not in reach. */
const tried = new Set<string>();
/** The words of every page, for the search. They are only read once someone searches. */
export function useWordsOf(pages: readonly Page[], isWanted: boolean) {
  const store = useRecords();
  const [, setCount] = useState(0);
  const isReading = isWanted && pages.some(({ assetId }) => assetId && !tried.has(assetId));
  const key = pages.map(({ assetId }) => assetId).join();
  useEffect(() => {
    if (!isWanted) return;
    let current = true;
    void (async () => {
      const wanted = pages.filter(({ assetId }) => assetId && !words.has(assetId));
      for (let at = 0; at < wanted.length && current; at += 20) {
        await Promise.all(
          wanted.slice(at, at + 20).map(async (page) => {
            const text = await textFile(store, page).catch(() => undefined);
            tried.add(page.assetId);
            if (text !== undefined) words.set(page.assetId, passages(read(text)).join('\n'));
          }),
        );
        if (current) setCount((count) => count + 1);
      }
    })();
    return () => {
      current = false;
    };
  }, [store, key, isWanted]);
  /** Those that are neither on this device nor in reach. */
  const missing = isReading
    ? 0
    : pages.filter(({ assetId }) => assetId && !words.has(assetId)).length;
  return { textOf: ({ assetId }: Page) => words.get(assetId), isReading, missing };
}
