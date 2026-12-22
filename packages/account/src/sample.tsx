import { weekStart } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { useAccountContext } from './context';
import { accountMessages } from './messages';
import { type Currency, homeCurrency, usesFahrenheit } from './preferences';
import { usePreferences, useRegion } from './use-preferences';

/** What lunch costs somewhere that pays with this. It is only here to show how money looks. */
const lunch: Partial<Record<Currency, number>> = {
  BRL: 45,
  CNY: 38,
  HKD: 65,
  INR: 280,
  JPY: 1200,
  KRW: 11000,
  MXN: 160,
  SEK: 135,
  THB: 120,
  TWD: 160,
};

/** The text changes in place, and the new one rolls in. */
const Roll = ({ children }: { children: string }) => (
  <strong className="ta-roll">
    <span key={children}>{children}</span>
  </strong>
);

/** Shows what the choices below it do: the week, the time, a temperature and an amount. */
export const Sample = () => {
  const { language } = useAccountContext();
  const text = accountMessages(language);
  const region = useRegion(language);
  const currency = homeCurrency(usePreferences());
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(timer);
  }, []);
  const first = weekStart(region);
  const letter = new Intl.DateTimeFormat(language, { weekday: 'narrow', timeZone: 'UTC' });
  const time = new Intl.DateTimeFormat(region, { hour: 'numeric', minute: '2-digit' });
  const money = new Intl.NumberFormat(region, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: 0,
  });
  return (
    <div className="ta-sample" aria-hidden="true">
      {/* Every day keeps its element, so that it glides when the week starts on another one. */}
      <ol>
        {[0, 1, 2, 3, 4, 5, 6].map((day) => (
          <li
            key={day}
            data-today={day === now.getDay() ? '' : undefined}
            style={{ left: `${(((day - first + 7) % 7) * 100) / 7}%` }}
          >
            {/* 2 January 2028 is a Sunday. */}
            {letter.format(Date.UTC(2028, 0, 2 + day))}
          </li>
        ))}
      </ol>
      <p>
        <Roll>{time.format(now)}</Roll>
        <small>{text.sampleNow}</small>
      </p>
      <p>
        <Roll>{usesFahrenheit(region) ? '70°' : '21°'}</Roll>
        <small>{text.sampleDay}</small>
      </p>
      <p>
        <Roll>{money.format(lunch[currency] ?? 14)}</Roll>
        <small>{text.sampleLunch}</small>
      </p>
    </div>
  );
};
