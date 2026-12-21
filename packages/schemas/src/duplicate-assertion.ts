import { z } from 'zod';
import { clock, uuid } from './index';
import { duplicateKind, duplicateCandidate } from './entities';

export const duplicateAssertion = z.strictObject({
  kind: z.literal(duplicateKind),
  origin: z.literal('manual'),
  from: uuid,
  to: uuid,
  fromRevision: uuid,
  toRevision: uuid,
  fromClock: clock,
  toClock: clock,
  evidence: duplicateCandidate.shape.basis,
});
