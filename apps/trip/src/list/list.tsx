import { Checkbox, Icon, IconButton, TextField, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Living } from '@tupa/app-web/moment';
import { useRecords } from '@tupa/app-web/records';
import { useEffect, useRef, useState } from 'react';
import type { TaskRecord, TripView } from '../core/model';

/** Things to do before leaving. The field stays ready, so several can be typed in a row. */
export function List({ trip, focus }: { trip: TripView; focus: boolean }) {
  const t = useTranslations();
  const store = useRecords();
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) field.current?.focus({ preventScroll: true });
  }, [focus]);

  const add = async () => {
    const title = text.trim();
    if (!title) return;
    setText('');
    try {
      await store.write(trip.zoneId, [{ kind: 'create', type: 'tupa.task', payload: { title } }]);
    } catch {
      setText(title);
      toast(t('common.saveFailed'));
    }
  };
  const remove = async (id: string) => {
    await store.write(trip.zoneId, [{ kind: 'remove', id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id }]),
    });
  };
  // What is done folds up at the end the next time. A line never moves away under the finger.
  const [done] = useState(
    () => new Set(trip.tasks.filter((task) => task.payload.done).map((task) => task.id)),
  );
  const open = trip.tasks.filter((task) => !done.has(task.id));
  const folded = trip.tasks.filter((task) => done.has(task.id));
  const line = (task: TaskRecord) => (
    <Task key={task.id} trip={trip} task={task} onRemove={() => void remove(task.id)} />
  );
  const left = trip.tasks.filter((task) => !task.payload.done).length;

  return (
    <div className="list">
      <header>
        <h2 className="t-heading">
          {trip.tasks.length ? t('list.left', { count: left }) : t('list.empty')}
          {trip.tasks.length > 0 && !left && (
            <>
              {' '}
              <Living emoji="✨" move="glint" />
            </>
          )}
        </h2>
        {!trip.tasks.length && <p>{t(trip.readOnly ? 'trip.nothingYet' : 'list.emptyBody')}</p>}
      </header>
      <ul>{open.map(line)}</ul>
      {folded.length > 0 && (
        <details>
          <summary>
            {t('list.done', { count: folded.length })}
            <Icon name="down" />
          </summary>
          <ul>{folded.map(line)}</ul>
        </details>
      )}
      {!trip.readOnly && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <TextField
            ref={field}
            label={t('list.placeholder')}
            value={text}
            maxLength={300}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => setText(event.target.value)}
          />
          <IconButton type="submit" icon="plus" label={t('common.add')} disabled={!text.trim()} />
        </form>
      )}
    </div>
  );
}

/** The box ticks it off. The words can be changed where they stand. */
function Task({
  trip,
  task,
  onRemove,
}: {
  trip: TripView;
  task: TaskRecord;
  onRemove: () => void;
}) {
  const t = useTranslations();
  const store = useRecords();
  const { title, done = false } = task.payload;
  const [text, setText] = useState<string>();
  const save = async () => {
    const next = text?.trim();
    setText(undefined);
    if (!next || next === title) return;
    try {
      await store.write(trip.zoneId, [{ kind: 'update', id: task.id, patch: { title: next } }]);
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  return (
    <li data-done={done || undefined}>
      <Checkbox
        disabled={trip.readOnly}
        checked={done}
        onCheckedChange={(done) =>
          void store.write(trip.zoneId, [{ kind: 'update', id: task.id, patch: { done } }])
        }
      >
        <span className="unseen">{title}</span>
      </Checkbox>
      {text === undefined ? (
        <button
          type="button"
          className="task-words"
          disabled={trip.readOnly}
          aria-label={trip.readOnly ? title : t('list.edit', { title })}
          onClick={() => setText(title)}
        >
          <span>{title}</span>
        </button>
      ) : (
        <input
          className="task-words"
          // The person has just asked for it.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          aria-label={t('list.edit', { title })}
          value={text}
          maxLength={300}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => setText(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') setText(undefined);
          }}
        />
      )}
      {!trip.readOnly && (
        <button
          type="button"
          className="quiet"
          data-shown={text !== undefined || undefined}
          aria-label={t('list.remove', { title })}
          // The field keeps the focus until the click, so that the button does not go away under it.
          onPointerDown={(event) => event.preventDefault()}
          onClick={onRemove}
        >
          <Icon name="close" />
        </button>
      )}
    </li>
  );
}
