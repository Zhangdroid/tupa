import type { StoredGrant } from '@tupa/schemas/evidence';
import type { Hono } from 'hono';
import type { Principal } from '../core/platform';
export type CloudApp = Hono<{ Variables: { principal: Principal; evidenceGrant?: StoredGrant } }>;
