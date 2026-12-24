import type { StopKind } from './model';
import { amountText } from './money';
import type { Draft } from './sentence';

/** What can be added to a trip. */
export type AddKind = StopKind | 'expense' | 'task';

/** What a sentence says about each field of the forms. A field it does not name is missing. */
export function fill(draft: Draft | undefined, before: AddKind | undefined) {
  if (!draft) return { kind: undefined, stop: {}, expense: {} };
  if (draft.form === 'task') return { kind: 'task' as AddKind, stop: {}, expense: {} };
  const { price, day } = draft;
  const plan = draft.form === 'expense' ? undefined : draft;
  const expense = draft.form === 'expense' ? draft : undefined;
  const cost = price && {
    price: amountText(price.minor, price.currency),
    currency: price.currency,
  };
  // Whoever is not sure yet names no day, so it waits among the ideas.
  const open = plan?.status === 'maybe' && !day && !plan.time;
  const people = plan?.people ?? expense?.sharedBy;
  // Once it is known what this is, words that say nothing about it change nothing.
  const kind = expense ? 'expense' : plan!.kind;
  const says = expense || !before || (before !== 'expense' && kind !== 'activity');
  return {
    kind: says ? (kind as AddKind) : undefined,
    stop: {
      ...cost,
      ...(day && { day }),
      ...(open && { day: '' }),
      ...(plan?.time && { time: plan.time }),
      ...(plan?.endTime && { endTime: plan.endTime }),
      ...(plan?.nights && { nights: plan.nights }),
      ...(plan?.place && { spot: { place: plan.place } }),
      ...(plan?.number && { number: plan.number }),
      ...(plan?.code && { confirmation: plan.code }),
      ...(plan?.status && !open && { status: plan.status }),
      ...(people && { people }),
    },
    expense: {
      ...cost,
      ...(day && { day }),
      ...(expense?.payer && { payer: expense.payer }),
      ...(people && { sharedBy: people }),
    },
  };
}
