import { z } from 'zod';

/** Reserved for all apps. An app puts its own name first, such as `trip.map`. */
const settingKey = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$/)
  .max(64);
const settingValue = z.string().min(1).max(256);

/** What a person chose for every app and device. A missing key follows the device. */
export const userSettings = z.object({ settings: z.record(settingKey, settingValue) });
/** Changes only the keys it names. `null` goes back to following the device. */
export const userSettingsChange = z.strictObject({
  settings: z
    .record(settingKey, settingValue.nullable())
    .refine((value) => Object.keys(value).length <= 50),
});
export type UserSettings = z.infer<typeof userSettings>['settings'];
export type UserSettingsChange = z.infer<typeof userSettingsChange>['settings'];

export const photoLimit = 256 * 1024;
