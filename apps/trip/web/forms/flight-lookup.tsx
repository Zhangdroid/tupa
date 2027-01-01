import { AsyncButton, Button } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import type { WorldFlight, WorldFlights } from '@tupa/schemas/world';
import { useState } from 'react';
import { useFormats } from '../app/format';

/** Fills in a flight from its number. One leg is taken at once, and of several someone picks one. */
export function FlightLookup({
  number,
  day,
  find,
  onPick,
}: {
  number: string;
  day: string;
  find: (number: string, day: string) => Promise<WorldFlights>;
  onPick: (flight: WorldFlight) => void;
}) {
  const t = useTranslations('form');
  const formats = useFormats();
  const [found, setFound] = useState<WorldFlights | 'failed'>();
  const shown = number.trim().toUpperCase();
  // Without letters and digits in this order it is not the number of a flight.
  if (!/^[A-Z0-9]{2,3}[\s-]?\d{1,4}[A-Z]?$/.test(shown) || !/[A-Z]/.test(shown)) return null;
  if (!found || found === 'failed')
    return (
      <div className="flight-lookup">
        <AsyncButton
          busy={t('lookingUp')}
          done={t('lookUp', { number: shown })}
          action={async () => {
            try {
              const flights = await find(number, day);
              setFound(flights);
              if (flights.items.length === 1) onPick(flights.items[0]!);
            } catch {
              setFound('failed');
            }
          }}
        >
          {t('lookUp', { number: shown })}
        </AsyncButton>
        {found && (
          <p className="hint" role="status">
            {t('flightFailed')}
          </p>
        )}
      </div>
    );
  return (
    <div className="flight-lookup" role="status">
      {found.items.length ? (
        <>
          {found.items.length > 1 &&
            found.items.map((flight) => (
              <Button
                key={flight.from.time + flight.from.airport}
                onClick={() => {
                  onPick(flight);
                  setFound({ ...found, items: [flight] });
                }}
              >
                {[flight.from, flight.to]
                  .map((end) => `${end.code ?? end.city ?? end.airport} ${formats.time(end.time)}`)
                  .join(' → ')}
              </Button>
            ))}
          {found.items.length === 1 && (
            <p className="hint">
              <a href={found.sourceUrl} target="_blank" rel="noreferrer">
                {t('flightFound', { source: found.source })}
              </a>
            </p>
          )}
        </>
      ) : (
        <p className="hint">{t('flightMissing', { number: shown })}</p>
      )}
    </div>
  );
}
