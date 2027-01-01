import { useNavigate } from '@tanstack/react-router';
import type { OpenSheet } from '@tupa/app-web/form';
import { Choices } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { LetterSettings, VoiceSettings } from '@tupa/app-web/reading';
import { Button, Chip, Icon, SearchField, Segmented, Sheet, SwitchRow } from '@tupa/controls';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Cover } from '../cover';
import { pageAt, type Book } from '../../core/model';
import type { Ebook } from '../../core/ebook';
import { settings, turnings } from './settings';
import { findIn, mostHits, type Hit } from './text';

const chapterAt = ({ chapters }: Ebook, place: number) =>
  chapters.findLast(({ at }) => at <= place)?.title;

/** The chapters, and the lines that were kept. Each leads to its place. */
export function Contents({
  book,
  ebook: { chapters, letters },
  place,
  onJump,
  open,
  onClose,
}: OpenSheet & {
  book: Book;
  ebook: Ebook;
  place: number;
  onJump: (to: number) => void;
}) {
  const t = useTranslations('read');
  const navigate = useNavigate();
  const here = chapters.findLastIndex(({ at }) => at <= place);
  const current = useRef<HTMLButtonElement>(null);
  const notes = book.notes.filter((one) => one.place);
  const [part, setPart] = useState<'chapters' | 'notes'>('chapters');
  useEffect(() => {
    const one = current.current;
    // An early chapter is in sight already, below the name of the book.
    if (one && one.offsetTop > innerHeight / 2) one.scrollIntoView({ block: 'center' });
  }, [part]);
  const go = (to: number) => {
    onClose();
    onJump(to);
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t(part === 'notes' ? 'lines' : 'contents')}
      footer={
        <Segmented
          aria-label={t('contents')}
          items={[
            { value: 'chapters', label: t('contents') },
            { value: 'notes', label: t('lines') },
          ]}
          value={part}
          onValueChange={setPart}
        />
      }
    >
      <div className="bk-contents">
        <button
          type="button"
          className="bk-about"
          onClick={() => {
            onClose();
            // The page of the book takes the place of the reader, so back leads to the shelf.
            void navigate({ to: '/$bookId', params: { bookId: book.id }, replace: true });
          }}
        >
          <span>
            <Cover book={book} />
          </span>
          <span>
            <b>{book.title}</b>
            {book.author && <small>{book.author}</small>}
          </span>
          <Icon name="right" />
        </button>
        {part === 'notes' ? (
          notes.length ? (
            <ol>
              {notes.map(({ id, quote, thought, page, place }) => (
                <li key={id}>
                  <button type="button" onClick={() => go(place![0])}>
                    <span>
                      <b>{quote || thought}</b>
                      {quote && thought && <small>{thought}</small>}
                    </span>
                    <span>{page}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p>{t('noLines')}</p>
          )
        ) : chapters.length ? (
          <ol>
            {chapters.map(({ title, depth, at }, index) => (
              <li key={`${at} ${index}`}>
                <button
                  type="button"
                  ref={index === here ? current : undefined}
                  aria-current={index === here || undefined}
                  style={{ paddingInlineStart: depth * 20 }}
                  onClick={() => go(at)}
                >
                  <b>{title}</b>
                  <span>{pageAt(book.pages, letters, at)}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p>{t('noChapters')}</p>
        )}
      </div>
    </Sheet>
  );
}

/** Finds words in the whole book, also in the chapters that are not on the page. */
export function Search({
  book,
  ebook,
  start,
  onQuery,
  onJump,
  open,
  onClose,
}: OpenSheet & {
  book: Book;
  ebook: Ebook;
  /** What was looked for last, so that the next place is one tap away. */
  start: string;
  onQuery: (query: string) => void;
  onJump: (to: number, hits: readonly Hit[]) => void;
}) {
  const t = useTranslations('read');
  const [query, setQuery] = useState(start);
  const asked = useDeferredValue(query);
  const hits = useMemo(() => findIn(ebook, asked), [ebook, asked]);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('search')}>
      <div className="bk-contents">
        <SearchField
          label={t('searchFor')}
          clearLabel={t('clear')}
          value={query}
          onValueChange={(next) => {
            setQuery(next);
            onQuery(next);
          }}
        />
        {asked.trim() && (
          <p role="status">
            {hits.length === mostHits
              ? t('manyHits', { count: mostHits })
              : t('hits', { count: hits.length })}
          </p>
        )}
        <ol>
          {hits.map(({ from, before, words, after }) => (
            <li key={from}>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onJump(from, hits);
                }}
              >
                <span>
                  <small>{chapterAt(ebook, from)}</small>
                  <b className="bk-hit">
                    {before}
                    <mark>{words}</mark>
                    {after}
                  </b>
                </span>
                <span>{pageAt(book.pages, ebook.letters, from)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </Sheet>
  );
}

/** How the page looks, turns and sounds on this device. The book behind it follows at once. */
export function ReaderSettingsSheet({
  language,
  isWide,
  open,
  onClose,
}: OpenSheet & { language: string; isWide: boolean }) {
  const t = useTranslations('read');
  const look = settings.use();
  const [part, setPart] = useState<'letters' | 'turning' | 'aloud'>('letters');
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('settings')}
      id="bk-settings"
      dims={false}
      footer={
        <Segmented
          aria-label={t('settings')}
          items={(['letters', 'turning', 'aloud'] as const).map((value) => ({
            value,
            label: t(`parts.${value}`),
          }))}
          value={part}
          onValueChange={setPart}
        />
      }
    >
      {part === 'letters' ? (
        <LetterSettings look={look} onChange={settings.set} language={language} />
      ) : part === 'aloud' ? (
        <VoiceSettings language={language} look={look} onChange={settings.set} />
      ) : (
        <div className="a-reading">
          <Choices label={t('turning')}>
            {turnings.map((turning) => (
              <Chip
                key={turning}
                pressed={look.turning === turning}
                onPressedChange={() => settings.set({ turning })}
              >
                {t(`turnings.${turning}`)}
              </Chip>
            ))}
          </Choices>
          {look.turning !== 'scroll' && (
            <SwitchRow checked={look.onward} onCheckedChange={(onward) => settings.set({ onward })}>
              {t('onward')}
            </SwitchRow>
          )}
          {isWide && look.turning !== 'scroll' && (
            <SwitchRow checked={look.spread} onCheckedChange={(spread) => settings.set({ spread })}>
              {t('spread')}
            </SwitchRow>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** A note opens where the sign for it stands, and nobody loses the line. */
export function Footnote({
  words,
  lang,
  open,
  onClose,
}: OpenSheet & { words: string; lang: string }) {
  const t = useTranslations('read');
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('footnote')}>
      <p className="bk-footnote" lang={lang || undefined}>
        {words}
      </p>
    </Sheet>
  );
}

/** A map or a drawing, as large as the window allows. A press goes near to that place, the next one back. */
export function Picture({ src, words, open, onClose }: OpenSheet & { src: string; words: string }) {
  const t = useTranslations('read');
  const holder = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState<{ x: number; y: number }>();
  useEffect(() => {
    if (!near) return;
    const { scrollWidth, scrollHeight, clientWidth, clientHeight } = holder.current!;
    holder.current!.scrollTo(
      near.x * scrollWidth - clientWidth / 2,
      near.y * scrollHeight - clientHeight / 2,
    );
  }, [near]);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={words || t('picture')}
      id="bk-picture"
      footer={
        <Button onClick={() => setNear(near ? undefined : { x: 0.5, y: 0.5 })}>
          {t(near ? 'zoomOut' : 'zoomIn')}
        </Button>
      }
    >
      <div ref={holder} className="bk-near" data-near={near && ''}>
        <img
          src={src}
          alt={words}
          onClick={({ currentTarget, clientX, clientY }) => {
            const { left, top, width, height } = currentTarget.getBoundingClientRect();
            setNear(
              near ? undefined : { x: (clientX - left) / width, y: (clientY - top) / height },
            );
          }}
        />
      </div>
    </Sheet>
  );
}

/** The end of a book is a moment of its own. */
export function End({
  book,
  onAgain,
  onLeave,
  open,
  onClose,
}: OpenSheet & { book: Book; onAgain: () => void; onLeave: () => void }) {
  const t = useTranslations('read');
  const count = book.notes.length;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('ended', { title: book.short })}
      footer={
        <div className="bk-end">
          <Button
            onClick={() => {
              onClose();
              onAgain();
            }}
          >
            {t('again')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              onLeave();
            }}
          >
            {t('toShelf')}
          </Button>
        </div>
      }
    >
      <p>{count ? t('endedKept', { count }) : t('endedBody')}</p>
    </Sheet>
  );
}
