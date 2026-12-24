import type { ItineraryDetails } from '@tupa/schemas/trip';
import type { StopRecord } from './model';

/** Where to go for directions. A position is exact, a name is what the person wrote. */
export const mapLinks = ({ payload }: StopRecord, near: string | undefined) =>
  linksTo({ title: payload.title, ...payload.itineraryV1 }, near);

export function linksTo(
  spot: Partial<Pick<ItineraryDetails, 'place' | 'address' | 'latitude' | 'longitude'>> & {
    title: string;
  },
  near: string | undefined,
) {
  const { title, place, address, latitude, longitude } = spot;
  const words = [place ?? title, address ?? near].filter(Boolean).join(', ');
  const exact = latitude !== undefined && longitude !== undefined;
  const to = encodeURIComponent(exact ? `${latitude},${longitude}` : words);
  return {
    apple: `https://maps.apple.com/?daddr=${to}${exact ? `&q=${encodeURIComponent(words)}` : ''}`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${to}`,
  };
}
