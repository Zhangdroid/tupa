/*
 * The public demo, which `build-web.mjs --demo` builds. A real server runs in the visitor's own
 * browser, so every page works as on a server of one's own. This file is all that the pages and
 * that server know about each other. See docs/operate/demo.md.
 */

import type { DemoSituation, DemoVisit } from './lists';

export { type DemoSituation, demoSituations, type DemoVisit, demoVisits } from './lists';

/** Whether this is the public demo. Pages need it only to say so, never to leave something out. */
export const isDemo = Boolean(import.meta.env.VITE_TUPA_DEMO);

/** The person every visitor is. The password is no secret: the page tells it. */
export const demoPerson = {
  name: 'Alex',
  email: 'alex@example.com',
  password: 'example-password',
};

export interface DemoState {
  situation: DemoSituation;
  /** `false` is a visitor without a connection. The apps go on with what they have. */
  connected: boolean;
}
export interface DemoOpening {
  /** The language of the examples, such as `zh-Hans`. */
  locale: string;
  /** The path of the app that asks, such as `/trip/`. */
  app: string;
  /** The name of this browser in the list of devices. */
  label: string;
  /** What the visitor chose, such as the colors. New examples start with it. */
  settings: { [name: string]: string };
  /** On the page where a new phone signs in, so it is not signed in yet. */
  isNewPhone: boolean;
  /** The time on the clock of the page. */
  now: number;
}
/** Everything the page asks of the server that a real one does not have. */
export type DemoRequest =
  | ({ do: 'open' } & DemoOpening)
  | { do: 'change'; situation?: DemoSituation; connected?: boolean }
  | { do: 'visit'; what: DemoVisit }
  | { do: 'again' };
export interface DemoAnswer extends DemoState {
  /** The page to go on with. */
  next?: string;
  /** Whose records are kept here. Copies of anyone else are left over. */
  people: string[];
}

/** A page of its own on the server in the browser. Real servers answer 404. */
export const demoAddress = '/v1/demo';
