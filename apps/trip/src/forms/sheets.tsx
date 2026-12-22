import { createContext, use, useCallback, useState, type ReactNode } from 'react';
import { SettingsSheet } from '@tupa/app-web/settings';
import { WorldCredits } from '@tupa/app-web/world';
import { useSnapshot } from '@tupa/app-web/records';
import { readTrip } from '../core/model';
import type { IdeaRecord, PurchaseRecord, Stop, StopRecord, TripView } from '../core/model';
import { ExpenseForm } from './expense-form';
import { PeopleSheet } from './people-sheet';
import { StopForm } from './stop-form';
import { StopSheet } from './stop-sheet';
import { TripForm } from './trip-form';

export type FormRequest =
  | { kind: 'settings' }
  | { kind: 'trip'; trip?: TripView }
  | { kind: 'people'; tripId: string }
  | {
      kind: 'stop';
      trip: TripView;
      day?: string | undefined;
      time?: string;
      stop?: StopRecord;
      idea?: IdeaRecord;
    }
  | { kind: 'view'; trip: TripView; view: Stop }
  | { kind: 'expense'; trip: TripView; purchase?: PurchaseRecord; about?: Stop };

const Context = createContext<(request: FormRequest) => void>(() => {});
export const useForms = () => use(Context);

/** Any screen can open any form. The form stays mounted while its sheet slides away. */
export function FormsProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ request: FormRequest; key: number; open: boolean }>();
  const show = useCallback(
    (request: FormRequest) =>
      setCurrent((before) => ({ request, key: (before?.key ?? 0) + 1, open: true })),
    [],
  );
  const close = useCallback(() => setCurrent((before) => before && { ...before, open: false }), []);
  // It changes the trip while it is open, so it follows the records.
  const { records } = useSnapshot();
  const people =
    current?.request.kind === 'people' ? readTrip(records, current.request.tripId) : undefined;
  const sheet = current && { open: current.open, onClose: close };
  return (
    <Context value={show}>
      {children}
      {sheet && current.request.kind === 'settings' && (
        <SettingsSheet {...sheet}>
          <WorldCredits />
        </SettingsSheet>
      )}
      {sheet && current.request.kind === 'trip' && (
        <TripForm key={current.key} {...sheet} {...current.request} />
      )}
      {sheet && people && <PeopleSheet key={current.key} {...sheet} trip={people} />}
      {sheet && current.request.kind === 'stop' && (
        <StopForm key={current.key} {...sheet} {...current.request} />
      )}
      {sheet && current.request.kind === 'view' && (
        <StopSheet
          key={current.key}
          {...sheet}
          {...current.request}
          {...from(current.request, show)}
        />
      )}
      {sheet && current.request.kind === 'expense' && (
        <ExpenseForm key={current.key} {...sheet} {...current.request} />
      )}
    </Context>
  );
}

/** Reading a plan leads on to changing it, or to what it cost. */
const from = (
  { trip, view }: Extract<FormRequest, { kind: 'view' }>,
  show: (request: FormRequest) => void,
) => ({
  onEdit: () => show({ kind: 'stop', trip, stop: view.record, day: view.day }),
  onAddCost: () => show({ kind: 'expense', trip, about: view }),
});
