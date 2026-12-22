import { homeCurrency } from '@tupa/account/preferences';
import { Button, calm, Grow, Icon, IconButton, TextArea, toast } from '@tupa/controls';
import { FormSheet } from '@tupa/app-web/form';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useDictation } from '@tupa/app-web/voice';
import { useEffect, useRef, useState } from 'react';
import { useFormats } from '../app/format';
import { kindIcons } from '../app/kinds';
import { savePurchase, saveStop, stopInput } from '../core/actions';
import { showPlan } from '../plan/day-rail';
import { isLink } from '../core/link';
import type { TripView } from '../core/model';
import { type Draft, readSentence, type SentenceContext } from '../core/sentence';
import { today } from '../core/time';
import type { FormRequest } from './sheets';

/** One line, written or said, becomes a plan, an idea or an expense. It shows what it understood. */
export function SaySheet({
  open,
  onClose,
  trip,
  day: inView,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  /** The day that a plan without one goes to. */
  day?: string | undefined;
  onChange: (request: FormRequest) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const region = useRegion();
  const store = useRecords();
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const before = useRef('');
  const voice = useDictation({
    language: region,
    onText: (heard) => setText([before.current, heard].filter(Boolean).join(' ')),
  });
  const listening = voice.state === 'listening' || voice.state === 'listeningOnline';
  // Someone may have typed while the browser got ready.
  const typed = useRef('');
  useEffect(() => {
    if (!listening) typed.current = text.trim();
  });
  useEffect(() => {
    if (listening) before.current = typed.current;
  }, [listening]);
  const example = useTyped(t('say.examples').split('|'), open && !text);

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
      new Intl.DateTimeFormat(region).formatToParts(0).find(({ type }) => type !== 'literal')
        ?.type === 'month',
  };
  const draft = readSentence(text, context);
  // What was understood stays while its place closes.
  const [last, setLast] = useState<Draft>();
  if (draft && JSON.stringify(draft) !== JSON.stringify(last)) setLast(draft);
  const day = draft?.form === 'stop' ? (draft.day ?? inView) : draft?.day;

  const change = () => {
    if (!draft) return;
    if (draft.form === 'expense') onChange({ kind: 'expense', trip, draft });
    else onChange({ kind: 'stop', trip, day, draft });
  };
  const save = async () => {
    if (!draft) {
      field.current?.focus();
      return false;
    }
    if (!draft.title) {
      change();
      return false;
    }
    if (draft.form === 'expense') {
      const everyone = trip.people.map(({ id }) => id);
      await savePurchase(store, trip.zoneId, {
        title: draft.title,
        ...draft.price,
        day: draft.day ?? context.today,
        payer: draft.payer ?? me?.id ?? '',
        sharedBy: draft.sharedBy ?? everyone,
      });
    } else {
      const added = await saveStop(store, trip, stopInput(draft, day));
      if (added) showPlan(added);
    }
    toast(t('common.saved'));
    return true;
  };

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={t('say.title')}
      onSave={save}
      saveLabel={t('common.add')}
    >
      <div className="say" ref={form} data-listening={listening || undefined}>
        <TextArea
          ref={field}
          label={t('say.label')}
          example={example}
          rows={2}
          maxLength={300}
          lang={locale}
          enterKeyHint="done"
          value={text}
          readOnly={listening}
          onChange={({ target: { value } }) => {
            // A link from an assistant can be pasted here as well.
            if (isLink(value)) onChange({ kind: 'import', link: value });
            else setText(value.replaceAll('\n', ' '));
          }}
          onKeyDown={(event) => {
            // Enter also ends a word that is being composed, such as in Chinese.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            form.current
              ?.closest('dialog')
              ?.querySelector<HTMLButtonElement>('.a-form-actions .t-button:last-child')
              ?.click();
          }}
        />
        {voice.able && (
          <IconButton
            icon="mic"
            label={t(listening ? 'say.stop' : 'say.listen')}
            aria-pressed={listening}
            onClick={() => {
              if (listening) return voice.stop();
              voice.start();
            }}
          />
        )}
      </div>
      {voice.able && (
        <p className="say-voice" role="status">
          {voice.state !== 'idle' && t(`say.voice.${voice.state}`, { maker: voice.maker! })}
        </p>
      )}
      <Grow>
        {(voice.state === 'fetching' || voice.state === 'slow' || voice.state === 'missing') && (
          <div className="say-online">
            <Button onClick={voice.startOnline}>
              {t('say.voice.online', { maker: voice.maker! })}
            </Button>
            <span>{t('say.voice.onlineNote')}</span>
          </div>
        )}
      </Grow>
      <Grow>
        {draft && last && <Understood draft={draft} day={day} trip={trip} onPress={change} />}
      </Grow>
    </FormSheet>
  );
}

function Understood({
  draft,
  day,
  trip,
  onPress,
}: {
  draft: Draft;
  day: string | undefined;
  trip: TripView;
  onPress: () => void;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const names = (ids: readonly string[] = []) =>
    trip.people
      .filter((person) => person !== (trip.me ?? trip.people[0]) && ids.includes(person.id))
      .map(({ payload }) => payload.name)
      .join(formats.comma);
  const { price } = draft;
  const plan = draft.form === 'expense' ? undefined : draft;
  const company = names(draft.form === 'expense' ? draft.sharedBy : draft.people);
  const payer =
    draft.form === 'expense' && trip.people.find(({ id }) => id === draft.payer)?.payload.name;
  const facts = [
    day ? (formats.relativeDay(day, trip.timeZone) ?? formats.day(day)) : plan && t('say.idea'),
    plan?.time &&
      [plan.time, plan.endTime]
        .filter((time) => time !== undefined)
        .map(formats.time)
        .join('–'),
    plan?.nights && t('say.nights', { nights: plan.nights }),
    plan?.number,
    price && formats.money(price.minor, price.currency),
    payer && t('say.paidBy', { name: payer }),
    company && t('say.with', { names: company }),
  ].filter(Boolean);
  return (
    <button
      type="button"
      className="understood"
      onClick={onPress}
      aria-description={t('say.change')}
    >
      <span className="understood-kind">
        <Icon name={draft.form === 'expense' ? 'receipt' : kindIcons[draft.kind]} />
      </span>
      <span>
        <strong data-unnamed={!draft.title || undefined}>{draft.title || t('say.unnamed')}</strong>
        <span className="understood-facts">
          {facts.map((fact) => (
            <span key={String(fact)}>{fact}</span>
          ))}
        </span>
      </span>
      <Icon name="edit" />
    </button>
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
