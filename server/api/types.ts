import type { Hono } from 'hono';
import type { Principal } from '../core/platform';
export type CloudApp = Hono<{ Variables: { principal: Principal } }>;
