import { useTranslations } from '@tupa/app-web/i18n';
import { useClient } from '@tupa/app-web/world';
import { Icon } from '@tupa/controls';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { findThings, readTrip, thingTypes, tripType, type Thing } from '../core/things';
import { keepFar, useLibrary } from './library';
import { shotOf, SmallPicture, TripPicture } from './pictures';
import { useWords } from './words';

const many = 40;

/** Everything of this person that fits the words, the last one first. */
export function useFound(
  q: string,
  without: string | undefined,
  /** Enter takes the first one, so the list may never answer the letters before. */
  isExact = false,
) {
  const t = useTranslations('insert');
  const words = useWords();
  const { things } = useLibrary();
  const deferred = useDeferredValue(q);
  const late = isExact ? q : deferred;
  const far = useFar(late);
  const found = useMemo(() => {
    const near = findThings(
      [...things.values()].filter(({ id }) => id !== without),
      late,
      // Also by kind, day and month, since most photos have no name.
      (thing) => [
        words.kind(thing),
        t(`all.${thing.kind}`),
        ...words.facts(thing),
        words.month(thing),
      ],
    );
    const known = new Set(near.map(({ id }) => id));
    return [...near, ...far.filter(({ id }) => id !== without && !known.has(id))];
  }, [things, far, late, without, words, t]);
  return { late, found };
}

export function Small({ thing }: { thing: Thing }) {
  const shot = shotOf(thing);
  return (
    <span className="n-small">
      {thing.kind === 'trip' ? (
        <TripPicture trip={readTrip(thing.record)} />
      ) : shot ? (
        <SmallPicture shot={shot} />
      ) : (
        <Icon name={thing.icon} />
      )}
    </span>
  );
}

/** The trip under way first, then those ahead, then the last ones. */
export function byNearness(things: readonly Thing[]) {
  const now = new Date().toISOString().slice(0, 10);
  const of = (thing: Thing) => readTrip(thing.record);
  const ahead = things.filter((thing) => of(thing).to >= now);
  return [
    ...ahead.toSorted((a, b) => (of(a).from < of(b).from ? -1 : 1)),
    ...things
      .filter((thing) => !ahead.includes(thing))
      .toSorted((a, b) => (of(a).from < of(b).from ? 1 : -1)),
  ];
}

const shown = new Set([...thingTypes, tripType]);
/** What the server finds besides: plans of a trip, and records of apps that this one does not know. */
function useFar(q: string) {
  const client = useClient();
  const [found, setFound] = useState<{ q: string; things: Thing[] }>();
  const asked = q.trim();
  useEffect(() => {
    if (!client || !asked) return;
    let current = true;
    const timer = setTimeout(() => {
      client.inventoryRecords({ view: 'entries', q: asked, limit: many }).then(
        ({ items }) => {
          const things = items
            .map(({ record }) => keepFar(record))
            .filter(({ type, title }) => title && (shown.has(type) || !type.startsWith('tupa.')));
          if (current) setFound({ q: asked, things });
        },
        // What is on this device is there without it.
        () => {},
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, asked]);
  return useMemo(() => (found && found.q === asked ? found.things : []), [found, asked]);
}
