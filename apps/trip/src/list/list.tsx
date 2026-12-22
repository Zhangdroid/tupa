import { Button, Checkbox, Icon, TextField, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Living } from '@tupa/app-web/moment';
import { useRecords } from '@tupa/app-web/records';
import { useEffect, useRef, useState } from 'react';
import type { TripView } from '../core/model';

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
  // What is done goes to the end the next time. A line never moves away under the finger.
  const [done] = useState(
    () => new Set(trip.tasks.filter((task) => task.payload.done).map((task) => task.id)),
  );
  const tasks = [
    ...trip.tasks.filter((task) => !done.has(task.id)),
    ...trip.tasks.filter((task) => done.has(task.id)),
  ];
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
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            <Checkbox
              strike
              disabled={trip.readOnly}
              checked={task.payload.done ?? false}
              onCheckedChange={(done) =>
                void store.write(trip.zoneId, [{ kind: 'update', id: task.id, patch: { done } }])
              }
            >
              {task.payload.title}
            </Checkbox>
            {!trip.readOnly && (
              <button
                type="button"
                className="quiet"
                aria-label={t('list.remove', { title: task.payload.title })}
                onClick={() => void remove(task.id)}
              >
                <Icon name="close" />
              </button>
            )}
          </li>
        ))}
      </ul>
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
          <Button type="submit" disabled={!text.trim()}>
            {t('common.add')}
          </Button>
        </form>
      )}
    </div>
  );
}
