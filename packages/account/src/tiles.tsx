import { usesHalfDays, weekStart } from '@tupa/controls';
import { type ReactNode, useEffect, useState } from 'react';
import { useAccountContext } from './context';
import { accountMessages } from './messages';
import { preferences, usesFahrenheit } from './preferences';
import { useRegion } from './use-preferences';

/** The new text rolls in where the old one was. Letters after the number, such as AM, are small. */
const Roll = ({ children }: { children: string }) => (
  <strong className="ta-roll">
    <span key={children}>
      {children
        .split(/(?<=\d)(\s?[ap]m)$/i)
        .map((part, index) => (index === 1 ? <small key="half">{part}</small> : part))}
    </span>
  </strong>
);

/** Shows how something is written now. A tap writes it the other way, so what you see is the choice. */
const Tile = ({
  label,
  value,
  ways,
  chosen,
  onClick,
}: {
  label: string;
  value: string;
  ways: readonly [string, string];
  chosen: 0 | 1;
  onClick: () => void;
}) => (
  <button type="button" className="ta-tile" onClick={onClick}>
    <small>{label}</small>
    <Roll>{value}</Roll>
    <small className="ta-ways">
      {ways.map((way, index) => (
        <span
          key={way}
          data-on={index === chosen ? '' : undefined}
          aria-hidden={index !== chosen || undefined}
        >
          {way}
        </span>
      ))}
    </small>
  </button>
);

/** The week, and three days on each side that wait to glide in. */
const places = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** The days that a week starts on somewhere, in the order in which a tap goes through them. */
const starts = ['sunday', 'monday', 'saturday'] as const;
const dayOf = { sunday: 0, monday: 1, saturday: 6 };

/** How this person reads a week, a time and a temperature. */
export const Tiles = (): ReactNode => {
  const { language } = useAccountContext();
  const text = accountMessages(language);
  const region = useRegion(language);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(timer);
  }, []);
  const first = weekStart(region);
  // The days are a strip without an end, and the week is a window on it that moves the short way. So
  // days glide in and out at the edges, and none runs through the others.
  const [at, setAt] = useState(first);
  const by = ((((first - at + 3) % 7) + 7) % 7) - 3;
  if (by) setAt(at + by);
  const start = starts.findIndex((day) => dayOf[day] === first);
  const next = starts[(start + 1) % starts.length]!;
  const letter = new Intl.DateTimeFormat(language, { weekday: 'narrow', timeZone: 'UTC' });
  const time = new Intl.DateTimeFormat(region, { hour: 'numeric', minute: '2-digit' });
  const halfDays = usesHalfDays(region);
  const fahrenheit = usesFahrenheit(region);
  return (
    <div className="ta-tiles">
      <button
        type="button"
        className="ta-tile ta-week"
        onClick={({ target }) => {
          // Whoever aims at a day means it. A press anywhere else goes to the next one.
          const aimed = (target as HTMLElement).dataset['day'];
          preferences.set('weekStart', starts.find((day) => String(dayOf[day]) === aimed) ?? next);
        }}
      >
        <small>{text.weekStart}</small>
        <Roll>{text[starts[start] ?? 'monday']}</Roll>
        <span aria-hidden="true">
          {places.map((place) => {
            const day = (((at + place) % 7) + 7) % 7;
            return (
              <i
                key={at + place}
                data-day={day}
                data-first={place === 0 ? '' : undefined}
                data-away={place < 0 || place > 6 ? '' : undefined}
                style={{ left: `${(place * 100) / 7}%` }}
              >
                {/* 2 January 2028 is a Sunday. */}
                {letter.format(Date.UTC(2028, 0, 2 + day))}
              </i>
            );
          })}
        </span>
      </button>
      <Tile
        label={text.time}
        value={time.format(now)}
        ways={text.hours}
        chosen={halfDays ? 0 : 1}
        onClick={() => preferences.set('clock', halfDays ? '24' : '12')}
      />
      <Tile
        label={text.temperature}
        value={fahrenheit ? '70°' : '21°'}
        ways={['°F', '°C']}
        chosen={fahrenheit ? 0 : 1}
        onClick={() => preferences.set('temperature', fahrenheit ? 'celsius' : 'fahrenheit')}
      />
    </div>
  );
};
