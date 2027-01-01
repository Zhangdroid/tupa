import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Button, Checkbox, Grow, Icon, toast } from '@tupa/controls';
import { useState, type ReactNode } from 'react';
import { giftTask, giveGift, remindOf } from '../core/actions';
import type { Coming, Line, LineKind, Person } from '../core/model';
import { useLibrary } from './library';
import { LineForm } from './line-form';
import { useWords } from './words';

/** So many stand there before someone asks for the rest. */
const few = 6;

/** Folds what is long. One more is no shorter than the button that would hide it. */
export function Long<T>({
  items,
  first = few,
  children,
}: {
  items: readonly T[];
  first?: number;
  children: (some: readonly T[]) => ReactNode;
}) {
  const t = useTranslations('line');
  const [isOpen, setOpen] = useState(false);
  const isLong = items.length > first + 1;
  return (
    <Grow>
      {children(isLong && !isOpen ? items.slice(0, first) : items)}
      {isLong && (
        <Fold isOpen={isOpen} onOpen={setOpen}>
          {isOpen ? t('less') : t('more', { count: items.length - first })}
        </Fold>
      )}
    </Grow>
  );
}
export function Fold({
  isOpen,
  onOpen,
  children,
}: {
  isOpen: boolean;
  onOpen: (open: boolean) => void;
  children: string;
}) {
  return (
    <button type="button" className="p-fold" aria-expanded={isOpen} onClick={() => onOpen(!isOpen)}>
      {children}
      <Icon name="down" />
    </button>
  );
}

/** Opens the form of a line. */
export function useLineForm() {
  const show = useSheets();
  return {
    add: (kind: LineKind, person: Person) =>
      show((sheet) => <LineForm {...sheet} kind={kind} person={person} />),
    edit: (line: Line) => show((sheet) => <LineForm {...sheet} kind={line.kind} line={line} />),
  };
}

/** What is good to know about someone. */
export function KnowLines({ lines }: { lines: readonly Line[] }) {
  const t = useTranslations('line');
  const { edit } = useLineForm();
  return (
    <ul className="p-lines">
      {lines.map((line) => (
        <li key={line.id} data-first={line.first || undefined}>
          <button
            type="button"
            className="p-words"
            aria-label={t('open', { text: line.text })}
            onClick={() => edit(line)}
          >
            {line.text}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Ideas for gifts. The box says that they have it now. */
export function GiftLines({ lines }: { lines: readonly Line[] }) {
  const t = useTranslations();
  const store = useRecords();
  const { day } = useLibrary();
  const words = useWords(day);
  const { edit } = useLineForm();
  const give = (line: Line, isGiven: boolean) =>
    giveGift(store, line, isGiven ? day : undefined).then(
      () =>
        isGiven && toast(t('gift.given'), { onUndo: () => void giveGift(store, line, undefined) }),
      () => toast(t('common.saveFailed')),
    );
  return (
    <ul className="p-lines" data-boxes>
      {lines.map((line) => (
        <li key={line.id}>
          <Checkbox
            checked={Boolean(line.given)}
            onCheckedChange={(isGiven) => void give(line, isGiven)}
          >
            <span className="a-unseen">{line.text}</span>
          </Checkbox>
          <button
            type="button"
            className="p-words"
            aria-label={t('line.open', { text: line.text })}
            onClick={() => edit(line)}
          >
            {line.text}
            {line.given && <small>{words.long(line.given)}</small>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Puts the gift on the list of To-do, once for each birthday. */
export function Remind({ person, coming }: { person: Person; coming: Coming }) {
  const t = useTranslations('gift');
  const store = useRecords();
  const { library, day } = useLibrary();
  const words = useWords(day);
  const { left, day: next } = coming;
  if (person.remembered || !left) return null;
  const task = giftTask(library, person, next);
  if (task)
    return typeof task.payload.due === 'string' && task.payload.done !== true ? (
      <p className="p-reminded">
        <Icon name="tasks" />
        {t('onList', { when: words.when(task.payload.due < day ? day : task.payload.due) })}
      </p>
    ) : null;
  return (
    <Button
      onClick={() =>
        void remindOf(store, person, {
          title: t('task', { name: person.name }),
          ...{ next, now: day },
        }).then((undo) => toast(t('reminded'), { onUndo: () => void undo() }))
      }
    >
      {t('remind')}
    </Button>
  );
}

/** A way to call or write, where the app knows one. */
export function Reach({ person }: { person: Person }) {
  const t = useTranslations('person');
  const { phone, email, remembered } = person;
  if (remembered) return null;
  const number = phone.replace(/[^\d+*#]/g, '');
  return (
    <>
      {number && (
        <>
          <Button href={`tel:${number}`}>
            <Icon name="phone" />
            {t('call')}
          </Button>
          <Button href={`sms:${number}`}>
            <Icon name="talk" />
            {t('write')}
          </Button>
        </>
      )}
      {email && (
        <Button href={`mailto:${email}`}>
          <Icon name="mail" />
          {t('email')}
        </Button>
      )}
    </>
  );
}
