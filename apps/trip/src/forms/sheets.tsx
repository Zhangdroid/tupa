import { createContext, use, useCallback, useState, type ReactNode } from 'react';
import type { IdeaRecord, PurchaseRecord, StopRecord, TripView } from '../core/model';
import { ExpenseForm } from './expense-form';
import { StopForm } from './stop-form';
import { TripForm } from './trip-form';

export type FormRequest =
  | { kind: 'trip'; trip?: TripView }
  | { kind: 'stop'; trip: TripView; day?: string | undefined; stop?: StopRecord; idea?: IdeaRecord }
  | { kind: 'expense'; trip: TripView; purchase?: PurchaseRecord };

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
  const close = useCallback(
    () => setCurrent((before) => before && { ...before, open: false }),
    [],
  );
  const sheet = current && { open: current.open, onClose: close };
  return (
    <Context value={show}>
      {children}
      {sheet && current.request.kind === 'trip' && (
        <TripForm key={current.key} {...sheet} {...current.request} />
      )}
      {sheet && current.request.kind === 'stop' && (
        <StopForm key={current.key} {...sheet} {...current.request} />
      )}
      {sheet && current.request.kind === 'expense' && (
        <ExpenseForm key={current.key} {...sheet} {...current.request} />
      )}
    </Context>
  );
}
