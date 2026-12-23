import type { TupaClient } from '@tupa/sdk';
import { useEffect, useMemo, useState } from 'react';
import { useLocale } from '../i18n';
import { type Place } from './cities';
import { capabilities, useClient } from './client';
import { locate, type Point } from './weather';

/** Something with a name that should stand on a map. */
export interface Unplaced {
  id: string;
  name: string;
  address?: string | undefined;
  /** The name may be anything, such as "Slow morning". Only a place with that very name counts. */
  loose?: boolean | undefined;
}

/** How far from a destination something can be and still belong to the visit, in kilometers. */
const REACH = 80;
const AGAIN = 60_000;

export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const half = (x: number) => Math.sin(x / 2) ** 2;
  const h =
    half((b.latitude - a.latitude) * rad) +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      half((b.longitude - a.longitude) * rad);
  return 12_742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

const words = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
/**
 * "Ueno Park" and "Ueno Park, Tokyo" are one place. "Lunch" and "Lunch Box Deli" are not, and
 * "Sleep in" is no "Sleep Inn", so whole words have to match where a language has them.
 */
export function sameName(asked: string, found: string) {
  const [a, b] = [words(asked), words(found)];
  const [x, y] = [a.replaceAll(' ', ''), b.replaceAll(' ', '')];
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) <= 5) return false;
  const spaced = !/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u.test(x + y);
  const [one, other] = spaced ? [` ${a} `, ` ${b} `] : [x, y];
  return one.includes(other) || other.includes(one);
}

/**
 * Looks for the name around each destination, then for the address. A place of that name in another
 * part of the world is not the one, so rather none.
 */
export async function findSpot(
  search: (q: string, near: Point) => Promise<readonly Place[]>,
  { name, address, loose }: Unplaced,
  around: readonly Point[],
): Promise<Point | null> {
  for (const near of around)
    for (const q of [name, address]) {
      if (!q) continue;
      const found = (await search(q, near)).find(
        (place) =>
          place.latitude !== undefined &&
          distance(near, place as Point) < REACH &&
          (!loose || q !== name || sameName(name, place.name)),
      );
      if (found) return { latitude: found.latitude!, longitude: found.longitude! };
    }
  return null;
}

/** Answers for this page only, so that nothing about a trip stays behind after signing out. */
const spots = new WeakMap<TupaClient, Map<string, Point | null>>();
const queue = new WeakMap<TupaClient, Promise<unknown>>();

/**
 * Where things are that have only a name or an address. A position is null when nobody knows it or
 * nobody can be asked now, and missing while it is looked for.
 */
export function useSpots(wanted: readonly Unplaced[], destinations: readonly Place[]) {
  const client = useClient();
  const locale = useLocale();
  const [round, next] = useState(0);
  const [failed, setFailed] = useState(false);
  const near = JSON.stringify(
    destinations.map(({ name, detail, country, timeZone, latitude, longitude }) => ({
      name,
      detail,
      country,
      timeZone,
      latitude,
      longitude,
    })),
  );
  const keyOf = ({ name, address }: Unplaced) => [locale, near, name, address].join('\n');
  const asked = wanted.map((one) => ({ ...one, key: keyOf(one) }));
  const all = JSON.stringify(asked);
  useEffect(() => {
    const list = JSON.parse(all) as typeof asked;
    if (!client || !list.length) return;
    let current = true;
    let timer = 0;
    const known = spots.get(client) ?? new Map<string, Point | null>();
    spots.set(client, known);
    const look = async () => {
      if (!current || list.every(({ key }) => known.has(key))) return;
      try {
        const able = (await capabilities(client)).places;
        const points: Point[] = [];
        if (able)
          for (const place of JSON.parse(near) as Place[]) {
            const point = await locate(client, place, locale);
            if (point) points.push(point);
          }
        for (const one of list) {
          if (!current) return;
          if (known.has(one.key)) continue;
          known.set(
            one.key,
            await findSpot(
              (q, { latitude, longitude }) =>
                client.places({ q, language: locale, latitude, longitude }),
              one,
              points,
            ),
          );
          next((n) => n + 1);
        }
        if (current) setFailed(false);
      } catch {
        // Without a connection now, perhaps with one in a minute.
        if (!current) return;
        setFailed(true);
        timer = window.setTimeout(start, AGAIN);
      }
    };
    // One after another, because several parts of a page ask for the same.
    const start = () => {
      queue.set(client, (queue.get(client) ?? Promise.resolve()).then(look));
    };
    start();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, locale, near, all]);
  return useMemo(() => {
    const known = client && spots.get(client);
    const found = new Map<string, Point | null>();
    for (const { id, key } of JSON.parse(all) as typeof asked) {
      // Samples and people without an account look nothing up.
      const point = client
        ? (known?.get(key) ?? (failed || known?.has(key) ? null : undefined))
        : null;
      if (point !== undefined) found.set(id, point);
    }
    return found;
    // `round` counts the answers.
  }, [client, all, round, failed]);
}
