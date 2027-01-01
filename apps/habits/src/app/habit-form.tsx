import { Choices, FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import {
  Chip,
  Icon,
  Segmented,
  SelectField,
  Stepper,
  TextArea,
  calm,
  toast,
  type IconName,
} from '@tupa/controls';
import { useMemo, useRef, useState } from 'react';
import { addHabit, changeHabit, type HabitInput } from '../core/actions';
import {
  bookFileType,
  most,
  photoType,
  rhythmOn,
  type Habit,
  type Rhythm,
  type Source,
} from '../core/model';
import { iconOf, readSentence } from '../core/sentence';
import { habitIcons, iconFor } from './icons';
import { useKept } from './keep';
import { useWords } from './words';

type Often = 'daily' | 'days' | 'times';
/** What a hand has set. The words of the line decide about the rest. */
interface Hand {
  rhythm?: Rhythm;
  icon?: IconName;
  source?: Source | '';
}
/** Which icon says that another app may know about it. */
const sourceFor: Partial<Record<IconName, Source>> = { books: 'book', camera: 'photo' };
const oftenOf = ({ days, times }: Rhythm): Often => (times ? 'times' : days ? 'days' : 'daily');

/** One form for a new habit and for one that is there. */
export function HabitForm({
  habit,
  onDelete,
  ...sheet
}: OpenSheet & { habit?: Habit; onDelete?: () => void }) {
  const t = useTranslations();
  const store = useRecords();
  const words = useWords();
  const { now, weekStart } = useKept();
  const { records } = useSnapshot();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(habit?.title ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isWhole, setWhole] = useState(false);
  const [hand, setHand] = useState<Hand>(
    habit
      ? {
          rhythm: rhythmOn(habit, now),
          ...(habit.icon && { icon: habit.icon }),
          source: habit.source ?? '',
        }
      : {},
  );
  const set = (next: Hand) => setHand({ ...hand, ...next });
  // Only an app that has something to tell is offered.
  const known = useMemo(() => {
    const kinds = new Set(records.map(({ type }) => type));
    return [
      ...(kinds.has(bookFileType) ? ['book' as const] : []),
      ...(kinds.has(photoType) ? ['photo' as const] : []),
    ];
  }, [records]);

  const read = habit ? { title: text.trim() } : readSentence(text);
  // Set by hand, the words about how often stay in the name only when they say something else.
  const rhythm: Rhythm = hand.rhythm ?? read.rhythm ?? { count: 1 };
  const icon = hand.icon ?? iconOf(read.title);
  const guess = icon && sourceFor[icon];
  const source = hand.source ?? (guess && known.includes(guess) ? guess : '');
  const often = oftenOf(rhythm);
  const setOften = (next: Often) => {
    const { count } = rhythm;
    if (next === 'daily') set({ rhythm: { count } });
    if (next === 'days') set({ rhythm: { count, days: [1, 2, 3, 4, 5] } });
    if (next === 'times') set({ rhythm: { count: 1, times: 3 } });
  };
  const week = Array.from({ length: 7 }, (_, at) => (at + weekStart) % 7);

  const save = async () => {
    if (!text.trim()) {
      setError(t('error.title'));
      field.current?.focus();
      return false;
    }
    const input: HabitInput = { title: read.title, icon, rhythm, source: source || undefined };
    if (habit) await changeHabit(store, habit, input, now);
    else {
      const id = await addHabit(store, input, now);
      toast(t('form.added', { title: input.title }));
      // It can stand further down than the window shows.
      setTimeout(
        () =>
          document
            .querySelector(`[data-line="${id}"]`)
            ?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }),
        400,
      );
    }
    return true;
  };

  return (
    <FormSheet
      {...sheet}
      title={t(habit ? 'form.edit' : 'form.new')}
      onSave={save}
      {...(onDelete && {
        onDelete: () => {
          sheet.onClose();
          onDelete();
        },
      })}
    >
      <div className="h-what">
        <Icon name={iconFor({ icon })} />
        <TextArea
          ref={field}
          label={t(habit ? 'form.name' : 'form.title')}
          {...(!habit && { example: t('form.titleExample') })}
          rows={1}
          maxLength={most.title}
          autoComplete="off"
          value={text}
          error={error}
          onChange={(event) => {
            setText(event.target.value.replace(/\n/g, ' '));
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void Promise.resolve(save()).then((done) => done && sheet.onClose());
          }}
        />
      </div>
      {'rare' in read && read.rare && <p className="h-note">{t('form.rare')}</p>}
      <Choices label={t('form.often')}>
        <div className="h-often">
          <Segmented
            aria-label={t('form.often')}
            value={often}
            onValueChange={setOften}
            items={(['daily', 'days', 'times'] as const).map((value) => ({
              value,
              label: t(`form.${value}`),
            }))}
          />
        </div>
      </Choices>
      {often === 'days' && (
        <div className="h-weekday-chips" role="group" aria-label={t('form.days')}>
          {week.map((day) => (
            <Chip
              key={day}
              pressed={rhythm.days?.includes(day) ?? false}
              onPressedChange={(on) => {
                const days = [
                  ...(rhythm.days ?? []).filter((one) => one !== day),
                  ...(on ? [day] : []),
                ].sort((a, b) => a - b);
                // Never is no habit. All seven are every day.
                if (days.length) set({ rhythm: { count: rhythm.count, days } });
              }}
            >
              {words.weekday(day, 'short')}
            </Chip>
          ))}
        </div>
      )}
      {often === 'times' && (
        <div className="t-row">
          <span>{t('form.timesLabel')}</span>
          <Stepper
            min={1}
            max={6}
            value={rhythm.times!}
            onValueChange={(times) => set({ rhythm: { count: rhythm.count, times } })}
            labels={{ value: t('form.timesLabel'), less: t('form.less'), more: t('form.more') }}
          />
        </div>
      )}
      {(isWhole || rhythm.count > 1) && (
        <div className="t-row">
          <span>{t('form.count')}</span>
          <Stepper
            min={1}
            max={most.count}
            value={rhythm.count}
            onValueChange={(count) => set({ rhythm: { ...rhythm, count } })}
            labels={{ value: t('form.count'), less: t('form.less'), more: t('form.more') }}
          />
        </div>
      )}
      {(isWhole || source) && known.length > 0 && (
        <SelectField<Source | ''>
          label={t('form.source')}
          value={source}
          items={[
            { value: '', label: t('form.byHand') },
            ...known.map((one) => ({ value: one, label: t(`form.from.${one}`) })),
          ]}
          onValueChange={(source) => set({ source })}
        />
      )}
      {isWhole && (
        <Choices label={t('form.icon')}>
          <div className="h-icons" role="radiogroup" aria-label={t('form.icon')}>
            {habitIcons.map((one) => (
              <label key={one}>
                <input
                  type="radio"
                  name="icon"
                  aria-label={t(`icons.${one as 'books'}`)}
                  checked={icon === one}
                  onChange={() => set({ icon: one })}
                />
                <Icon name={one} />
              </label>
            ))}
          </div>
        </Choices>
      )}
      {!isWhole && (
        <button type="button" className="h-fold" onClick={() => setWhole(true)}>
          {t('common.more')}
          <Icon name="down" />
        </button>
      )}
    </FormSheet>
  );
}
