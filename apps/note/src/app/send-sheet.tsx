import type { OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { showable } from '@tupa/app-web/photo/readable';
import { originalOf } from '@tupa/app-web/photo/small';
import { saveFile } from '@tupa/app-web/save-file';
import { useRecords } from '@tupa/app-web/records';
import { Button, Sheet, toast } from '@tupa/controls';
import { useEffect, useMemo, useState } from 'react';
import type { Draft } from '../core/actions';
import { refsIn } from '../core/refs';
import { fileName, toMarkdown, toWords, type NameOf } from '../core/send';
import { useLibrary } from './library';
import { shotOf } from './pictures';
import { useWords } from './words';

/** What a chat takes at once. */
const mostPhotos = 10;

/** Gives a note to someone else: as a message, as a file or on paper. It changes nothing in Tupa. */
export function SendSheet({ open, onClose, draft }: OpenSheet & { draft: Draft }) {
  const t = useTranslations('send');
  const words = useWords();
  const store = useRecords();
  const { things } = useLibrary();
  const { title, content } = draft;
  const shots = useMemo(
    () =>
      refsIn(content)
        .flatMap(({ id }) => {
          const thing = things.get(id);
          const shot = thing && shotOf(thing);
          return shot && !shot.isFilm ? [{ id, shot }] : [];
        })
        .slice(0, mostPhotos),
    [content, things],
  );
  // The browser opens its panel only right after a press, so the photos are fetched before.
  const [photos, setPhotos] = useState<File[]>();
  const canSend = 'share' in navigator;
  useEffect(() => {
    if (!canSend || !shots.length) return setPhotos([]);
    let current = true;
    const fetchAll = async () => {
      const files: File[] = [];
      for (const { shot } of shots) {
        const original = await originalOf(store, shot);
        const file = original && (await showable(original));
        if (!current) return;
        const kind = file?.type.split('/')[1]?.replace('jpeg', 'jpg') ?? '';
        if (file) files.push(new File([file], `${files.length + 1}.${kind}`, { type: file.type }));
      }
      setPhotos(files);
    };
    fetchAll().catch(() => current && setPhotos([]));
    return () => {
      current = false;
    };
  }, [canSend, shots, store]);

  const nameOf =
    (along: boolean): NameOf =>
    (id, before) => {
      const thing = things.get(id);
      if (!thing) return before;
      const facts = words.facts(thing).join(', ');
      if (shotOf(thing)) return along && !thing.title ? '' : words.name(thing);
      return thing.kind === 'trip' && facts ? `${words.name(thing)} (${facts})` : words.name(thing);
    };
  const name = title || t('name');
  const copy = async () => {
    await navigator.clipboard.writeText(toWords(title, content, nameOf(false)));
    toast(t('copied'));
    onClose();
  };
  const send = async () => {
    const files = photos?.length && navigator.canShare?.({ files: photos }) ? photos : undefined;
    const text = toWords(title, content, nameOf(Boolean(files)));
    try {
      await navigator.share({ title: name, text, ...(files && { files }) });
      onClose();
    } catch (error) {
      // Closing the panel is an answer too.
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy();
    }
  };
  const save = () => {
    const text = toMarkdown(title, content, nameOf(false));
    saveFile(new Blob([`${text}\n`], { type: 'text/markdown' }), `${fileName(name) || 'Note'}.md`);
    toast(t('saved'));
    onClose();
  };
  const print = () => {
    onClose();
    // The sheet has to be gone from the page first.
    setTimeout(() => window.print(), 450);
  };
  const failed = () => toast(t('failed'));
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t(canSend ? 'title' : 'here')}
    >
      <div className="n-send">
        {canSend && (
          <Button variant="primary" disabled={!photos} onClick={() => void send().catch(failed)}>
            {t('send')}
          </Button>
        )}
        <Button {...(!canSend && { variant: 'primary' })} onClick={() => void copy().catch(failed)}>
          {t('copy')}
        </Button>
        <Button onClick={save}>{t('save')}</Button>
        <Button onClick={print}>{t('print')}</Button>
      </div>
    </Sheet>
  );
}
