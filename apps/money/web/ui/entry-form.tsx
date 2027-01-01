import {
  Button,
  DateField,
  Icon,
  IconChoice,
  Segmented,
  SelectField,
  TextField,
  toast,
} from '@tupa/controls';
import { homeCurrency } from '@tupa/account/preferences';
import {
  FieldPair,
  FormSheet,
  type OpenSheet,
  Took,
  useChecked,
  useLayers,
} from '@tupa/app-web/form';
import { useDays, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { amountText, parseAmount } from '@tupa/app-web/money';
import { useCurrencies } from '@tupa/app-web/money/currencies';
import { useRecords } from '@tupa/app-web/records';
import { useDictation, voiceIs } from '@tupa/voice';
import { useTyped, VoiceLine } from '@tupa/app-web/voice/line';
import { useEffect, useMemo, useRef, useState } from 'react';
import { addEntries, type EntryInput, removeEntry, saveEntry, type Scope } from '../core/actions';
import {
  type Kind,
  kinds,
  type Line,
  type Repeat,
  repeats,
  type Usual,
  usualOf,
} from '../core/model';
import { type Context, readLine, readLines } from '../core/read';
import { kindIcons, useBook, useWords } from './book';
import { ReceiptField } from './receipt';

interface Values {
  price: string;
  currency: string;
  day: string;
  kind: Kind | undefined;
  repeat: Repeat | 'never';
}

/** 62 and not 62.00, as people write it. */
const plain = (minor: number, currency: string) =>
  amountText(minor, currency).replace(/[.,]0+$/, '');

/**
 * One line, written or said, fills in the fields below it. What someone chose by hand counts more.
 * With `line` it changes what was written down before.
 */
export function EntryForm({ line, ...sheet }: OpenSheet & { line?: Line }) {
  const t = useTranslations();
  const days = useDays();
  const region = useRegion();
  const words = useWords();
  const store = useRecords();
  const { entries, trip, today, currency: main } = useBook();
  const before = line?.entry;
  const [scope, setScope] = useState<Scope>('on');
  const isOnce = Boolean(before?.repeat) && scope === 'once';

  const [text, setText] = useState(before?.title ?? '');
  /** What the words said is in the fields already, so they only are a name now. */
  const [settled, setSettled] = useState(text);
  /** What stood there before letters that are still becoming a Chinese or Japanese word. */
  const [composing, setComposing] = useState<string>();
  const written = composing ?? text;
  const context: Context = {
    ...{ today, entries, currency: main },
    monthFirst:
      new Intl.DateTimeFormat(region).formatToParts(0).find(({ type }) => type !== 'literal')
        ?.type === 'month',
  };
  const read =
    written === settled ? [] : before ? [readLine(written, context)] : readLines(written, context);
  /** Several entries in one line are shown as a list. The line is where they are changed. */
  const many = read.length > 1 ? read : undefined;
  const draft = many ? undefined : read[0];
  const form = useLayers<Values>(
    () => ({
      price: before ? plain(before.minor, before.currency) : '',
      currency: before?.currency ?? main,
      day: line?.day ?? today,
      kind: before?.kind,
      repeat: before?.repeat ?? 'never',
    }),
    draft && {
      ...(draft.minor && {
        price: plain(draft.minor, draft.currency!),
        currency: draft.currency!,
      }),
      ...(draft.day && { day: draft.day }),
      // A new name does not change what was chosen before.
      ...(draft.kind && !before && { kind: draft.kind }),
      ...(draft.repeat && { repeat: draft.repeat }),
    },
  );
  const { price, currency, day, kind, repeat } = form.values;
  /** Words without a name in them, such as "yesterday", leave the one before. */
  const title = draft ? draft.title || (text.trim() ? settled : '') : text.trim();

  const usual = useMemo(() => (line ? [] : usualOf(entries, today)), [line, entries, today]);
  const take = ({ title, minor, currency, kind }: Usual) => {
    setText(title);
    setSettled(title);
    form.learn({ price: plain(minor, currency), currency, kind });
  };

  const box = useRef<HTMLDivElement>(null);
  const settle = () => {
    if (!draft) return;
    form.settle();
    if (title !== text) box.current?.setAttribute('data-settles', '');
    setText(title);
    setSettled(title);
  };
  const voice = useDictation({ language: region, onText: setText });
  const { listening } = voiceIs(voice);
  const latest = useRef(settle);
  useEffect(() => {
    latest.current = settle;
  });
  useEffect(() => {
    if (listening) return () => latest.current();
  }, [listening]);
  const { stop } = voice;
  useEffect(() => {
    if (sheet.open) box.current?.querySelector('textarea')?.focus();
    else stop();
  }, [sheet.open, stop]);

  const amount = useChecked<HTMLInputElement>(price, (value) =>
    parseAmount(value, currency) ? null : t('error.amount'),
  );
  const [back, setBack] = useState(before?.back ? plain(before.back, before.currency) : '');
  const [hasBack, setHasBack] = useState(Boolean(before?.back));
  const returned = useChecked<HTMLInputElement>(back, (value) =>
    !value.trim() ||
    (parseAmount(value, currency) ?? Infinity) <= (parseAmount(price, currency) ?? 0)
      ? null
      : t('error.back'),
  );
  const [receipt, setReceipt] = useState<EntryInput['receipt']>();
  const currencies = useCurrencies([
    ...[currency, main, homeCurrency()],
    ...entries.map((entry) => entry.currency),
  ]);

  const add = async (inputs: Parameters<typeof addEntries>[1], message: string) => {
    const undo = await addEntries(store, inputs);
    toast(message, { onUndo: () => void undo() });
  };
  const save = async () => {
    stop();
    if (many) {
      await add(
        many.map(({ title, minor, currency, day, kind, repeat }) => ({
          ...{ title, minor: minor!, currency: currency!, back: 0 },
          ...{ day: day ?? today, kind: kind ?? 'other', repeat },
        })),
        t('form.addedMany', { count: many.length }),
      );
      return true;
    }
    if (!amount.check() || !returned.check()) return false;
    const input = {
      ...{ title, currency, day, kind: kind ?? 'other' },
      minor: parseAmount(price, currency)!,
      back: hasBack ? (parseAmount(back, currency) ?? 0) : 0,
      ...(repeat !== 'never' && !isOnce && { repeat }),
      receipt,
    };
    if (line) await saveEntry(store, input, line, scope);
    else
      await add(
        [input],
        t('form.added', {
          name: words.name({ title, kind: kind ?? 'other' }),
          amount: words.money(parseAmount(price, currency)!, currency),
        }),
      );
    return true;
  };
  const remove = async () => {
    sheet.onClose();
    const undo = await removeEntry(store, line!, scope);
    toast(
      t(before!.repeat && !isOnce && line!.day > before!.day ? 'form.ended' : 'common.deleted'),
      {
        onUndo: () => void undo(),
      },
    );
  };
  const example = useTyped(t('form.examples').split('|'), sheet.open && !text);

  return (
    <FormSheet
      {...sheet}
      title={t(line ? 'form.edit' : 'form.new')}
      onSave={save}
      {...(line
        ? { onDelete: () => void remove() }
        : { saveLabel: many ? t('form.addMany', { count: many.length }) : t('common.add') })}
    >
      {before?.repeat && (
        <div className="m-scope">
          <Segmented<Scope>
            aria-label={t('form.scope')}
            value={scope}
            onValueChange={setScope}
            items={[
              { value: 'on', label: t('form.on') },
              { value: 'once', label: t('form.once') },
            ]}
          />
          <p>{isOnce ? t('form.onceNote') : t('form.onNote', { day: days.short(line!.day) })}</p>
        </div>
      )}
      <VoiceLine
        voice={voice}
        box={box}
        label={t(line ? 'form.name' : 'form.line')}
        example={example}
        value={text}
        onChange={setText}
        onCompositionStart={() => setComposing(text)}
        onCompositionEnd={() => setComposing(undefined)}
        onBlur={() => {
          // Another window is not another field.
          if (document.hasFocus() && !listening) settle();
        }}
      />
      {usual.length > 0 && !text && voice.state === 'idle' && (
        <div className="m-usual" role="group" aria-label={t('form.usual')}>
          {usual.map((one) => (
            <Button key={one.title} onClick={() => take(one)}>
              <span>{one.title}</span>
              <b>{words.money(one.minor, one.currency)}</b>
            </Button>
          ))}
        </div>
      )}
      {many ? (
        <ul className="m-many">
          {many.map(({ title, minor, currency, day, kind = 'other', repeat }, index) => (
            <li key={index}>
              <Icon name={kindIcons[kind]} />
              <span>
                <strong>{title}</strong>
                <small>
                  {[
                    words.kind(kind),
                    day && day !== today && (days.relative(day) ?? days.short(day)),
                    repeat && t(`repeat.${repeat}`),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <b>{words.money(minor!, currency!)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <>
          {trip && !line && repeat === 'never' && !['home', 'plans'].includes(kind ?? '') && (
            <a className="m-trip" href={`/trip/${trip.id}?view=money`}>
              <Icon name="suitcase" />
              <span>{t.rich('form.trip', { trip: trip.title, b: (name) => <b>{name}</b> })}</span>
              <Icon name="right" />
            </a>
          )}
          <Took on={form.isRead('price')}>
            <div className="a-amount">
              <TextField
                label={t('form.amount')}
                inputMode="decimal"
                autoComplete="off"
                {...amount.props}
                onChange={(event) => form.set({ price: event.target.value })}
              />
              <SelectField
                label={t('form.currency')}
                value={currency}
                onValueChange={(currency) => form.set({ currency })}
                items={currencies}
              />
            </div>
          </Took>
          <div className="m-kinds">
            <IconChoice<Kind>
              aria-label={t('form.kind')}
              {...(kind && { value: kind })}
              onValueChange={(kind) => form.set({ kind })}
              items={kinds.map((value) => ({
                value,
                label: words.kind(value),
                icon: kindIcons[value],
              }))}
            />
          </div>
          <FieldPair leads={!isOnce}>
            <Took on={form.isRead('day')}>
              <DateField
                label={t('form.day')}
                value={day}
                onValueChange={(day) => form.set({ day })}
                locale={region}
              />
            </Took>
            {!isOnce && (
              <Took on={form.isRead('repeat')}>
                <SelectField<Values['repeat']>
                  label={t('form.repeat')}
                  value={repeat}
                  onValueChange={(repeat) => form.set({ repeat })}
                  items={(['never', ...repeats] as const).map((value) => ({
                    value,
                    label: t(`repeat.${value}`),
                  }))}
                />
              </Took>
            )}
          </FieldPair>
          {hasBack ? (
            <TextField
              label={t('form.back')}
              inputMode="decimal"
              autoComplete="off"
              {...returned.props}
              onChange={(event) => setBack(event.target.value)}
            />
          ) : (
            <Button className="m-quiet" onClick={() => setHasBack(true)}>
              {t('form.hasBack')}
            </Button>
          )}
          <ReceiptField before={before} value={receipt} onChange={setReceipt} />
        </>
      )}
    </FormSheet>
  );
}
