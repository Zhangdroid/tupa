import type { StopRecord } from './model';

/** Where to go for directions. A position is exact, a name is what the person wrote. */
export function mapLinks({ payload }: StopRecord, near: string | undefined) {
  const { place, address, latitude, longitude } = payload.itineraryV1;
  const words = [place ?? payload.title, address ?? near].filter(Boolean).join(', ');
  const exact = latitude !== undefined && longitude !== undefined;
  const to = encodeURIComponent(exact ? `${latitude},${longitude}` : words);
  return {
    apple: `https://maps.apple.com/?daddr=${to}${exact ? `&q=${encodeURIComponent(words)}` : ''}`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${to}`,
  };
}
