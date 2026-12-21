import { activity } from './finance';
import { financialPage, highlightPage, visitPage, type ProjectionRequest } from './projections';
import { highlightView, highlights, visits, visitView, type LinkedFact } from './selected';
import type { z } from 'zod';

type Purpose = ProjectionRequest['purpose'];
type Contract = {
  readonly types: readonly string[];
  readonly link?: LinkedFact;
  readonly output: z.ZodObject;
  readonly page: z.ZodObject;
};

// Static declarations only. A manifest can request a known purpose, never
// supply executable code, a target label path or fields to release.
export const projectionContracts = {
  'books.highlights.v1': {
    types: [highlights.type],
    link: highlights,
    output: highlightView,
    page: highlightPage,
  },
  'places.visits.v1': {
    types: [visits.type],
    link: visits,
    output: visitView,
    page: visitPage,
  },
  'finance.activity.v1': {
    types: ['tupa.purchase', 'tupa.repayment', 'tupa.repaymentReversal'],
    output: activity,
    page: financialPage,
  },
} as const satisfies Record<Purpose, Contract>;

export type ProjectionFields<P extends Purpose> = z.output<
  (typeof projectionContracts)[P]['output']
>;
