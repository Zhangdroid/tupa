import { Link } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { Checkbox, Icon, RollingNumber, toast } from '@tupa/controls';
import { Fragment, useState, type ReactNode } from 'react';
import { isDone, keptLately, rhythmOn, type Habit } from '../core/model';
import { useSettle } from './glide';
import { useKept } from './keep';
import { Lately } from './marks';
import { useWords } from './words';

/** One more with each touch, such as a glass of water. The box fills up. */
export function CountBox({ habit, day }: { habit: Habit; day: string }) {
  const t = useTranslations('line');
  const words = useTranslations('words');
  const { tick } = useKept();
  const { count } = rhythmOn(habit, day);
  const done = habit.marks.get(day)?.count ?? 0;
  return (
    <button
      type="button"
      className="h-count"
      data-full={done >= count || undefined}
      aria-label={t('more', { title: habit.title, done, count })}
      onClick={() => {
        tick(habit, day, (now) => now + 1);
        // Who touches a full one may have meant to empty it.
        if (done >= count)
          toast([habit.title, words('of', { done: done + 1, count })].join(' · '), {
            onUndo: () => tick(habit, day, (now) => now - 1),
          });
      }}
    >
      <span style={{ '--part': Math.min(1, done / count) } as object}>
        <Icon name={done >= count ? 'check' : 'plus'} />
      </span>
    </button>
  );
}

function Row({ habit, day }: { habit: Habit; day: string }) {
  const t = useTranslations('line');
  const { now, weekStart, toggle } = useKept();
  const words = useWords();
  const { count } = rhythmOn(habit, day);
  const kept = keptLately(habit, now);
  return (
    <li data-line={habit.id} data-done={isDone(habit, day) || undefined}>
      {count > 1 ? (
        <CountBox habit={habit} day={day} />
      ) : (
        <Checkbox checked={isDone(habit, day)} onCheckedChange={(done) => toggle(habit, day, done)}>
          <span className="a-unseen">{habit.title}</span>
        </Checkbox>
      )}
      <div className="h-words">
        {/* Its area reaches over the whole line. */}
        <Link
          to="/$habitId"
          params={{ habitId: habit.id }}
          aria-label={t('open', { title: habit.title })}
        >
          <b>{habit.title}</b>
          <small>
            {words.about(habit, day, now, weekStart).map((one, at) => (
              <Fragment key={at}>
                {at > 0 && ' · '}
                <span>{one}</span>
              </Fragment>
            ))}
          </small>
        </Link>
      </div>
      <Lately habit={habit} now={now} />
      <span className="h-kept">
        {kept.of > 0 &&
          t.rich('kept', {
            of: kept.of,
            b: () => (
              <b>
                <RollingNumber value={kept.done} />
              </b>
            ),
          })}
      </span>
    </li>
  );
}

export const Lines = ({
  habits,
  day,
  group,
}: {
  habits: readonly Habit[];
  day: string;
  group: 'daily' | 'weekly' | 'others';
}) => (
  <ul className="h-lines" data-group={group}>
    {habits.map((habit) => (
      <Row key={habit.id} habit={habit} day={day} />
    ))}
  </ul>
);

/** What nobody has to look at now, folded into one line. */
export function Fold({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const settle = useSettle();
  const [isOpen, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="h-fold"
        data-glide={id}
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
          settle();
        }}
      >
        {label}
        <Icon name="down" />
      </button>
      {isOpen && children}
    </div>
  );
}
