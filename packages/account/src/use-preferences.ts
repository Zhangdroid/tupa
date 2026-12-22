import { useSyncExternalStore } from 'react';
import { type PreferenceValues, preferences, regional } from './preferences';

const none: Partial<PreferenceValues> = {};
/** What the person chose for all of their apps. Change it with `preferences.set`. */
export const usePreferences = () =>
  useSyncExternalStore(
    preferences.subscribe,
    () => preferences.values,
    () => none,
  );

/** `language` with the region and the choices of the reader, for `Intl` and the controls. */
export const useRegion = (language: string) => regional(language, usePreferences());
