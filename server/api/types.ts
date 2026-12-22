import type { StoredGrant } from '@tupa/schemas/evidence';
import type { Hono } from 'hono';
import type { Principal } from '../core/platform';
export interface CloudEnv {
  Variables: { principal: Principal; evidenceGrant?: StoredGrant };
}
export type CloudApp = Hono<CloudEnv>;
