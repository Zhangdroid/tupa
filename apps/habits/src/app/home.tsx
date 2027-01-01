import { useSheets } from '@tupa/app-web/form';
import { OrderSheet } from '@tupa/app-web/form/order';
import { HomePage } from '@tupa/app-web/home';
import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { Living } from '@tupa/app-web/moment';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { SceneSlot } from '@tupa/app-web/scene';
import { SettingsSheet } from '@tupa/app-web/settings';
import { Button, Icon, Segmented, toast } from '@tupa/controls';
import { useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { addHabit, countTrip, endBreak, orderHabits } from '../core/actions';
import { briefOf, lastDays } from '../core/brief';
import { dayOf, type Day, type Habit } from '../core/model';
import { iconOf, readSentence } from '../core/sentence';
import { SettleProvider, useGlide } from './glide';
import { HabitForm } from './habit-form';
import { EmptyHouse, House } from './house';
import { useKept } from './keep';
import { Fold, Lines } from './line';
import { useWords } from './words';

export function Home() {
  const t = useTranslations();
  const show = useSheets();
  const { house } = useKept();
  const { sync } = useSnapshot();
  // Before the first answer of the server nobody knows whether there is nothing.
  const [isKnown, setKnown] = useState(sync !== 'syncing');
  if (!isKnown && sync !== 'syncing') setKnown(true);
  const hasHabits = house.habits.length > 0;
  return (
    <HomePage
      title={hasHabits ? t('home.title') : undefined}
      onSettings={() => show((sheet) => <SettingsSheet {...sheet} />)}
    >
      {hasHabits ? (
        <Week />
      ) : !isKnown ? (
        // Only a slow server shows it.
        <div className="none h-wait" aria-busy="true">
          <SceneSlot scene="arch" />
        </div>
      ) : (
        <Beginning />
      )}
    </HomePage>
  );
}

function Week() {
  const t = useTranslations('home');
  const { house, now, weekStart } = useKept();
  const words = useWords();
  const root = useGlide();
  const [, settle] = useReducer((times: number) => times + 1, 0);
  const [chosen, setChosen] = useState({ now, day: now });
  // After midnight the new day is the one to look at.
  if (chosen.now !== now) setChosen({ now, day: now });
  const days = useMemo(
    () => lastDays(now).map((day) => dayOf(house, day, now, weekStart)),
    [house, now, weekStart],
  );
  const choose = (day: string) => setChosen({ now, day });
  const day = days.find(({ day }) => day === chosen.day) ?? days.at(-1)!;
  return (
    <SettleProvider value={settle}>
      <div className="h-home" ref={root}>
        <header>
          <Greeting today={days.at(-1)!} />
          <div className="h-week">
            <House days={days} onChoose={choose} />
            <Segmented
              aria-label={t('days')}
              size="large"
              value={day.day}
              onValueChange={choose}
              items={days.map(({ day }) => ({
                value: day,
                label: (
                  <>
                    <small>{words.weekdayOf(day)}</small>
                    <span>{Number(day.slice(8))}</span>
                  </>
                ),
              }))}
            />
          </div>
        </header>
        <section data-group="day">
          <div className="h-top">
            <h2 className="t-heading" data-glide="day">
              {words.day(day.day)}
            </h2>
            {day.rows.length > 0 && <small>{t('lately')}</small>}
          </div>
          {day.rows.length > 0 ? (
            <Lines habits={day.rows} day={day.day} />
          ) : (
            // Of today the first sentence has said it.
            day.day !== now && day.week.length === 0 && <p className="h-nothing">{t('nothing')}</p>
          )}
          {day.week.length > 0 && (
            <>
              <div className="h-top">
                <h2 className="t-heading" data-glide="week">
                  {t(day.day === now ? 'week' : 'extra')}
                </h2>
                {!day.rows.length && <small>{t('lately')}</small>}
              </div>
              <Lines habits={day.week} day={day.day} />
            </>
          )}
          {day.day === now && <OrderButton habits={house.habits} />}
          {day.trip && <Trip trip={day.trip} habits={house.habits} />}
          {day.others.length > 0 && (
            <Fold id="others" label={t('others', { count: day.others.length })}>
              <Lines habits={day.others} day={day.day} />
            </Fold>
          )}
          {day.day === now && day.resting.length > 0 && (
            <Fold id="resting" label={t('resting', { count: day.resting.length })}>
              <Resting habits={day.resting} />
            </Fold>
          )}
        </section>
      </div>
    </SettleProvider>
  );
}

/** One or two habits have no order that matters. */
function OrderButton({ habits }: { habits: readonly Habit[] }) {
  const t = useTranslations();
  const store = useRecords();
  const show = useSheets();
  const isOwn = habits.some(({ record }) => typeof record.payload.order === 'number');
  if (habits.length < 3) return null;
  return (
    <Button
      variant="ghost"
      className="h-order"
      data-glide="order"
      onClick={() =>
        show((sheet) => (
          <OrderSheet
            {...sheet}
            items={habits}
            onSave={(ids) => orderHabits(store, habits, ids)}
            {...(isOwn && {
              onReset: { label: t('home.byTime'), run: () => orderHabits(store, habits) },
            })}
          />
        ))
      }
    >
      {t('order.change')}
    </Button>
  );
}

/** How the day stands, and one thing that is worth knowing now. */
function Greeting({ today }: { today: Day }) {
  const t = useTranslations('brief');
  const locale = useLocale();
  const { house, now, weekStart } = useKept();
  const { brief, notice } = briefOf(house, today, now, weekStart);
  const b = (text: ReactNode) => <b>{text}</b>;
  // A shorter sentence keeps the room of the longer one, so the list stays below the finger.
  const words = useRef<HTMLParagraphElement>(null);
  const tallest = useRef({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const { style, offsetWidth: width } = words.current!;
    if (tallest.current.width !== width) tallest.current = { width, height: 0 };
    style.minHeight = '';
    tallest.current.height = Math.max(tallest.current.height, words.current!.offsetHeight);
    style.minHeight = `${tallest.current.height}px`;
  });
  return (
    <p ref={words} className="t-title h-greeting" aria-live="polite">
      <span>
        {brief.say === 'open' && t.rich('open', { b, count: brief.count })}
        {brief.say === 'resting' && t.rich('resting', { b })}
        {brief.say === 'free' && t.rich('free', { b })}
        {brief.say === 'allDone' && (
          <>
            {t.rich('allDone', { b, count: brief.count })} <Living emoji="✨" move="glint" />
          </>
        )}
      </span>
      {/* A sentence begins on a line of its own before it breaks. Chinese has room behind its point. */}
      {!/^(zh|ja)/.test(locale) && ' '}
      {notice && (
        <span>
          {notice.say === 'trip' && t.rich('trip', { b, title: notice.title })}
          {notice.say === 'week' && t.rich('week', { b, done: notice.done, of: notice.of })}
          {notice.say === 'first' && t.rich('first', { b })}
        </span>
      )}
    </p>
  );
}

/** Whether the days of a trip count. Somebody may keep running wherever they are. */
function Trip({ trip, habits }: { trip: NonNullable<Day['trip']>; habits: readonly Habit[] }) {
  const t = useTranslations('trip');
  const common = useTranslations('common');
  const store = useRecords();
  const count = (counts: boolean) =>
    countTrip(store, habits, trip.id, counts).catch(() => toast(common('saveFailed')));
  return (
    <div className="h-trip">
      <Icon name="suitcase" />
      <span>{t(trip.counts ? 'counts' : 'left', { title: trip.title })}</span>
      <Button onClick={() => void count(!trip.counts)}>
        {t(trip.counts ? 'leaveOut' : 'countToo')}
      </Button>
    </div>
  );
}

function Resting({ habits }: { habits: readonly Habit[] }) {
  const t = useTranslations('rest');
  const store = useRecords();
  const { now } = useKept();
  const words = useWords();
  const since = (habit: Habit) => habit.rests.at(-1)!.from;
  const sorted = habits.toSorted((a, b) => since(b).localeCompare(since(a)));
  // Those that began a break together also end it together. What rests for months stays.
  const together = sorted.filter((habit) => since(habit) === since(sorted[0]!));
  const start = async (some: readonly Habit[]) => {
    const undo = await endBreak(store, some, now);
    toast(t('started', { count: some.length, title: some[0]!.title }), {
      onUndo: () => void undo(),
    });
  };
  return (
    <>
      <ul className="h-resting">
        {sorted.map((habit) => (
          // It does not fly from here into the list.
          <li key={habit.id} data-line={`resting ${habit.id}`}>
            <span>
              <b>{habit.title}</b>
              <small>{t('since', { day: words.short(since(habit)) })}</small>
            </span>
            <Button onClick={() => void start([habit])}>{t('start')}</Button>
          </li>
        ))}
      </ul>
      {together.length > 1 && (
        <Button onClick={() => void start(together)}>
          {t('startAll', { count: together.length })}
        </Button>
      )}
    </>
  );
}

const ready = ['read', 'run', 'water', 'stretch'] as const;

/** Nothing yet: a picture, a sentence and four habits that one touch begins. */
function Beginning() {
  const t = useTranslations();
  const show = useSheets();
  const store = useRecords();
  const { now } = useKept();
  const words = useWords();
  return (
    <div className="h-begin">
      <EmptyHouse days={lastDays(now)} />
      <div>
        <h1 className="t-title">{t('home.empty')}</h1>
        <p>{t('home.emptyBody')}</p>
        <div className="h-ready" role="group" aria-label={t('home.ready')}>
          {ready.map((key) => {
            const { title, rhythm = { count: 1 } } = readSentence(t(`ready.${key}`));
            return (
              <button
                key={key}
                type="button"
                className="h-suggestion"
                onClick={() =>
                  void addHabit(store, { title, rhythm, icon: iconOf(title) }, now).then(
                    () => toast(t('form.added', { title })),
                    () => toast(t('common.saveFailed')),
                  )
                }
              >
                <Icon name="plus" />
                <span>{title}</span>
                <small>{words.rhythm(rhythm)}</small>
              </button>
            );
          })}
        </div>
        <Button variant="primary" onClick={() => show((sheet) => <HabitForm {...sheet} />)}>
          {t('nav.item')}
        </Button>
      </div>
    </div>
  );
}
