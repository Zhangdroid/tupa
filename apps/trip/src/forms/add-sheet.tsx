import { homeCurrency } from '@tupa/account/preferences';
import { Button, calm, Grow, Icon, IconChoice, Menu, TextArea, toast } from '@tupa/controls';
import { FormSheet } from '@tupa/app-web/form';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { languageName, spoken, useDictation } from '@tupa/app-web/voice';
import { useEffect, useRef, useState } from 'react';
import { useFormats } from '../app/format';
import { kindIcons } from '../app/kinds';
import { type AddKind, fill } from '../core/fill';
import { isLink } from '../core/link';
import { stopKinds, type TripView } from '../core/model';
import { readSentence } from '../core/sentence';
import { today } from '../core/time';
import { showPlan } from '../plan/day-rail';
import { useChecked } from './checked';
import { ExpenseFields, useExpense } from './expense-fields';
import type { FormRequest } from './sheets';
import { StopFields, useStop } from './stop-fields';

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
  onOther: (request: FormRequest) => void;
}) {
  const t = useTranslations();
  const region = useRegion();
  const formats = useFormats();
  const store = useRecords();
  const [text, setText] = useState('');
  /** Its facts are in the fields already, so it only is a name now. */
  const [settled, setSettled] = useState('');
  const [chosen, setChosen] = useState<AddKind | undefined>(as);
  const [known, setKnown] = useState<AddKind>();
  const box = useRef<HTMLDivElement>(null);

  const me = trip.me ?? trip.people[0];
  const understand = (line: string) =>
    readSentence(line, {
      today: today(trip.timeZone),
      startDay: trip.details.startDay,
      endDay: trip.details.endDay,
      currency: trip.details.currency ?? homeCurrency(),
      people: [...(me ? [me] : []), ...trip.people.filter((person) => person !== me)].map(
        ({ id, payload }) => ({ id, name: payload.name }),
      ),
      monthFirst:
        new Intl.DateTimeFormat(region).formatToParts(0).find(({ type }) => type !== 'literal')
          ?.type === 'month',
    });
  const draft = text === settled ? undefined : understand(text);
  const read = fill(draft, known);
  const kind = chosen ?? read.kind ?? known;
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

  // Another sentence begins, and what the one before said no longer counts.
  const [anew, setAnew] = useState(false);
  if (anew && speaks(read)) {
    setAnew(false);
    setKnown(undefined);
    stop.forget();
    expense.forget();
  }

  /** Words whose meaning is in the fields go. A flight without other words is called by its number. */
  const name =
    !draft || kind === 'task'
      ? text.trim()
      : draft.title || (draft.form !== 'expense' && draft.number) || '';
  /** The words from which the name was made. */
  const whole = useRef({ name: '', text: '' });
  /** A name without anything to read in it. */
  const write = (name: string) => {
    setText(name);
    setSettled(name);
  };
  const settle = () => {
    // Without a name the words stay, so that nobody wonders where they went.
    if (!draft || kind === 'task' || !name) return;
    stop.settle();
    expense.settle();
    if (read.kind) setKnown(read.kind);
    whole.current = { name, text };
    if (name !== text) box.current?.setAttribute('data-settles', '');
    write(name);
  };

  /* Speaking */
  const before = useRef('');
  const voice = useDictation({
    language: region,
    onText: (heard) => {
      const own = understand(heard);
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
  const latest = useRef({ text, settle });
  useEffect(() => {
    latest.current = { text, settle };
  });
  // Someone may have typed while the browser got ready. What is said last counts most.
  useEffect(() => {
    if (!listening) return;
    before.current = latest.current.text.trim();
    return () => latest.current.settle();
  }, [listening]);
  // New words are newer than the choices made by hand.
  const said = JSON.stringify([read.stop, read.expense]);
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
    if (shown || !text.trim() || listening) return;
    const timer = setTimeout(() => setShown(true), PAUSE);
    return () => clearTimeout(timer);
  }, [shown, text, listening]);

  // On a phone the keyboard would cover the other ways to add something, so it waits for a tap.
  useEffect(() => {
    const line = box.current?.querySelector('textarea');
    if (open) line?.[matchMedia('(pointer: coarse)').matches ? 'blur' : 'focus']();
  }, [open]);

  const what = useChecked<HTMLTextAreaElement>(name, (value) =>
    value
      ? null
      : t(text.trim() ? 'add.nameless' : kind === 'expense' ? 'error.expense' : 'add.missing'),
  );
  const save = async () => {
    hush();
    if (!what.check()) return false;
    let done: string;
    if (kind === 'task') {
      await store.write(trip.zoneId, [
        { kind: 'create', type: 'tupa.task', payload: { title: name } },
      ]);
      done = t('add.toList');
    } else if (kind === 'expense') {
      if (!(await expense.save(name))) return false;
      done = t('add.toMoney');
    } else {
      const saved = await stop.save(name);
      if (!saved) return false;
      if (saved.added) showPlan(saved.added);
      const { day } = stop.values;
      done = day ? t('add.toDay', { day: formats.day(day) }) : t('add.toIdeas');
    }
    toast(done);
    return true;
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
    error ??
    (voice.state === 'idle'
      ? !text && !shown && t(voice.able ? 'add.hint' : 'add.hintTyped')
      : t(`say.voice.${voice.state}`, { maker: voice.maker! }));

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      onReopen={onReopen}
      title={home ? t('nav.addTo', { title: trip.title }) : t('add.title')}
      onSave={save}
      saveLabel={t('common.add')}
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
          maxLength={300}
          lang={useLocale()}
          enterKeyHint="done"
          {...what.props}
          error={error}
          value={text}
          readOnly={listening}
          onChange={({ target: { value } }) => {
            // Whoever types no longer needs to know why nothing was heard.
            if (!busy) hush();
            setText(value.replaceAll('\n', ' '));
            if (replaces(value, settled)) setAnew(true);
          }}
          onPaste={(event) => {
            // A link from an assistant can be pasted here as well. It is longer than a sentence may be.
            const link = event.clipboardData.getData('text').trim();
            if (busy || !isLink(link)) return;
            event.preventDefault();
            onOther({ kind: 'import', link });
          }}
          onBlur={() => {
            // Another window is not another field.
            if (document.hasFocus() && !listening) settle();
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
            aria-pressed={busy}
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
          {status || '\u00a0'}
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
      {shown && kind === 'expense' && <ExpenseFields form={expense} />}
      {shown && kind !== 'expense' && kind !== 'task' && <StopFields form={stop} />}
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
