import {
  highlights,
  highlightRecord,
  highlightView,
  visits,
  visitRecord,
  visitView,
  type LinkedFact,
} from '@tupa/schemas/selected';
import type { z } from 'zod';
import type { ProjectionRequest } from '@tupa/schemas/projections';
import { activity, personalActivity } from '@tupa/schemas/finance';
// Only trusted domain code chooses input types and the subject-specific
// projection. The output contract rejects undeclared fields before release.
export interface Projection<T extends object> {
  types: readonly string[];
  output: z.ZodType<T>;
  link?: LinkedFact;
  project(type: string, data: unknown, participant: string, label?: string): T | undefined;
}
export const definitions: Record<ProjectionRequest['purpose'], Projection<object>> = {
  'books.highlights.v1': {
    types: [highlights.type],
    link: highlights,
    output: highlightView,
    project(_type, data, participant, label) {
      const { highlight } = highlightRecord.parse(data);
      if (highlight.selected && highlight.participantId === participant && label)
        return {
          book: label,
          excerpt: highlight.excerpt,
          ...(highlight.page === undefined ? {} : { page: highlight.page }),
        };
    },
  },
  'places.visits.v1': {
    types: [visits.type],
    link: visits,
    output: visitView,
    project(_type, data, participant, label) {
      const { visit } = visitRecord.parse(data);
      if (visit.selected && visit.participantId === participant && label)
        return { place: label, day: visit.day };
    },
  },
  'finance.activity.v1': {
    types: ['tupa.purchase', 'tupa.repayment', 'tupa.repaymentReversal'],
    output: activity,
    project: personalActivity,
  },
};
