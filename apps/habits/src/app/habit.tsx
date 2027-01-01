import { useNavigate, useRouter } from '@tanstack/react-router';
import { stepBack } from '@tupa/app-web/app/back';
import { useSheets } from '@tupa/app-web/form';
import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { Empty, SyncNote } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { addDays, dayRange } from '@tupa/app-web/time';
import { Button, Checkbox, Grow, Icon, RollingNumber, Stepper, toast } from '@tupa/controls';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { endBreak, removeHabit } from '../core/actions';
import {
  hardestDay,
  isDone,
  isResting,
  keptIn,
  keptLately,
  lately,
  most,
  rhythmOn,
  rowOf,
  usualTime,
  type Habit,
} from '../core/model';
import { BreakSheet } from './break-sheet';
import { Calendar } from './calendar';
import { HabitForm } from './habit-form';
import { OwnWindow } from './house';
import { iconFor } from './icons';
import { useKept } from './keep';
import { Year } from './marks';
import { useWords } from './words';

export function HabitPage({ habitId }: { habitId: string }) {
  const t = useTranslations();
  const navigate = useNavigate();
  const { house } = useKept();
  const habit = house.habits.find(({ id }) => id === habitId);
  if (!habit)
    return (
      <div className="h-page">
        <div className="a-main" data-page>
          <Empty
            title={t('habit.missing')}
            action={t('common.back')}
            onAction={() => void navigate({ to: '/', replace: true })}
          />
        </div>
      </div>
    );
  return <Page habit={habit} />;
}

function Page({ habit }: { habit: Habit }) {
  const t = useTranslations();
  const router = useRouter();
  const navigate = useNavigate();
  const show = useSheets();
  const store = useRecords();
  const { now, weekStart } = useKept();
  const back = () => {
    if (!stepBack(router, (href) => /^\/habits\/?(\?|$)/.test(href))) void navigate({ to: '/' });
  };
  const remove = async () => {
    // The page goes first. Without its habit it would say that nothing is here.
    await new Promise<void>((done) => {
      const stop = router.subscribe('onResolved', () => {
        stop();
        done();
      });
      back();
    });
    const undo = await removeHabit(store, habit);
    toast([t('common.deleted'), habit.title].join(' · '), { onUndo: () => void undo() });
  };
  const start = async () => {
    const undo = await endBreak(store, [habit], now);
    toast(t('rest.started', { count: 1, title: habit.title }), { onUndo: () => void undo() });
  };
  const year = keptIn(habit, addDays(now, -364), now, now);
  const rests = isResting(habit, now);
  return (
    <div className="h-page">
      <Bar
        title={habit.title}
        onBack={back}
        onEdit={() =>
          show((sheet) => <HabitForm {...sheet} habit={habit} onDelete={() => void remove()} />)
        }
      />
      <div className="a-main" data-page>
        <Head habit={habit} />
        <div className="h-columns">
          <Calendar habit={habit} />
          <div>
            {year.of > lately && (
              <section>
                <h2 className="t-heading">
                  {t(habit.from < addDays(now, -364) ? 'habit.year' : 'habit.whole')}
                </h2>
                <Year
                  {...{ habit, now, weekStart }}
                  label={t('habit.yearKept', { done: year.done, of: year.of })}
                />
              </section>
            )}
            <Known habit={habit} />
            <div className="h-actions">
              {rests ? (
                <Button onClick={() => void start()}>{t('rest.start')}</Button>
              ) : (
                <Button onClick={() => show((sheet) => <BreakSheet {...sheet} habit={habit} />)}>
                  {t('rest.take')}
                </Button>
              )}
            </div>
          </div>
        </div>
        <SyncNote />
      </div>
    </div>
  );
}

function Bar({ title, onBack, onEdit }: { title: string; onBack: () => void; onEdit: () => void }) {
  const t = useTranslations('common');
  const bar = useRef<HTMLDivElement>(null);
  const [isScrolled, setScrolled] = useState(false);
  useEffect(() => {
    const read = () => {
      const heading = document.querySelector('.h-page h1')?.getBoundingClientRect();
      setScrolled(Boolean(heading && heading.bottom < bar.current!.offsetHeight));
    };
    read();
    addEventListener('scroll', read, { passive: true });
    return () => removeEventListener('scroll', read);
  }, [title]);
  return (
    <div className="h-bar" ref={bar} data-scrolled={isScrolled || undefined}>
      <button type="button" className="h-round" aria-label={t('back')} onClick={onBack}>
        <Icon name="left" />
      </button>
      <b aria-hidden="true">{title}</b>
      <button type="button" className="h-round" aria-label={t('edit')} onClick={onEdit}>
        <Icon name="edit" />
      </button>
    </div>
  );
}

/** Which one it is, how it is going, and today. */
function Head({ habit }: { habit: Habit }) {
  const t = useTranslations('habit');
  const { now, weekStart, tick, toggle } = useKept();
  const words = useWords();
  const { count, times, days } = rhythmOn(habit, now);
  const on = days ? 'some' : 'all';
  const kept = keptLately(habit, now);
  const row = rowOf(habit, now, weekStart);
  const done = habit.marks.get(now);
  const rest = isResting(habit, now) && habit.rests.at(-1);
  // Chinese and Japanese have room behind their point.
  const gap = /^(zh|ja)/.test(useLocale()) ? '' : ' ';
  const b = (text: ReactNode) => <b>{text}</b>;
  const roll = (value: number) => () => <RollingNumber value={value} />;
  return (
    <header className="h-head">
      <OwnWindow {...kept} lit={isDone(habit, now)} />
      <div>
        <h1 className="t-title">{habit.title}</h1>
        <p>
          <Icon name={iconFor(habit)} />
          <span>
            {words.rhythm(rhythmOn(habit, now))} ·{' '}
            <span>{t('since', { day: words.since(habit.from) })}</span>
          </span>
        </p>
      </div>
      <div className="h-now">
        <Grow>
          <div>
            <p className="t-lead">
              {kept.of > 0
                ? t.rich(times ? 'keptTimes' : 'kept', { b, n: roll(kept.done), of: kept.of })
                : t.rich('begins', { b })}
              {row.now > 1 && (
                <>
                  {gap}
                  {t.rich(row.unit === 'week' ? 'weeks' : 'row', { b, on, n: roll(row.now) })}
                </>
              )}
              {row.longest > Math.max(1, row.now) && (
                <>
                  {gap}
                  {t(row.unit === 'week' ? 'longestWeeks' : 'longest', { on, count: row.longest })}
                </>
              )}
            </p>
            {rest ? (
              <p>{t('rests', { day: words.short(rest.from) })}</p>
            ) : count > 1 ? (
              <div className="h-today">
                <Stepper
                  value={done?.count ?? 0}
                  max={most.count}
                  onValueChange={(value) => tick(habit, now, () => value)}
                  labels={{ value: t('today'), less: t('less'), more: t('more') }}
                />
                <span>{t('ofToday', { count })}</span>
              </div>
            ) : (
              <Checkbox
                checked={isDone(habit, now)}
                onCheckedChange={(done) => toggle(habit, now, done)}
              >
                {t('doneToday')}
              </Checkbox>
            )}
          </div>
        </Grow>
      </div>
    </header>
  );
}

/** What the days have told, once there are enough of them. */
function Known({ habit }: { habit: Habit }) {
  const t = useTranslations('habit');
  const { house, now } = useKept();
  const words = useWords();
  const time = usualTime(habit, now);
  const hard = hardestDay(habit, now);
  const trips = house.trips.filter(
    ({ id, from }) => from <= now && from >= addDays(now, -364) && !habit.counted.includes(id),
  );
  const away = trips
    .flatMap(({ from, to }) => dayRange(from, to))
    .filter((day) => day <= now && day >= habit.from).length;
  const b = (text: ReactNode) => <b>{text}</b>;
  const all = [
    time !== undefined && t.rich('usual', { b, time: words.clock(time) }),
    hard && t.rich('hardest', { b, day: words.weekday(hard.day), done: hard.done, of: hard.of }),
    away > 0 && t.rich('away', { b, count: away }),
    habit.source && t.rich(`source.${habit.source}`, { b }),
  ].filter(Boolean);
  if (!all.length) return null;
  return (
    <ul className="h-known">
      {all.map((one, at) => (
        <li key={at}>{one}</li>
      ))}
    </ul>
  );
}
