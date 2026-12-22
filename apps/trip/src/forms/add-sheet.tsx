import { homeCurrency } from '@tupa/account/preferences';
import { Button, calm, Grow, Icon, IconChoice, TextArea, toast } from '@tupa/controls';
import { FormSheet } from '@tupa/app-web/form';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useDictation } from '@tupa/app-web/voice';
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
  trip,
  day,
  time,
  as,
  home = false,
  onOther,
}: {
  open: boolean;
  onClose: () => void;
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
  const draft =
    text === settled
      ? undefined
      : readSentence(text, {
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
  const read = fill(draft, known);
  const kind = chosen ?? read.kind ?? known;
  const stop = useStop({
    trip,
    day,
    time,
    kind: kind === 'expense' || kind === 'task' ? undefined : kind,
    read: read.stop,
    onName: (name) => {
      if (!text.trim()) write(name);
    },
  });
  const expense = useExpense({ trip, read: read.expense });

  /** Words whose meaning is in the fields go. When a hand has decided otherwise, they stay. */
  const used = kind === 'expense' ? expense : stop;
  const facts = Object.keys(kind === 'expense' ? read.expense : read.stop) as never[];
  const overruled = facts.length > 0 && !facts.some((fact) => used.isRead(fact));
  const name = !draft || kind === 'task' || overruled ? text.trim() : draft.title;
  /** A name without anything to read in it. */
  const write = (name: string) => {
    setText(name);
    setSettled(name);
  };
  const settle = () => {
    if (!draft || kind === 'task') return;
    stop.settle();
    expense.settle();
    if (read.kind) setKnown(read.kind);
    if (name !== text) box.current?.setAttribute('data-settles', '');
    write(name);
  };

  /* Speaking */
  const before = useRef('');
  const voice = useDictation({
    language: region,
    onText: (heard) => setText([before.current, heard].filter(Boolean).join(' ')),
  });
  const { stop: hush } = voice;
  const listening = voice.state === 'listening' || voice.state === 'listeningOnline';
  const busy = listening || voice.state === 'asking' || voice.state === 'fetching';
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
  const said = listening ? facts.join() : '';
  const giveWay = used.giveWay;
  const yields = useRef(giveWay);
  useEffect(() => {
    yields.current = giveWay;
  });
  useEffect(() => {
    if (said) yields.current(said.split(',') as never[]);
  }, [said]);
  // A to-do keeps all its words. Once it becomes a plan, they go to their fields.
  useEffect(() => {
    if (kind && !document.activeElement?.matches('.add-line textarea')) latest.current.settle();
  }, [kind]);
  useEffect(() => {
    if (!open) hush();
  }, [open, hush]);

  /* The form opens as soon as there is something to put in it. */
  const [shown, setShown] = useState(Boolean(as || time));
  if (!shown && (chosen || facts.length)) setShown(true);
  useEffect(() => {
    if (shown || !text.trim() || listening) return;
    const timer = setTimeout(() => setShown(true), PAUSE);
    return () => clearTimeout(timer);
  }, [shown, text, listening]);

  // On a phone the keyboard would cover the other ways to add something, so it waits for a tap.
  useEffect(() => {
    if (open && matchMedia('(pointer: coarse)').matches)
      box.current?.querySelector('textarea')?.blur();
  }, [open]);

  const what = useChecked<HTMLTextAreaElement>(name, (value) =>
    value ? null : t(kind === 'expense' ? 'error.expense' : 'add.missing'),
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
  const { error } = what.props;
  const status =
    error ??
    (voice.state === 'idle'
      ? !text && !shown && t(voice.able ? 'add.hint' : 'add.hintTyped')
      : t(`say.voice.${voice.state}`, { maker: voice.maker! }));

  return (
    <FormSheet
      open={open}
      onClose={onClose}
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
          value={text}
          readOnly={listening}
          onChange={({ target: { value } }) => {
            // Whoever types no longer needs to know why nothing was heard.
            if (!busy) hush();
            // A link from an assistant can be pasted here as well.
            if (isLink(value)) onOther({ kind: 'import', link: value });
            else setText(value.replaceAll('\n', ' '));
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
            onClick={() => (busy ? voice.stop() : voice.start())}
          >
            <Icon name="mic" />
            <i aria-hidden="true" />
          </button>
        )}
      </div>
      <Grow>
        {status && (
          <p className="add-status" role="status" data-problem={error ? '' : undefined}>
            {listening && (
              <span className="add-wave" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
            )}
            {status}
          </p>
        )}
        {(voice.state === 'fetching' || voice.state === 'missing') && (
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
          onValueChange={setChosen}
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
