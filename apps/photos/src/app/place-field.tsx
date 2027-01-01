import { useTranslations } from '@tupa/app-web/i18n';
import { useDestinations, type Place } from '@tupa/app-web/world';
import { SuggestField } from '@tupa/controls';
import { useMemo, useState } from 'react';
import type { PhotoInput } from '../core/actions';

/** A city by its name. `read` says what to save: a place, `null` to take it off, or nothing new. */
export function usePlace(name: string) {
  const [before] = useState(name);
  const [text, setText] = useState(before);
  const [picked, setPicked] = useState<Place>();
  const isNew = text.trim() !== before;
  const found = useDestinations(isNew && !picked ? text : '');
  return {
    text,
    setText,
    setPicked,
    found,
    read: (): PhotoInput['place'] => {
      if (!isNew) return undefined;
      if (!text.trim()) return null;
      // Someone who types a name and goes on means the first place of that name.
      const chosen = picked ?? found.items[0];
      if (chosen?.latitude === undefined || chosen.longitude === undefined) return undefined;
      return {
        latitude: chosen.latitude,
        longitude: chosen.longitude,
        timeZone: chosen.timeZone,
      };
    },
  };
}

export function PlaceField({
  text,
  setText,
  setPicked,
  found,
  error,
}: Omit<ReturnType<typeof usePlace>, 'read'> & { error?: string | null }) {
  const t = useTranslations('form');
  const items = useMemo(
    () =>
      found.items.map((place, at) => ({
        id: String(at),
        title: place.name,
        ...(place.detail ? { detail: place.detail } : {}),
      })),
    [found.items],
  );
  return (
    <SuggestField
      label={t('place')}
      example={t('placeExample')}
      icon="pin"
      error={error}
      value={text}
      onValueChange={(value) => {
        setText(value);
        setPicked(undefined);
      }}
      onPick={({ id }) => {
        const place = found.items[Number(id)];
        if (!place) return;
        setText(place.name);
        setPicked(place);
      }}
      items={items}
      busy={found.busy}
    />
  );
}
