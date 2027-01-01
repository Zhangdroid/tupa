import { Segmented, SelectField, Sheet, TextField, toast } from '@tupa/controls';
import { homeCurrency } from '@tupa/account/preferences';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useRates } from '@tupa/app-web/world';
import type { TripDetails } from '@tupa/schemas/trip';
import { useState } from 'react';
import { useCurrencies } from '@tupa/app-web/money/currencies';
import { useFormats } from '../format';
import type { TripView } from '../../core/model';
import { convert, exampleAmount, parseAmount } from '../../core/money';
import { today } from '../../core/time';
import { useTripRates } from './rates';

/** A rate without needless digits, and never as a bare 0. */
const shortRate = (rate: number) => String(Number(rate.toPrecision(5)));

/** Which currency people settle in, at which rates, and what an amount is worth. */
export function SettleSheet({
  open,
  onClose,
  trip,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
}) {
  const t = useTranslations('settle');
  const say = useTranslations();
  const store = useRecords();
  const { details } = trip;
  const settle = details.settleCurrency;
  const home = homeCurrency();
  const { needs, found } = useTripRates(trip, settle);
  const currencies = useCurrencies([settle, details.currency, home]);

  const change = async (next: Pick<TripDetails, 'settleCurrency' | 'rates'>) => {
    const { settleCurrency: _, rates: __, ...rest } = details;
    try {
      await store.write(trip.zoneId, [
        { kind: 'update', id: trip.record.id, patch: { tripV1: { ...rest, ...next } } },
      ]);
    } catch {
      toast(say('common.saveFailed'));
    }
  };
  // Typed rates belong to one currency, so another one starts without them.
  const settleIn = (code: string | undefined) =>
    void change(code === undefined ? {} : { settleCurrency: code });

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <div className="a-form settle">
        <Segmented
          aria-label={t('title')}
          items={[
            { value: 'own', label: t('original') },
            { value: 'one', label: t('one') },
          ]}
          value={settle ? 'one' : 'own'}
          onValueChange={(value) =>
            settleIn(value === 'one' ? (settle ?? details.currency ?? home) : undefined)
          }
        />
        <p className="hint">{t(settle ? 'oneHint' : 'originalHint')}</p>
        {settle && (
          <div className="a-form arrive">
            <SelectField
              label={t('in')}
              value={settle}
              onValueChange={settleIn}
              items={currencies}
            />
            {needs.map(({ from, end }) => (
              <Rate
                // A rate that arrives later fills the field.
                key={`${from}/${settle}/${found(from, settle, end) ?? ''}`}
                from={from}
                to={settle}
                found={found(from, settle, end)}
                typed={details.rates?.[from]}
                onType={(rate) => {
                  const { [from]: _, ...others } = details.rates ?? {};
                  const rates = rate === undefined ? others : { ...others, [from]: rate };
                  void change({
                    settleCurrency: settle,
                    ...(Object.keys(rates).length ? { rates } : {}),
                  });
                }}
              />
            ))}
          </div>
        )}
        <Converter trip={trip} />
      </div>
    </Sheet>
  );
}

/** What one unit is worth. Typing takes the place of the rate that was found. */
function Rate({
  from,
  to,
  found,
  typed,
  onType,
}: {
  from: string;
  to: string;
  found: number | undefined;
  typed: number | undefined;
  onType: (rate: number | undefined) => void;
}) {
  const t = useTranslations('settle');
  const looked = found === undefined ? '' : shortRate(found);
  const [text, setText] = useState(typed === undefined ? looked : String(typed));
  const value = Number(text.trim().replace(',', '.'));
  const wrong = text.trim() !== '' && !(value > 0 && Number.isFinite(value));
  const save = () => {
    // An empty field goes back to the rate that was found.
    if (!text.trim()) setText(looked);
    const next = text.trim() && text.trim() !== looked ? value : undefined;
    if (!wrong && next !== typed) onType(next);
  };
  return (
    <div className="rate">
      <TextField
        label={t('rate', { from, to })}
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint="done"
        value={text}
        error={wrong ? t('wrong') : null}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
        }}
      />
      <p className="hint">
        {/* The message of the field takes this place. */}
        {wrong
          ? '\u00a0'
          : t(typed !== undefined ? 'typed' : found === undefined ? 'missing' : 'found')}
      </p>
    </div>
  );
}

/** What a price in the shop is in the money of home. */
function Converter({ trip }: { trip: TripView }) {
  const t = useTranslations('settle');
  const formats = useFormats();
  const home = homeCurrency();
  const [from, setFrom] = useState(trip.details.currency ?? 'USD');
  const [to, setTo] = useState<string>(home === from ? (from === 'USD' ? 'EUR' : 'USD') : home);
  const [text, setText] = useState('');
  const day = today(trip.timeZone);
  const { rate, busy, able } = useRates([{ from, to, start: day, end: day }]);
  const now = rate(from, to, day);
  const one = exampleAmount(now);
  const minor = parseAmount(text || one, from);
  const currencies = useCurrencies([from, to]);
  if (!able) return null;
  return (
    <section className="converter">
      <h3 className="t-heading">{t('convert')}</h3>
      <div className="a-amount">
        <TextField
          label={t('amount')}
          inputMode="decimal"
          autoComplete="off"
          example={one}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <SelectField label={t('from')} value={from} onValueChange={setFrom} items={currencies} />
      </div>
      <SelectField label={t('to')} value={to} onValueChange={setTo} items={currencies} />
      <p role="status" className="converted">
        {from === to || !minor || (now === undefined && !text.trim()) ? (
          ' '
        ) : now === undefined ? (
          busy ? (
            ' '
          ) : (
            t('noRate')
          )
        ) : (
          <>
            {formats.money(minor, from)} ={' '}
            <b className="t-num">{formats.money(convert(minor, from, to, now), to)}</b>
          </>
        )}
      </p>
    </section>
  );
}
