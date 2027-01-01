import { useNavigate } from '@tanstack/react-router';
import { FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { LetterSettings, VoiceSettings } from '@tupa/app-web/reading';
import { useRecords } from '@tupa/app-web/records';
import { Sheet, TextArea, TextField, useField } from '@tupa/controls';
import { useState } from 'react';
import { useChanges } from '../changes';
import { removeMark, removePage, rename, setThought } from '../../core/actions';
import type { Mark, Page } from '../../core/model';
import { type } from './type';

/** How pages look on this device. The one behind it follows at once. */
export function TypeSheet({ language, open, onClose }: OpenSheet & { language: string }) {
  const t = useTranslations('type');
  const look = type.use();
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <LetterSettings look={look} onChange={type.set} language={language} />
      <VoiceSettings look={look} onChange={type.set} language={language} />
    </Sheet>
  );
}

export interface Heading {
  id: string;
  level: number;
  title: string;
  /** Its first letter. */
  at: number;
}
/** The parts of a long page. */
export function PartsSheet({
  headings,
  here,
  onJump,
  open,
  onClose,
}: OpenSheet & { headings: readonly Heading[]; here: number; onJump: (at: number) => void }) {
  const t = useTranslations('read');
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('parts')}>
      <Parts
        {...{ headings, here }}
        onJump={(at) => {
          onClose();
          onJump(at);
        }}
      />
    </Sheet>
  );
}
export function Parts({
  headings,
  here,
  onJump,
}: {
  headings: readonly Heading[];
  here: number;
  onJump: (at: number) => void;
}) {
  const top = Math.min(...headings.map(({ level }) => level));
  return (
    <ol className="cl-parts">
      {headings.map(({ id, level, title, at }, index) => (
        <li key={id}>
          <button
            type="button"
            aria-current={index === here || undefined}
            style={{ paddingInlineStart: (level - top) * 18 }}
            onClick={() => onJump(at)}
          >
            {title}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** The title can be put right, and the page thrown away. */
export function PageSheet({ page, ...sheet }: OpenSheet & { page: Page }) {
  const t = useTranslations();
  const store = useRecords();
  const navigate = useNavigate();
  const { failed, say } = useChanges();
  const title = useField(page.title, (value) => (value.trim() ? null : t('edit.missing')));
  const remove = async () => {
    sheet.onClose();
    try {
      await navigate({ to: '/', search: {} });
      say(t('common.deleted'), await removePage(store, page));
    } catch (error) {
      failed(error);
    }
  };
  return (
    <FormSheet
      {...sheet}
      title={t('edit.title')}
      onSave={async () => {
        if (!title.check()) return false;
        if (title.value.trim() !== page.title) await rename(store, page, title.value);
        return true;
      }}
      onDelete={() => void remove()}
    >
      <TextField label={t('edit.name')} maxLength={300} {...title.props} />
    </FormSheet>
  );
}

/** What someone thinks about a line. `onSave` is for one that is not marked yet. */
export function ThoughtSheet({
  quote,
  mark,
  onSave,
  ...sheet
}: OpenSheet & { quote: string; mark?: Mark; onSave?: (thought: string) => Promise<unknown> }) {
  const t = useTranslations();
  const store = useRecords();
  const { failed, say } = useChanges();
  const [thought, setOwn] = useState(mark?.thought ?? '');
  const remove = async () => {
    sheet.onClose();
    try {
      say(t('mark.gone'), await removeMark(store, mark!));
    } catch (error) {
      failed(error);
    }
  };
  return (
    <FormSheet
      {...sheet}
      title={t('mark.title')}
      onSave={async () => {
        await (mark ? setThought(store, mark, thought) : onSave?.(thought));
      }}
      {...(mark && { onDelete: () => void remove() })}
    >
      <q className="cl-quote">{quote}</q>
      <TextArea
        label={t('mark.thought')}
        maxLength={4000}
        value={thought}
        onChange={(event) => setOwn(event.target.value)}
      />
    </FormSheet>
  );
}
