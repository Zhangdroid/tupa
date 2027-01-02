import type { Payload } from '@tupa/schemas';
import { useEffect, useState } from 'react';

/** Written by scripts/build-web.mjs from the apps that were built. */
export interface InstalledApp {
  path: string;
  name: string;
  names?: Record<string, string>;
  /** One sentence for each language. */
  about?: Record<string, string>;
}

/** Only a successful, well-formed catalogue can mean there are no apps. */
export async function readApps(): Promise<InstalledApp[]> {
  const response = await fetch('/apps.json', { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw Error('apps_unavailable');
  const apps: unknown = await response.json();
  if (
    !Array.isArray(apps) ||
    !apps.every((app) => typeof app?.path === 'string' && typeof app.name === 'string')
  )
    throw Error('invalid_apps');
  return apps;
}

let installed: Promise<InstalledApp[]> | undefined;
/** The apps on this server, or nothing until they are known. */
export function useApps(): readonly InstalledApp[] {
  const [apps, setApps] = useState<readonly InstalledApp[]>(none);
  useEffect(() => {
    let current = true;
    installed ??= readApps();
    installed.then(
      (found) => current && setApps(found),
      // Asked again next time.
      () => (installed = undefined),
    );
    return () => {
      current = false;
    };
  }, []);
  return apps;
}
const none: readonly InstalledApp[] = [];

interface Thing {
  type: string;
  id: string;
  /** Tells what a part belongs to, such as a marked line its book. */
  payload?: Payload | undefined;
}

/** The app that a record of Tupa opens in, and whether it has a page of its own there. */
const homes: Record<string, [path: string, own: boolean]> = {
  'tupa.trip': ['trip', true],
  'tupa.note': ['note', true],
  'tupa.photo': ['photos', true],
  'tupa.video': ['photos', true],
  'tupa.book': ['book', true],
  'tupa.bookmark': ['clip', true],
  'tupa.person': ['people', true],
  'app.habits.habit': ['habits', true],
  'tupa.task': ['todo', false],
};
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/** The page that a part is shown on, for the types of Tupa's own apps. */
function wholeOf(type: string, payload: Payload = {}): string | undefined {
  if (type.startsWith('app.book.')) return text(payload.bookId);
  if (type.startsWith('app.clip.')) return text(payload.pageId);
  if (type === 'app.habits.month') return text(payload.habitId);
  if (type === 'app.people.line' && Array.isArray(payload.personIds))
    return text(payload.personIds[0]);
  return undefined;
}

/**
 * Where a record opens: the path of its app and the address in it. One place for every app, so that
 * the same thing never leads to two pages. `tripId` is the trip in whose zone it lies.
 */
export function appOf(
  { type, id, payload }: Thing,
  tripId?: string,
): { path: string; href: string } {
  if (tripId) {
    const isMoney = type === 'tupa.purchase' || type === 'tupa.repayment';
    const view = isMoney ? 'money' : 'plan';
    return { path: 'trip', href: `/trip/${tripId}?view=${view}` };
  }
  const [path, own] = homes[type] ?? [/^app\.([a-z][a-z0-9-]*)\./.exec(type)?.[1] ?? '', false];
  const page = own ? id : wholeOf(type, payload);
  return { path, href: `/${path}/${page ?? ''}` };
}
