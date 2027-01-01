// On its own, because the checks in `scripts/verify` read these without a build.

/** How the server can be. The first ones share one library, so a change stays from one to the next. */
export const demoSituations = [
  'everyday',
  'home',
  'disk-low',
  'plan-low',
  'failing',
  'empty',
  'setup',
] as const;
export type DemoSituation = (typeof demoSituations)[number];

/** What someone else would send, to try the page that answers it. */
export const demoVisits = ['assistant', 'invitation', 'phone'] as const;
export type DemoVisit = (typeof demoVisits)[number];
