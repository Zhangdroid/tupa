import { createContext, use, useCallback, useState, type ReactNode } from 'react';
import { SettingsSheet } from '@tupa/app-web/settings';
import { SightsSetting } from '../plan/sight';
import { WorldCredits } from '@tupa/app-web/world';
import { useTranslations } from '@tupa/app-web/i18n';
import { toast } from '@tupa/controls';
import { useTrip } from '../app/trips';
import type { ExpenseDraft, StopDraft } from '../core/sentence';
import type { IdeaRecord, PurchaseRecord, Stop, StopRecord, TripView } from '../core/model';
import { SettleSheet } from '../money/settle-sheet';
import { ExpenseForm } from './expense-form';
import { ImportSheet } from './import-sheet';
import { InviteSheet } from './invite-sheet';
import { PeopleSheet } from './people-sheet';
import { SaySheet } from './say-sheet';
import { StopForm } from './stop-form';
import { StopSheet } from './stop-sheet';
import { TripForm } from './trip-form';
import { WhoSheet } from './who-sheet';

export type FormRequest =
  | { kind: 'settings' }
  | { kind: 'trip'; trip?: TripView }
  | { kind: 'say'; trip: TripView; day?: string | undefined }
  | { kind: 'people' | 'settle' | 'invite' | 'who'; tripId: string }
  | {
      kind: 'stop';
      trip: TripView;
      day?: string | undefined;
      time?: string;
      stop?: StopRecord;
      idea?: IdeaRecord;
      draft?: StopDraft;
    }
  | { kind: 'import'; link: string }
  | { kind: 'view'; trip: TripView; view: Stop }
  | {
      kind: 'expense';
      trip: TripView;
      purchase?: PurchaseRecord;
      about?: Stop;
      draft?: ExpenseDraft;
    };

const Context = createContext<(request: FormRequest) => void>(() => {});
export const useForms = () => use(Context);

/** Any screen can open any form. The form stays mounted while its sheet slides away. */
export function FormsProvider({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const [current, setCurrent] = useState<{ request: FormRequest; key: number; open: boolean }>();
  const show = useCallback(
    (request: FormRequest) => {
      // Someone who may only look still opens what is there.
      const adds =
        (request.kind === 'stop' && !request.stop && !request.idea) ||
        (request.kind === 'expense' && !request.purchase);
      if (adds && request.trip.readOnly) return toast(t('trip.lookOnly'));
      setCurrent((before) => ({ request, key: (before?.key ?? 0) + 1, open: true }));
    },
    [t],
  );
  const close = useCallback(() => setCurrent((before) => before && { ...before, open: false }), []);
  // It changes the trip while it is open, so it follows the records.
  const followed = useTrip(
    current && 'tripId' in current.request ? current.request.tripId : undefined,
  );
  const sheet = current && { open: current.open, onClose: close };
  return (
    <Context value={show}>
      {children}
      {sheet && current.request.kind === 'settings' && (
        <SettingsSheet {...sheet}>
          <SightsSetting />
          <WorldCredits />
        </SettingsSheet>
      )}
      {sheet && current.request.kind === 'trip' && (
        <TripForm key={current.key} {...sheet} {...current.request} />
      )}
      {sheet && current.request.kind === 'import' && (
        <ImportSheet key={current.key} {...sheet} link={current.request.link} />
      )}
      {sheet && followed && current.request.kind === 'people' && (
        <PeopleSheet
          key={current.key}
          {...sheet}
          trip={followed}
          onInvite={() => show({ kind: 'invite', tripId: followed.record.id })}
        />
      )}
      {sheet && followed && current.request.kind === 'invite' && (
        <InviteSheet key={current.key} {...sheet} trip={followed} />
      )}
      {sheet && followed && current.request.kind === 'who' && (
        <WhoSheet key={current.key} {...sheet} trip={followed} />
      )}
      {sheet && followed && current.request.kind === 'settle' && (
        <SettleSheet key={current.key} {...sheet} trip={followed} />
      )}
      {sheet && current.request.kind === 'say' && (
        <SaySheet key={current.key} {...sheet} {...current.request} onChange={show} />
      )}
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
