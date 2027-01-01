import { Choices, FieldPair, FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { addDays, daysBetween } from '@tupa/app-web/time';
import { useDictation, voiceIs } from '@tupa/voice';
import { VoiceLine } from '@tupa/app-web/voice/line';
import {
  Button,
  Checkbox,
  Chip,
  DateField,
  Icon,
  SelectField,
  TextArea,
  TimeField,
  toast,
} from '@tupa/controls';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  addTasks,
  changeTask,
  longestTitle,
  removeTask,
  tomorrow,
  type TaskInput,
} from '../core/actions';
import { readTrips, type Line } from '../core/model';
import { nextTime, type Repeat } from '../core/repeat';
import { linesOf, readSentence } from '../core/sentence';
import { askToRemind, reminding } from './remind';
import { useBoard } from './board';
import { useWords } from './words';

/** Either a day or so many days before the trip, or neither. */
interface When {
  day?: string | undefined;
  lead?: number | undefined;
}
/** What a hand has set. The words of the line decide about the rest. */
interface Hand {
  when?: When;
  time?: string;
  repeat?: Repeat | null;
  tripId?: string;
}

const rhythms: (Repeat | null)[] = [
  null,
  { unit: 'day', every: 1 },
  { unit: 'week', every: 1, days: [1, 2, 3, 4, 5] },
  { unit: 'week', every: 1 },
  { unit: 'week', every: 2 },
  { unit: 'month', every: 1 },
  { unit: 'year', every: 1 },
];
const keyOf = (repeat: Repeat | null | undefined) =>
  repeat ? [repeat.unit, repeat.every, ...(repeat.days ?? [])].join(' ') : '';
const leads = [1, 3, 7];

/** One form for a new line and for one that is there. */
export function TaskForm({ line, ...sheet }: OpenSheet & { line?: Line }) {
  const t = useTranslations();
  const region = useRegion();
  const store = useRecords();
  const { day: now, clock, board } = useBoard();
  const words = useWords(now);
  const { records, zones } = useSnapshot();
  // A trip may arrive from the server while the form is open.
  const trips = useMemo(() => {
    const all = readTrips(records, zones, now);
    // A line can belong to a trip that is over.
    return line?.trip && !all.some(({ id }) => id === line.trip!.id) ? [line.trip, ...all] : all;
  }, [records, zones, now, line]);
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(line?.title ?? '');
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const voice = useDictation({
    language: region,
    onText: (heard) => {
      setText(heard);
      setError(null);
    },
  });
  const { stop: hush } = voice;
  useEffect(() => {
    if (!sheet.open) hush();
  }, [sheet.open, hush]);
  const [reminds, setReminds] = useState(reminding);
  const [asked] = useState(reminds === 'default');
  const [notes, setNotes] = useState(line?.notes ?? '');
  const [hand, setHand] = useState<Hand>(
    line
      ? {
          when: line.lead === undefined ? { day: line.day } : { lead: line.lead },
          ...{ time: line.time ?? '', repeat: line.repeat ?? null, tripId: line.trip?.id ?? '' },
        }
      : {},
  );
  const [isWhole, setWhole] = useState(false);
  const [onList, setOnList] = useState(line?.shared ?? false);
  const [added, setAdded] = useState<{ id: string; title: string; when: string }[]>([]);
  const set = (next: Hand) => setHand({ ...hand, ...next });

  const monthFirst =
    new Intl.DateTimeFormat(region).formatToParts(0).find(({ type }) => type !== 'literal')
      ?.type === 'month';
  const names = trips.map(({ id, title, places }) => ({ id, names: [title, ...places] }));
  const read = (words: string) =>
    line
      ? { title: words.trim() }
      : readSentence(words, { today: now, now: clock, monthFirst, trips: names });

  /** The words and the hand together. */
  const inputOf = (words: string): TaskInput => {
    const own = read(words);
    const trip = trips.find(({ id }) => id === (hand.tripId ?? own.tripId));
    // “Tomorrow” stays in the words when somebody says that it is no day.
    const isWord = hand.when && hand.when.day === undefined && own.day;
    const when: When = hand.when ?? { day: own.day, lead: own.lead };
    const lead = trip?.from ? when.lead : undefined;
    const canRepeat = lead === undefined && (!trip || trip.shared || trip.locked) && !onList;
    const repeat = canRepeat ? (hand.repeat === undefined ? own.repeat : hand.repeat) : null;
    const time = (hand.time ?? own.time) || undefined;
    const day = lead === undefined ? when.day : undefined;
    return {
      title: isWord ? words.trim() : own.title,
      ...{ notes, lead, trip, onList: trip?.shared ? onList : undefined },
      ...{ day, time: day ? time : undefined },
      repeat: day && repeat ? { ...repeat, from: day } : undefined,
    };
  };
  const input = inputOf(text);
  const { trip, lead } = input;
  const day = lead === undefined ? input.day : addDays(trip!.from, -lead);
  const canRepeat = lead === undefined && (!trip || trip.shared || trip.locked) && !onList;

  const add = async (all: readonly TaskInput[]) => {
    const ids = await addTasks(store, all);
    setAdded([
      ...added,
      ...all.map((one, at) => ({ id: ids[at]!.id, title: one.title, when: words.place(one) })),
    ]);
    setText('');
    setNotes('');
    // The next one may be for another day, but often it is for the same trip.
    setHand(hand.tripId ? { tripId: hand.tripId } : {});
    return ids;
  };
  const check = () => {
    if (text.trim()) return true;
    setError(t('error.title'));
    field.current?.focus();
    return false;
  };
  const save = async () => {
    hush();
    // After some lines were kept with Enter, the button only closes.
    if (!line && added.length && !text.trim()) return true;
    if (!check()) return false;
    if (line) await changeTask(store, line, input);
    else {
      await addTasks(store, [input]);
      // It can stand further down than the window shows.
      toast(`${t('common.saved')} · ${words.place({ ...input, day, lead: undefined })}`);
    }
    return true;
  };
  const keep = async () => {
    // The first Enter ends the listening, so that the last words are not lost.
    if (voiceIs(voice).busy) return hush();
    if (!check()) return;
    try {
      if (!line) {
        await add([input]);
        return;
      }
      await changeTask(store, line, input);
      sheet.onClose();
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const paste = async (list: readonly string[]) => {
    try {
      const ids = await add(list.map(inputOf));
      toast(t('form.pasted', { count: list.length }), {
        onUndo: () => {
          const gone = new Set(ids.map(({ id }) => id));
          setAdded((now) => now.filter(({ id }) => !gone.has(id)));
          for (const [zoneId, some] of Map.groupBy(ids, ({ zoneId }) => zoneId))
            void store.write(
              zoneId,
              some.map(({ id }) => ({ kind: 'remove', id })),
            );
        },
      });
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const remove = async () => {
    sheet.onClose();
    const undo = await removeTask(store, line!);
    toast(t('common.deleted'), { onUndo: () => void undo() });
  };

  // What people choose most: the next days, or for a trip the days before it. The field has the others.
  const saturday = nextTime({ unit: 'week', every: 1, days: [6] }, now);
  const near = [now, tomorrow(now), ...(saturday > tomorrow(now) ? [saturday] : [])];
  const left = trip?.from ? daysBetween(now, trip.from) : -1;
  const before = leads.filter((count) => count <= left);
  if (lead !== undefined && !before.includes(lead)) before.push(lead);
  const isOwnRhythm = !rhythms.some((one) => keyOf(one) === keyOf(input.repeat));

  const write = (text: string) => {
    setText(text);
    setError(null);
  };
  const what = {
    ...{ ref: field, value: text, maxLength: longestTitle, autoComplete: 'off' },
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
      event.preventDefault();
      void keep();
    },
  };

  return (
    <FormSheet
      {...sheet}
      title={t(line ? 'form.edit' : 'form.new')}
      onSave={save}
      {...(!line && added.length > 0 && !text.trim() && { saveLabel: t('common.done') })}
      {...(line && { onDelete: () => void remove() })}
    >
      {added.length > 0 && (
        <ul className="d-added">
          {added.slice(-4).map(({ id, title, when }) => (
            <li key={id}>
              <Icon name="check" />
              <span>{title}</span>
              {when && <small>{when}</small>}
            </li>
          ))}
        </ul>
      )}
      {line ? (
        <TextArea
          {...what}
          label={t('form.what')}
          rows={1}
          enterKeyHint="done"
          error={error}
          onChange={(event) => write(event.target.value.replace(/\n/g, ' '))}
        />
      ) : (
        <VoiceLine
          {...what}
          voice={voice}
          box={box}
          label={t('form.title')}
          example={t('form.titleExample')}
          enterKeyHint="next"
          error={error}
          onChange={write}
          onPaste={(event) => {
            const list = linesOf(event.clipboardData.getData('text/plain'));
            if (text.trim() || list.length < 2) return;
            event.preventDefault();
            void paste(list);
          }}
        />
      )}
      <Choices label={t('form.when')}>
        <Chip pressed={!day} onPressedChange={() => set({ when: {}, repeat: null })}>
          {t('home.any')}
        </Chip>
        {(before.length ? [] : near).map((one, at) => (
          <Chip
            key={one}
            pressed={lead === undefined && day === one}
            onPressedChange={() => set({ when: { day: one } })}
          >
            {at === 0 ? t('common.today') : at === 1 ? t('common.tomorrow') : words.weekday(one)}
          </Chip>
        ))}
        {before.map((count) => (
          <Chip
            key={count}
            pressed={lead === count}
            onPressedChange={() => set({ when: { lead: count } })}
          >
            {words.lead(count)}
          </Chip>
        ))}
      </Choices>
      <FieldPair>
        <DateField
          label={t('form.day')}
          value={day ?? ''}
          onValueChange={(day) => set({ when: { day: day || undefined } })}
          locale={region}
        />
        <TimeField
          label={t('form.time')}
          value={input.time ?? ''}
          onValueChange={(time) =>
            // A time belongs to a day, so one without it means the next time that the clock shows it.
            set({
              time,
              ...(time &&
                (!input.day || lead !== undefined) && {
                  when: { day: time > clock ? now : tomorrow(now) },
                }),
            })
          }
          clearLabel={t('form.noTime')}
          locale={region}
        />
      </FieldPair>
      {/* Asked where it is about a time, and only until someone has answered. */}
      {input.time && reminds === 'granted' && asked && (
        <p className="d-when" role="status">
          {t('form.reminded')}
        </p>
      )}
      {input.time && reminds === 'default' && (
        <div className="d-remind">
          <Button onClick={() => void askToRemind().then(setReminds)}>{t('form.remind')}</Button>
          <small>{t('form.remindNote')}</small>
        </div>
      )}
      {trips.length > 0 && (isWhole || trip) && (
        <SelectField
          label={t('form.trip')}
          value={trip?.id ?? ''}
          items={[
            { value: '', label: t('form.noTrip') },
            ...trips.map(({ id, title }) => ({ value: id, label: title })),
          ]}
          onValueChange={(tripId) => set({ tripId })}
        />
      )}
      {trip?.shared && !trip.locked && (
        <Checkbox checked={onList} onCheckedChange={setOnList}>
          {t('form.onList')}
        </Checkbox>
      )}
      {canRepeat && (isWhole || input.repeat) && (
        <SelectField
          label={t('form.repeat')}
          value={keyOf(input.repeat)}
          items={[
            ...rhythms.map((one) => ({
              value: keyOf(one),
              label: one ? words.repeat(one) : t('form.never'),
            })),
            ...(isOwnRhythm && input.repeat
              ? [{ value: keyOf(input.repeat), label: words.repeat(input.repeat) }]
              : []),
          ]}
          onValueChange={(key) => {
            const repeat = rhythms.find((one) => keyOf(one) === key) ?? null;
            set({
              repeat,
              ...(repeat && {
                when: { day: input.day ?? nextTime({ ...repeat, from: now }, addDays(now, -1)) },
              }),
            });
          }}
        />
      )}
      {(isWhole || notes) && (
        <TextArea
          label={t('form.notes')}
          maxLength={4000}
          rows={2}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      )}
      {!isWhole && (
        <button type="button" className="d-fold" onClick={() => setWhole(true)}>
          {t('common.more')}
          <Icon name="down" />
        </button>
      )}
      {/* What was done long ago is told by the app only here. */}
      {line?.done && line.doneDay && line.doneDay < now && board.before.length > 0 && (
        <p className="d-when">{t('form.doneOn', { day: words.short(line.doneDay) })}</p>
      )}
    </FormSheet>
  );
}
