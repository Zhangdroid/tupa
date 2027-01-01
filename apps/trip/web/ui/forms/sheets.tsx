import { createContext, use, useCallback, useEffect, type ReactNode, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useSheetStack, type OpenSheet } from '@tupa/app-web/form';
import { SettingsSheet } from '@tupa/app-web/settings';
import { SightsSetting } from '../plan/sight';
import { WorldCredits } from '@tupa/app-web/world';
import { useTranslations } from '@tupa/app-web/i18n';
import { toast } from '@tupa/controls';
import { useTrip } from '../trips';
import type { AddKind } from '../../core/fill';
import {
  expenseOf,
  type IdeaRecord,
  type PaperRecord,
  type PurchaseRecord,
  type Stop,
  type StopRecord,
  type TripView,
} from '../../core/model';
import type { SaidTrip } from '../../core/sentence';
import { type Between, DebtSheet } from '../money/debt-sheet';
import { SettleSheet } from '../money/settle-sheet';
import { AddSheet } from './add-sheet';
import { ExpenseForm } from './expense-form';
import { FindSheet } from './find-sheet';
import { ImportSheet } from './import-sheet';
import { type KeptWords, takeWords } from './kept-words';
import { InviteSheet } from './invite-sheet';
import { PaperSheet } from './papers';
import { PeopleSheet } from './people-sheet';
import { StopForm } from './stop-form';
import { StopSheet } from './stop-sheet';
import { TripForm } from './trip-form';
import { WhoSheet } from './who-sheet';

export type FormRequest =
  | { kind: 'settings' }
  | { kind: 'trip'; trip?: TripView; like?: TripView; said?: SaidTrip }
  | {
      kind: 'add';
      trip: TripView;
      day?: string | undefined;
      time?: string | undefined;
      as?: AddKind;
      home?: boolean;
      /** What is still to add from a line that held several things. */
      line?: string;
    }
  | { kind: 'people' | 'settle' | 'invite' | 'who' | 'find'; tripId: string }
  | { kind: 'debt'; tripId: string; debt: Between }
  | {
      kind: 'stop';
      trip: TripView;
      day?: string | undefined;
      time?: string;
      stop?: StopRecord;
      idea?: IdeaRecord;
    }
  | { kind: 'import'; link: string }
  | { kind: 'view'; trip: TripView; view: Stop }
  | { kind: 'paper'; trip: TripView; paper: PaperRecord }
  | {
      kind: 'expense';
      trip: TripView;
      purchase?: PurchaseRecord;
      about?: Stop;
      /** Money that came back and makes it smaller. */
      refund?: number;
    };

const Context = createContext<(request: FormRequest) => void>(() => {});
export const useForms = () => use(Context);

/** Closes the sheet on top in the way that Escape does. */
const leaveSheet = () =>
  [...document.querySelectorAll('dialog[open]')]
    .at(-1)
    ?.dispatchEvent(new Event('cancel', { cancelable: true }));

/** Any screen can open any form. */
export function FormsProvider({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const { entries, show: put, isOpen } = useSheetStack<FormRequest>();
  const show = useCallback(
    (asked: FormRequest) => {
      const request = adding(asked);
      // Someone who may only look still opens what is there.
      const adds = request.kind === 'add' || (request.kind === 'expense' && !request.purchase);
      if (adds && request.trip.readOnly) return toast(t('trip.lookOnly'));
      put(request);
    },
    [put, t],
  );
  // What stood in a form when the page went away. It comes back in the same way as after a slip.
  const [left, setLeft] = useState<KeptWords>();
  useEffect(() => setLeft((before) => before ?? takeWords()), []);
  const trip = useTrip(left?.tripId);
  useEffect(() => {
    if (!left || !trip) return;
    const { day, home, line } = left;
    setLeft(undefined);
    toast(t('common.unsaved'), { onUndo: () => show({ kind: 'add', trip, day, home, line }) });
  }, [left, trip, show, t]);
  // Going back closes what lies on top first, and the page below stays.
  useBlocker({
    disabled: !isOpen,
    enableBeforeUnload: false,
    shouldBlockFn: ({ action }) => {
      if (action !== 'BACK') return false;
      leaveSheet();
      return true;
    },
  });
  return (
    <Context value={show}>
      {children}
      {entries.map(({ value, key, sheet }) => (
        <Form key={key} request={value} sheet={sheet} show={show} />
      ))}
    </Context>
  );
}

function Form({
  request,
  sheet,
  show,
}: {
  request: FormRequest;
  sheet: OpenSheet;
  show: (request: FormRequest) => void;
}) {
  // It changes the trip while it is open, so it follows the records.
  const followed = useTrip('tripId' in request ? request.tripId : undefined);
  switch (request.kind) {
    case 'settings':
      return (
        <SettingsSheet {...sheet}>
          <SightsSetting />
          <WorldCredits />
        </SettingsSheet>
      );
    case 'trip':
      return <TripForm {...sheet} {...request} />;
    case 'import':
      return <ImportSheet {...sheet} link={request.link} />;
    case 'add':
      return <AddSheet {...sheet} {...request} onOther={show} />;
    case 'stop':
      return <StopForm {...sheet} {...request} onShow={show} />;
    case 'view':
      return <StopSheet {...sheet} {...request} {...from(request, show)} show={show} />;
    case 'paper':
      return <PaperSheet {...sheet} paper={request.paper} />;
    case 'expense':
      return <ExpenseForm {...sheet} {...request} onShow={show} />;
  }
  if (!followed) return null;
  const props = { ...sheet, trip: followed };
  switch (request.kind) {
    case 'people':
      return (
        <PeopleSheet
          {...props}
          onInvite={() => show({ kind: 'invite', tripId: followed.record.id })}
        />
      );
    case 'invite':
      return <InviteSheet {...props} />;
    case 'find':
      return <FindSheet {...props} show={show} />;
    case 'who':
      return <WhoSheet {...props} />;
    case 'settle':
      return <SettleSheet {...props} />;
    case 'debt':
      return (
        <DebtSheet
          {...props}
          debt={request.debt}
          onOpen={(purchase) => show({ kind: 'expense', trip: followed, purchase })}
        />
      );
  }
}

/** A plan or an expense that is not there yet is added in the one sheet for that. */
function adding(request: FormRequest): FormRequest {
  if (request.kind === 'stop' && !request.stop && !request.idea)
    return { kind: 'add', trip: request.trip, day: request.day, time: request.time };
  if (request.kind === 'expense' && !request.purchase && !request.about)
    return { kind: 'add', trip: request.trip, as: 'expense' };
  return request;
}

/** Reading a plan leads on to changing it, or to what it cost. */
const from = (
  { trip, view }: Extract<FormRequest, { kind: 'view' }>,
  show: (request: FormRequest) => void,
) => ({
  onEdit: () => show({ kind: 'stop', trip, stop: view.record, day: view.day }),
  onAddCost: () => {
    const purchase = expenseOf(trip, view);
    show({ kind: 'expense', trip, ...(purchase ? { purchase } : { about: view }) });
  },
});
