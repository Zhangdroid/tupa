import { homeCurrency } from '@tupa/account/preferences';
import { useUnderstanding } from '@tupa/assistant';
import {
  afterPress,
  Button,
  calm,
  Grow,
  Icon,
  IconChoice,
  Menu,
  TextArea,
  toast,
} from '@tupa/controls';
import { Choices, FormSheet } from '@tupa/app-web/form';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { languageName, spoken, useDictation } from '@tupa/app-web/voice';
import { useEffect, useRef, useState } from 'react';
import { useFormats } from '../app/format';
import { kindIcons } from '../app/kinds';
import { useTrip, useTrips } from '../app/trips';
import { addTask, saveStop, type Undo } from '../core/actions';
import { ideasFor } from '../core/pauses';
import { type AddKind, fill } from '../core/fill';
import { isLink } from '../core/link';
import {
  type IdeaRecord,
  kindOf,
  type PurchaseRecord,
  stopKinds,
  type TripSummary,
  type TripView,
} from '../core/model';
import {
  type Draft,
  firstOf,
  isRefund,
  readSentence,
  readTrip,
  type SentenceContext,
} from '../core/sentence';
import { refundable } from '../core/refund';
import { localClock } from '@tupa/app-web/time';
import { today } from '../core/time';
import { understand } from '../core/understand';
import { showPlan } from '../plan/day-rail';
import { useChecked } from './checked';
import { AmountFields, ExpenseFields, useExpense } from './expense-fields';
import type { FormRequest } from './sheets';
import { StopFields, useStop } from './stop-fields';
import { keepWords } from './kept-words';

/** Someone who pauses this long, in ms, has written something worth a form. */
const PAUSE = 700;

/**
 * Everything that is added to a trip starts here. A line, written or said, fills in the form below
 * it. The same form can be filled in by hand, and what someone chose by hand stays.
 */
export function AddSheet({
  open,
  onClose,
  onReopen,
  trip,
  day,
  time,
  as,
  home = false,
  line = '',
  onOther,
}: {
  open: boolean;
  onClose: () => void;
  onReopen?: (() => void) | undefined;
  trip: TripView;
  /** The day that a plan without one goes to. */
  day?: string | undefined;
  /** When a free stretch of that day begins. */
  time?: string | undefined;
  /** It was opened for one kind. */
  as?: AddKind | undefined;
  /** It stands on the first screen, where a new trip can be started too. */
  home?: boolean | undefined;
  /** What is still to add from a line that held several things. */
  line?: string | undefined;
  onOther: (request: FormRequest) => void;
}) {
  const t = useTranslations();
  const region = useRegion();
  const formats = useFormats();
  const store = useRecords();
  const [text, setText] = useState(line);
  /** Its facts are in the fields already, so it only is a name now. */
  const [settled, setSettled] = useState('');
  const [chosen, setChosen] = useState<AddKind | undefined>(as);
  const [known, setKnown] = useState<AddKind>();
  const box = useRef<HTMLDivElement>(null);

  const me = trip.me ?? trip.people[0];
  const context: SentenceContext = {
    today: today(trip.timeZone),
    startDay: trip.details.startDay,
    endDay: trip.details.endDay,
    currency: trip.details.currency ?? homeCurrency(),
    people: [...(me ? [me] : []), ...trip.people.filter((person) => person !== me)].map(
      ({ id, payload }) => ({ id, name: payload.name }),
    ),
    monthFirst:
      // The year can stand before both.
      new Intl.DateTimeFormat(region)
        .formatToParts(0)
        .find(({ type }) => type === 'month' || type === 'day')?.type === 'month',
    spends: chosen === 'expense',
    // On another day of the trip a small hour belongs to that day.
    ...(day && day !== today(trip.timeZone)
      ? {}
      : { clock: localClock(new Date().toISOString(), trip.timeZone) }),
  };
  /** What stood there before letters that are still becoming a Chinese or Japanese word. */
  const [composing, setComposing] = useState<string>();
  const words = composing ?? text;
  /** One line can hold a whole day. The form takes one plan after the other. */
  const [kept, setKept] = useState('');
  const { first, rest } =
    words === settled || chosen === 'task' ? { first: words, rest: kept } : firstOf(words, context);
  const quick = words === settled ? undefined : readSentence(first, context);
  /** What a model read in the same words. It comes later and knows more ways to say things. */
  const [better, setBetter] = useState<{ text: string; draft: Draft }>();
  const draft = quick && better?.text === first ? better.draft : quick;
  const read = fill(draft, known);
  /** On the first screen the words can begin a trip of their own. */
  const begins =
    home && !chosen && words !== settled && words.length <= 300
      ? readTrip(words, context)
      : undefined;
  const journey = begins?.isNamed ? begins : undefined;
  const kind = journey ? undefined : (chosen ?? read.kind ?? known);
  const stop = useStop({
    trip,
    day,
    time,
    kind: kind === 'expense' || kind === 'task' ? undefined : kind,
    read: read.stop,
    onName: (name) => {
      if (!text.trim() || text === stop.values.number) write(name);
    },
  });
  const expense = useExpense({ trip, read: read.expense });
  // On the first screen a plan goes to the trip that is on. Its day may belong to another one.
  const named = home && stop.isSaid('day') ? stop.values.day : '';
  const trips = useTrips();
  const lies = ({ details: { startDay, endDay = startDay } }: TripSummary) =>
    Boolean(named && startDay && startDay <= named && named <= endDay!);
  const other = useTrip(
    !named || lies(trip) ? undefined : trips.find((one) => !one.readOnly && lies(one))?.record.id,
  );

  // Another sentence begins, and what the one before said no longer counts.
  const [anew, setAnew] = useState(false);
  if (anew && speaks(read)) {
    setAnew(false);
    setKnown(undefined);
    stop.forget();
    expense.forget();
  }

  /** Words whose meaning is in the fields go. */
  const name = !draft || (kind === 'task' && draft.form !== 'task') ? text.trim() : nameOf(draft);
  /** Money that came back makes the expense smaller that it belongs to. */
  const refund = kind === 'expense' && isRefund(name);
  const lowered = refund
    ? refundable(trip.purchases, name, expense.values.currency, expense.minor)
    : [];
  const lower = async (purchase: PurchaseRecord) => {
    if (!expense.amount.check() || !expense.minor) return;
    onClose();
    if (expense.minor < purchase.payload.purchase.totalMinor)
      return onOther({ kind: 'expense', trip, purchase, refund: expense.minor });
    await store.write(trip.zoneId, [{ kind: 'remove', id: purchase.id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id: purchase.id }]),
    });
  };
  /** The words from which the name was made. */
  const whole = useRef({ name: '', text: '' });
  /** A name without anything to read in it. */
  const write = (name: string) => {
    setText(name);
    setSettled(name);
  };

  /* A model reads the words too, if the person or the server has one */
  const ask = useUnderstanding();
  const asked = useRef<{ line: string; stop: AbortController }>(undefined);
  const consult = (line: string) => {
    if (!ask || asked.current?.line === line || !isSentence(line)) return;
    asked.current?.stop.abort();
    const stop = new AbortController();
    asked.current = { line, stop };
    const before = known;
    void understand(ask, line, context, readSentence(line, context), stop.signal).then((draft) => {
      if (draft && !stop.signal.aborted) latest.current.accept(line, draft, before);
    });
  };
  const accept = (line: string, draft: Draft, before: AddKind | undefined) => {
    if (first === line) return setBetter({ text: line, draft });
    // The words are gone already. Another name or another sentence counts more than the answer.
    if (text !== settled || whole.current.text !== line || kind === 'task') return;
    const found = fill(draft, before);
    stop.learn(found.stop);
    expense.learn(found.expense);
    if (found.kind) setKnown(found.kind);
    const name = nameOf(draft);
    if (!name) return;
    whole.current = { name, text: line };
    write(name);
  };
  const settle = () => {
    // Without a name the words stay, so that nobody wonders where they went.
    if (!draft || kind === 'task' || !name || journey) return;
    consult(first);
    setKept(rest);
    stop.settle();
    expense.settle();
    if (read.kind) setKnown(read.kind);
    whole.current = { name, text: first };
    if (name !== text) box.current?.setAttribute('data-settles', '');
    write(name);
  };

  /* Speaking */
  const before = useRef('');
  const voice = useDictation({
    language: region,
    onText: (heard) => {
      const own = readSentence(heard, context);
      // "With Mia" goes on. "Museum on Saturday" is something else.
      const other = Boolean(known && own?.title && speaks(fill(own, undefined)));
      if (other) setAnew(true);
      setText([!other && before.current, heard].filter(Boolean).join(' '));
    },
  });
  const { stop: hush } = voice;
  // The last words are still on their way while it finishes.
  const listening = ['listening', 'listeningOnline', 'finishing'].includes(voice.state);
  const busy = listening || ['asking', 'waiting', 'fetching', 'slow'].includes(voice.state);
  const latest = useRef({ text, settle, consult, accept });
  useEffect(() => {
    latest.current = { text, settle, consult, accept };
  });
  // Every letter would be too often.
  const written = !listening && composing === undefined && kind !== 'task' && text !== settled;
  useEffect(() => {
    if (!written) return;
    const timer = setTimeout(() => latest.current.consult(first), PAUSE);
    return () => clearTimeout(timer);
  }, [first, written]);
  useEffect(() => () => asked.current?.stop.abort(), []);
  // Someone may have typed while the browser got ready. What is said last counts most.
  useEffect(() => {
    if (!listening) return;
    before.current = latest.current.text.trim();
    return () => latest.current.settle();
  }, [listening]);
  // New words are newer than the choices made by hand.
  const plain = fill(quick, known);
  const said = JSON.stringify([plain.stop, plain.expense]);
  const heard = useRef<Partial<Record<string, unknown>>[]>([{}, {}]);
  const forms = useRef([stop, expense] as const);
  useEffect(() => {
    forms.current = [stop, expense];
  });
  useEffect(() => {
    const now = JSON.parse(said) as (typeof heard)['current'];
    now.forEach((facts, index) => {
      const fresh = Object.keys(facts).filter(
        (key) => JSON.stringify(facts[key]) !== JSON.stringify(heard.current[index]![key]),
      );
      if (fresh.length) forms.current[index]!.giveWay(fresh as never[]);
    });
    heard.current = now;
  }, [said]);
  // A to-do keeps all its words. Once it becomes a plan, they go to their fields.
  useEffect(() => {
    if (kind && !listening && !document.activeElement?.matches('.add-line textarea'))
      latest.current.settle();
  }, [kind, listening]);
  const choose = (next: AddKind) => {
    if (next === 'task' && text === whole.current.name) setText(whole.current.text);
    // "Coffee 4.50" has a price once it is an expense.
    if (next === 'expense' && /\d/.test(text)) setSettled('');
    what.clear();
    setChosen(next);
  };
  useEffect(() => {
    if (!open) hush();
  }, [open, hush]);

  /* The form opens as soon as there is something to put in it. */
  const [shown, setShown] = useState(Boolean(as || time));
  if (!shown && (chosen || speaks(read))) setShown(true);
  useEffect(() => {
    if (shown || !text.trim() || listening || composing !== undefined) return;
    const timer = setTimeout(() => setShown(true), PAUSE);
    return () => clearTimeout(timer);
  }, [shown, text, listening, composing]);

  // On a phone the keyboard would cover the other ways to add something, so it waits for a tap.
  useEffect(() => {
    const line = box.current?.querySelector('textarea');
    if (open) line?.[matchMedia('(pointer: coarse)').matches ? 'blur' : 'focus']();
  }, [open]);

  const what = useChecked<HTMLTextAreaElement>(name, (value) =>
    value
      ? refund
        ? t(lowered.length ? 'add.refund' : 'add.refundNone')
        : null
      : t(text.trim() ? 'add.nameless' : kind === 'expense' ? 'error.expense' : 'add.missing'),
  );
  const save = async () => {
    hush();
    if (journey) {
      onOther({ kind: 'trip', said: journey });
      return true;
    }
    if (!what.check()) return false;
    let done: string;
    let on = day;
    let outside = false;
    let undo: Undo;
    if (kind === 'task') {
      undo = await addTask(store, trip.zoneId, name);
      done = t('add.toList');
    } else if (kind === 'expense') {
      const saved = await expense.save(name);
      if (!saved) return false;
      undo = saved;
      done = t('add.toMoney');
    } else {
      const saved = await stop.save(name);
      if (!saved) return false;
      ({ undo } = saved);
      if (saved.added) showPlan(saved.added);
      const { day } = stop.values;
      on = day || on;
      done = day ? t('add.toDay', { day: formats.day(day) }) : t('add.toIdeas');
      const { startDay, endDay = startDay } = trip.details;
      outside = Boolean(day && startDay && (day < startDay || day > endDay!));
    }
    // From the first screen it is not in sight which trip it went to, nor that its days are others.
    const told = [home && trip.title, done, outside && t('trip.outside')];
    toast(told.filter(Boolean).join('\u00a0· '), { onUndo: () => void undo() });
    if (rest) onOther({ kind: 'add', trip, day: on, home, line: rest });
    return true;
  };

  // A reload, or going back from the first page, closes the page without a word.
  const everything =
    text === settled && whole.current.text
      ? [whole.current.text, rest].filter(Boolean).join('; ')
      : text;
  useEffect(() => {
    if (!open || !everything.trim()) return;
    keepWords({ tripId: trip.record.id, day, home, line: everything });
    return () => keepWords(undefined);
  }, [open, everything, trip.record.id, day, home]);

  /* A free stretch and what waits for one belong together. */
  const ideas = as || home || text ? [] : ideasFor(trip, day, time);
  const place = async ({ id, payload: { name, kind, notes } }: IdeaRecord) => {
    const idea = trip.ideas.find((one) => one.id === id)!;
    const input = { title: name, kind: kindOf(kind), day, time, notes };
    try {
      const { plan, undo } = await saveStop(store, trip, input, { idea });
      onClose();
      if (plan) showPlan(plan);
      toast(t('ideas.scheduled', { title: name, day: formats.day(day!) }), {
        onUndo: () => void undo(),
      });
    } catch {
      toast(t('common.saveFailed'));
    }
  };

  const example = useTyped(t('say.examples').split('|'), open && !text && !chosen);
  const hint = chosen
    ? chosen === 'expense'
      ? t('form.expenseExample')
      : chosen === 'task'
        ? t('add.taskExample')
        : t(`example.${chosen}`)
    : example;
  // While the voice runs, the line is the only sign of it.
  const error = busy ? null : what.props.error;
  const status =
    error ?? (voice.state !== 'idle' && t(`say.voice.${voice.state}`, { maker: voice.maker! }));

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      onReopen={onReopen}
      isBegun={Boolean(line && text)}
      title={home ? t('nav.addTo', { title: trip.title }) : t('add.title')}
      onSave={save}
      saveLabel={t(journey ? 'nav.trip' : 'common.add')}
    >
      <div
        className="add-line"
        ref={box}
        data-voice={voice.able || undefined}
        data-listening={listening || undefined}
        onAnimationEnd={() => box.current?.removeAttribute('data-settles')}
      >
        <TextArea
          label={t(kind === 'expense' ? 'form.expenseTitle' : 'say.label')}
          example={listening ? t('add.speak') : hint}
          rows={1}
          maxLength={5000}
          lang={useLocale()}
          enterKeyHint="done"
          {...what.props}
          error={error}
          value={text}
          readOnly={listening}
          onChange={({ target: { value } }) => {
            // Whoever types no longer needs to know why nothing was heard.
            if (!busy) hush();
            // A line of a list is a thing of its own.
            setText(value.replace(/\s*\n+\s*(?=\S)/g, '; ').replaceAll('\n', ' '));
            if (replaces(value, settled)) setAnew(true);
          }}
          onPaste={(event) => {
            // A link from an assistant can be pasted here as well. It is longer than a sentence may be.
            const link = event.clipboardData.getData('text').trim();
            if (busy || !isLink(link)) return;
            event.preventDefault();
            onOther({ kind: 'import', link });
          }}
          onCompositionStart={() => setComposing(text)}
          onCompositionEnd={() => setComposing(undefined)}
          onBlur={() => {
            // Another window is not another field.
            if (document.hasFocus() && !listening) afterPress(() => latest.current.settle());
          }}
          onKeyDown={(event) => {
            // Enter also ends a word that is being composed, such as in Chinese.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            box.current
              ?.closest('dialog')
              ?.querySelector<HTMLButtonElement>('.a-form-actions .t-button:last-child')
              ?.click();
          }}
        />
        {voice.able && (
          <button
            type="button"
            className="add-mic"
            aria-label={t(busy ? 'say.stop' : 'say.listen')}
            data-on={busy ? '' : undefined}
            onClick={() => {
              if (busy) return voice.stop();
              what.clear();
              voice.start();
            }}
          >
            <Icon name="mic" />
            <i aria-hidden="true" />
          </button>
        )}
      </div>
      <Grow>
        {/* Its place stays, so that a message moves nothing. */}
        <p className="add-status" role="status" data-problem={error ? '' : undefined}>
          {listening && (
            <span className="add-wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
          {status ||
            (journey &&
              [journey.place, formats.range(journey.startDay, journey.endDay)].join('\u00a0· ')) ||
            (rest ? t('add.next', { line: rest }) : '\u00a0')}
        </p>
        {listening && voice.missing && (
          <div className="add-online">
            <Button onClick={() => voice.choose(voice.spoken!)}>
              {t('say.voice.switch', { language: languageName(voice.spoken!) })}
            </Button>
            <span>{t('say.voice.switchNote')}</span>
          </div>
        )}
        {listening && !voice.automatic && (
          <div className="add-online">
            <Menu
              aria-label={t('say.voice.language')}
              {...(voice.spoken && { value: voice.spoken })}
              items={spoken.map((value) => ({ value, label: languageName(value) }))}
              onValueChange={voice.choose}
            />
          </div>
        )}
        {['fetching', 'slow', 'missing'].includes(voice.state) && (
          <div className="add-online">
            <Button onClick={voice.startOnline}>
              {t('say.voice.online', { maker: voice.maker! })}
            </Button>
            <span>{t('say.voice.onlineNote')}</span>
          </div>
        )}
      </Grow>
      {begins && !journey && (
        <Button
          onClick={() => {
            onOther({ kind: 'trip', said: begins });
            onClose();
          }}
        >
          {[t('nav.trip'), begins.place].join('\u00a0· ')}
        </Button>
      )}
      {other && !journey && kind !== 'expense' && kind !== 'task' && (
        <Button
          onClick={() => {
            onOther({ kind: 'add', trip: other, day: named, home, line: everything });
            onClose();
          }}
        >
          {t('add.otherTrip', { title: other.title })}
        </Button>
      )}
      {ideas.length > 0 && (
        <Choices label={t('add.fromIdeas')}>
          {ideas.map((idea) => (
            <Button key={idea.id} onClick={() => void place(idea)}>
              {idea.payload.name}
            </Button>
          ))}
        </Choices>
      )}
      <div className="add-kinds">
        <IconChoice<AddKind>
          aria-label={t('form.kind')}
          {...(kind && { value: kind })}
          onValueChange={choose}
          items={[
            ...stopKinds.map((value) => ({
              value,
              label: t(`kind.${value}`),
              icon: kindIcons[value],
            })),
            { value: 'expense', label: t('nav.expense'), icon: 'receipt' },
            { value: 'task', label: t('nav.task'), icon: 'list' },
          ]}
        />
      </div>
      {shown && kind === 'expense' && !refund && <ExpenseFields form={expense} />}
      {shown && refund && (
        <>
          <AmountFields form={expense} />
          {lowered.length > 0 ? (
            <Choices label={t('add.refund')}>
              {lowered.map((one) => (
                <Button key={one.id} onClick={() => void lower(one)}>
                  {[
                    one.payload.purchase.title || t('nav.expense'),
                    formats.money(one.payload.purchase.totalMinor, one.payload.purchase.currency),
                  ].join('\u00a0· ')}
                </Button>
              ))}
            </Choices>
          ) : (
            <p className="hint">{t('add.refundNone')}</p>
          )}
        </>
      )}
      {shown && !journey && kind !== 'expense' && kind !== 'task' && <StopFields form={stop} />}
      {home && !shown && (
        <Button variant="ghost" className="add-trip" onClick={() => onOther({ kind: 'trip' })}>
          {t('nav.trip')}
        </Button>
      )}
    </FormSheet>
  );
}

/** Whether a sentence says more than a name. */
const speaks = ({ stop, expense }: ReturnType<typeof fill>) =>
  Object.keys({ ...stop, ...expense }).length > 0;

/** A flight without other words is called by its number. */
const nameOf = (draft: Draft) =>
  draft.title || (draft.form !== 'expense' && draft.form !== 'task' && draft.number) || '';

/** One word is a name. There is nothing in it for a model to find. */
const isSentence = (line: string) =>
  /\S\s+\S|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{4}/u.test(line);

/** Whether someone wrote something else over a name, and did not only correct it. */
const replaces = (value: string, name: string) =>
  Boolean(name) &&
  (!value.trim() ||
    (value.length === 1 && name.length > 2) ||
    (value[0] !== name[0] && value.at(-1) !== name.at(-1)));

/** Examples that write themselves, one after the other. */
function useTyped(examples: readonly string[], running: boolean) {
  const [at, setAt] = useState({ example: 0, length: 0 });
  const text = examples[at.example % examples.length] ?? '';
  const still = !running || calm();
  useEffect(() => {
    if (still) return;
    const written = at.length >= text.length;
    const timer = setTimeout(
      () =>
        setAt(written ? { example: at.example + 1, length: 0 } : { ...at, length: at.length + 1 }),
      written ? 1800 : 40,
    );
    return () => clearTimeout(timer);
  }, [at, still, text]);
  return still ? text : text.slice(0, at.length) || '\u00a0';
}
