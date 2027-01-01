import { deviceSettings, readAloud, readLook } from '@tupa/app-web/reading';

/** How pages are set on this device. A phone and a large screen need not agree. */
export const type = deviceSettings('tupa.clip.type', (kept) => ({
  ...readLook(kept),
  ...readAloud(kept),
}));
