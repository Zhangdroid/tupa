import { z } from 'zod';

/** The credential that the Tupa apps on one device share. It does not rotate. */
export const deviceKey = z.string().regex(/^device_[0-9a-f]{64}$/);

export const deviceSignInInput = z.strictObject({
  /** Keep the key in an HttpOnly cookie instead of returning it. For browsers. */
  cookie: z.boolean().default(false),
  /** What the owner sees in the list of signed-in devices, such as "iPhone". */
  label: z.string().trim().min(1).max(128).optional(),
});
export const deviceSignIn = z.strictObject({
  deviceKey: deviceKey.optional(),
  expiresAt: z.int(),
});
export type DeviceSignIn = z.infer<typeof deviceSignIn>;

export const deviceSessionInput = z.strictObject({ deviceKey: deviceKey.optional() });
export const deviceSession = z.strictObject({
  accessToken: z.string().regex(/^[0-9a-f]{64}$/),
  zoneId: z.string(),
  expiresAt: z.int(),
});
export type DeviceSession = z.infer<typeof deviceSession>;

/** Shown to a second device as a QR code. It works once, for a few minutes. */
export const pairingCode = z.string().regex(/^pair_[0-9a-f]{64}$/);
export const devicePairing = z.strictObject({ code: pairingCode, expiresAt: z.int() });
export type DevicePairing = z.infer<typeof devicePairing>;

/** Asks whose code it is, without using it. */
export const devicePreviewInput = z.strictObject({ code: pairingCode });
export const devicePreview = z.strictObject({
  name: z.string(),
  email: z.string(),
  expiresAt: z.int(),
});
export type DevicePreview = z.infer<typeof devicePreview>;

export const deviceClaimInput = z.strictObject({
  code: pairingCode,
  label: deviceSignInInput.shape.label,
  /** Keep the key in an HttpOnly cookie instead of returning it. For browsers. */
  cookie: z.boolean().default(false),
});
/** Without the key when it went into the cookie. */
export const deviceClaim = z.strictObject({ deviceKey: deviceKey.optional(), expiresAt: z.int() });
export type DeviceClaim = z.infer<typeof deviceClaim>;
