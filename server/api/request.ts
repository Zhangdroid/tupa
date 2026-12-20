import type { Context } from 'hono';
import { Failure, requireThat, type Principal } from '../core/platform';
export async function json(c: Context): Promise<unknown> {
  requireThat(
    c.req.header('content-type')?.split(';')[0]?.trim() === 'application/json',
    415,
    'json_required',
  );
  try {
    return await c.req.json();
  } catch {
    throw new Failure(400, 'invalid_json');
  }
}
export const session = (p: Principal) =>
  requireThat(p.scope === 'session', 403, 'session_required');
