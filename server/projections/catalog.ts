import type { z } from 'zod';
import type { ProjectionRequest } from '@tupa/schemas/projections';
import { activity, personalActivity } from '@tupa/schemas/finance';
// Only trusted domain code chooses input types and the subject-specific
// projection. The output contract rejects undeclared fields before release.
export interface Projection<T extends object> {
  types: readonly string[];
  output: z.ZodType<T>;
  project(type: string, data: unknown, participant: string): T | undefined;
}
export const definitions: Record<ProjectionRequest['purpose'], Projection<object>> = {
  'finance.activity.v1': {
    types: ['tupa.purchase', 'tupa.repayment', 'tupa.repaymentReversal'],
    output: activity,
    project: personalActivity,
  },
};
