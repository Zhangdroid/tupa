import { requireThat } from '../core/platform';
import { z } from 'zod';

export const displayName = z.string().trim().min(1).max(120);
export const deviceName = z.string().trim().min(1).max(128);
export const passwordInput = z.string().min(1).max(1024);
export const newPassword = passwordInput.min(8);
export const confirmation = z.object({ password: passwordInput.optional() });
export const emailAddress = z.string().trim().max(254).toLowerCase().pipe(z.email());
export const tokenInput = z.string().regex(/^[0-9a-f]{64}$/);

export function input<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  requireThat(result.success, 400, 'invalid_request');
  return result.data;
}
