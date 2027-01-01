import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Checkbox, Icon, toast } from '@tupa/controls';
import { useState } from 'react';
import { canMove, moveTo, tomorrow } from '../core/actions';
import { isLate } from '../core/brief';
import type { Line } from '../core/model';
import { useBoard } from './board';
import { useSettle } from './glide';
import { TaskForm } from './task-form';
import { useWords } from './words';

/** One thing to do: the box ticks it off, and its words open it. */
function Row({ line, inTrip }: { line: Line; inTrip: boolean }) {
  const t = useTranslations('line');
  const show = useSheets();
  const { tick, day, clock, next, linked } = useBoard();
  const words = useWords(day);
  const isNext = line.key === next?.key;
  const late = isLate(line, { day, clock });
  // How long until the next thing, and how long ago the time of a thing of today went by.
  const isCounted = line.time && (isNext || (late && line.day === day));
  const about = [
    ...(isCounted ? [words.until(line.time!, clock)] : []),
    ...words.about(line, inTrip),
  ];
  const inner = (
    <>
      <span>
        {line.time && <time>{words.clock(line.time)}</time>}
        <span className="d-title">{line.title}</span>
      </span>
      {about.length > 0 && <small>{about.join(' · ')}</small>}
    </>
  );
  const note = line.box?.note;
  return (
    <li
      data-line={line.key}
      data-done={line.done || undefined}
      data-late={late || undefined}
      data-next={isNext || undefined}
    >
      <Checkbox
        checked={line.done}
        disabled={line.locked}
        onCheckedChange={(done) => tick(line, done)}
      >
        <span className="a-unseen">{line.title}</span>
      </Checkbox>
      {line.record && !line.locked ? (
        <button
          type="button"
          className="d-words"
          aria-label={t('edit', { title: line.title })}
          onClick={() => show((sheet) => <TaskForm {...sheet} line={line} />)}
        >
          {inner}
        </button>
      ) : note && linked ? (
        <a
          className="d-words"
          href={`/note/${note.id}`}
          aria-label={t('open', { title: note.title, line: line.title })}
        >
          {inner}
        </a>
      ) : (
        <span className="d-words">{inner}</span>
      )}
      {line.day && line.day <= day && canMove(line) && <Later line={line} />}
    </li>
  );
}

/** With a mouse one press puts a single thing off. On a phone its form does. */
function Later({ line }: { line: Line }) {
  const t = useTranslations();
  const store = useRecords();
  const { board, day, setMoved } = useBoard();
  const move = async () => {
    const isLast = board.today.every((one) => one.done || one.key === line.key);
    const undo = await moveTo(store, [line], tomorrow(day));
    if (isLast) setMoved(true);
    toast(t('home.moved', { count: 1 }), {
      onUndo: () => void undo().then(() => setMoved(false)),
    });
  };
  return (
    <button
      type="button"
      className="d-later"
      title={t('line.put')}
      aria-label={t('line.later', { title: line.title })}
      onClick={() => void move()}
    >
      <Icon name="calendar" />
    </button>
  );
}

/** So many lines stand there before someone asks for the rest. */
const first = 5;

export function Lines({
  lines,
  inTrip = false,
  whole = false,
}: {
  lines: readonly Line[];
  inTrip?: boolean;
  whole?: boolean;
}) {
  const t = useTranslations('line');
  const [isOpen, setOpen] = useState(whole);
  // One more is no shorter than the button that would hide it.
  const isLong = !whole && lines.length > first + 1;
  const some = isLong && !isOpen ? lines.slice(0, first) : lines;
  return (
    <>
      <ul className="d-lines">
        {some.map((line) => (
          <Row key={line.key} line={line} inTrip={inTrip} />
        ))}
      </ul>
      {isLong && (
        <Fold isOpen={isOpen} onOpen={setOpen}>
          {isOpen ? t('less') : t('more', { count: lines.length - first })}
        </Fold>
      )}
    </>
  );
}

function Fold({
  isOpen,
  onOpen,
  children,
}: {
  isOpen: boolean;
  onOpen: (open: boolean) => void;
  children: string;
}) {
  const settle = useSettle();
  return (
    <button
      type="button"
      className="d-fold"
      aria-expanded={isOpen}
      onClick={() => {
        onOpen(!isOpen);
        settle();
      }}
    >
      {children}
      <Icon name="down" />
    </button>
  );
}

/** Finished lines, folded into one. */
export function Finished({ lines, label }: { lines: readonly Line[]; label: string }) {
  const [isOpen, setOpen] = useState(false);
  if (!lines.length) return null;
  return (
    <div>
      <Fold isOpen={isOpen} onOpen={setOpen}>
        {label}
      </Fold>
      {isOpen && <Lines lines={lines.slice(0, 200)} />}
    </div>
  );
}
