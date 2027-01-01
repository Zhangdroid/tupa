import type shared from '../../../shared/messages/en.json';

const fill = (text: string, values: Record<string, string>) =>
  text.replaceAll(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');

/** The words about the server, which the iPhone app reads from the same file. */
export const serverText = (own: (typeof shared)['server']) => ({
  ...own,
  well: (room: string) => fill(own.well, { room }),
  left: (status: string) => fill(own.left, { status }),
  grain: (size: string, count: string) => fill(own.grain, { size, count }),
  more: (count: string) => fill(own.more, { count }),
  fits: (count: string) => fill(own.fits, { count }),
  after: (room: string) => fill(own.after, { room }),
  each: (size: string) => fill(own.each, { size }),
  setUpTitle: (service: string) => fill(own.setUpTitle, { service }),
  ask: (service: string, address: string) => fill(own.ask, { service, address }),
  gratis: (size: string) => fill(own.gratis, { size }),
  own: (size: string) => fill(own.own, { size }),
  aws: (size: string) => fill(own.aws, { size }),
  free: (free: string, total: string) => fill(own.free, { free, total }),
  used: (used: string, total: string) => fill(own.used, { used, total }),
  keptIn: (size: string, name: string) => fill(own.keptIn, { size, name }),
  included: (size: string) => fill(own.included, { size }),
  problems: {
    ...own.problems,
    error: (app: string) => fill(own.problems.error, { app }),
    crash: (app: string) => fill(own.problems.crash, { app }),
    hang: (app: string) => fill(own.problems.hang, { app }),
    last: (when: string) => fill(own.problems.last, { when }),
  },
});
